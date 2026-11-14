package com.ruoyi.energy.exporting.service;

import java.io.*;
import java.nio.charset.StandardCharsets;
import java.nio.file.*;
import java.sql.*;
import java.time.*;
import java.util.*;
import javax.sql.DataSource;
import com.fasterxml.jackson.annotation.JsonIgnore;
import com.ruoyi.common.exception.ServiceException;
import com.ruoyi.energy.asset.service.AssetCatalogService;
import com.ruoyi.energy.task.*;
import com.ruoyi.energy.telemetry.dto.*;
import com.ruoyi.energy.telemetry.service.TelemetryQueryService;
import org.slf4j.*;
import org.springframework.jdbc.core.*;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;
import static com.ruoyi.energy.task.TaskExecutionService.*;

@Service
public class ExportTaskService implements BackgroundTaskHandler
{
    private static final Logger log=LoggerFactory.getLogger(ExportTaskService.class);
    private static final long MAX_ROWS=100000;
    private final JdbcTemplate jdbc;
    private final TransactionTemplate transaction;
    private final TelemetryQueryService queries;
    private final AssetCatalogService catalog;
    private final ExportFileStore files;
    private final CsvExportWriter csv=new CsvExportWriter();
    public ExportTaskService(DataSource source,PlatformTransactionManager manager,TelemetryQueryService queries,AssetCatalogService catalog,ExportFileStore files)
    {jdbc=new JdbcTemplate(source);transaction=new TransactionTemplate(manager);this.queries=queries;this.catalog=catalog;this.files=files;}
    public record ExportTask(long taskId,long assetId,long metricId,String assetCode,String metricCode,
        LocalDateTime startUtc,LocalDateTime endUtc,String layer,long sourceWatermark,long expectedRows,
        String state,long executionId,long createdBy) {}
    public record ExportExecution(long executionId,String state,long requestedBy,long rowCount,Long fileBytes,String fileSha256,
        String errorCode,String errorSummary,LocalDateTime startedAt,LocalDateTime finishedAt,@JsonIgnore String fileKey) {}
    public record Download(Path path,long bytes,String filename) {}

    public Submission submit(TelemetryQuery request,long user)
    {
        BoundTelemetryQuery query=queries.validate(request);
        String assetCode=catalog.requireAsset(query.assetId()).getAssetCode();
        String metricCode=jdbc.queryForObject("SELECT metric_code FROM pv_metric WHERE metric_id=?",String.class,query.metricId());
        return transaction.execute(status->{
            gate();capacity();String table=table(query.layer()),id=id(query.layer());
            long watermark=jdbc.queryForObject("SELECT COALESCE(MAX("+id+"),0) FROM "+table,Long.class);
            long expected=jdbc.queryForObject("SELECT COUNT(*) FROM "+table+" WHERE "+filter(query.layer()),Long.class,parameters(query,watermark));
            long task=insert(jdbc,"INSERT INTO pv_export_task(asset_id,metric_id,asset_code,metric_code,start_utc,end_utc,data_layer,source_watermark,expected_rows,state,created_by) VALUES(?,?,?,?,?,?,?,?,?,'QUEUED',?)",query.assetId(),query.metricId(),assetCode,metricCode,query.startUtc(),query.endUtc(),query.layer(),watermark,expected,user);
            long execution=insert(jdbc,"INSERT INTO pv_export_execution(task_id,state,requested_by) VALUES(?,'QUEUED',?)",task,user);
            jdbc.update("UPDATE pv_export_task SET current_execution_id=? WHERE task_id=?",execution,task);
            return new Submission(task,execution,"QUEUED",false);
        });
    }
    private void gate(){jdbc.queryForObject("SELECT gate_id FROM pv_task_gate WHERE gate_id=1 FOR UPDATE",Integer.class);}
    private void capacity()
    {if(jdbc.queryForObject("SELECT COUNT(*) FROM pv_export_task WHERE state IN ('QUEUED','RUNNING')",Long.class)>=32)throw new ServiceException("导出队列已满，请稍后重试",503);}
    private ExportTask read(ResultSet r,int row) throws SQLException
    {return new ExportTask(r.getLong("task_id"),r.getLong("asset_id"),r.getLong("metric_id"),r.getString("asset_code"),r.getString("metric_code"),r.getObject("start_utc",LocalDateTime.class),r.getObject("end_utc",LocalDateTime.class),r.getString("data_layer"),r.getLong("source_watermark"),r.getLong("expected_rows"),r.getString("state"),r.getLong("current_execution_id"),r.getLong("created_by"));}
    public ExportTask requireOwned(long id,long user,boolean admin)
    {
        var rows=jdbc.query("SELECT * FROM pv_export_task WHERE task_id=?",this::read,id);
        if(rows.isEmpty())throw new ServiceException("导出任务不存在",404);
        var task=rows.get(0);
        if(task.createdBy()!=user && !admin)throw new ServiceException("无权访问该导出任务",403);
        return task;
    }
    public List<ExportExecution> executions(long id,long user,boolean admin)
    {
        requireOwned(id,user,admin);
        return jdbc.query("SELECT * FROM pv_export_execution WHERE task_id=? ORDER BY execution_id",(r,n)->new ExportExecution(r.getLong("execution_id"),r.getString("state"),r.getLong("requested_by"),r.getLong("row_count"),r.getObject("file_bytes",Long.class),r.getString("file_sha256"),r.getString("error_code"),r.getString("error_summary"),r.getObject("started_at",LocalDateTime.class),r.getObject("finished_at",LocalDateTime.class),r.getString("file_key")),id);
    }
    public Submission retry(long id,long user,boolean admin)
    {
        return transaction.execute(status->{
            gate();requireOwned(id,user,admin);
            ExportTask task=jdbc.queryForObject("SELECT * FROM pv_export_task WHERE task_id=? FOR UPDATE",this::read,id);
            if(!Set.of("FAILED","INTERRUPTED").contains(task.state()))throw new ServiceException("仅失败或中断的导出可重试",409);
            capacity();long execution=insert(jdbc,"INSERT INTO pv_export_execution(task_id,state,requested_by) VALUES(?,'QUEUED',?)",id,user);
            jdbc.update("UPDATE pv_export_task SET state='QUEUED',current_execution_id=? WHERE task_id=?",execution,id);
            return new Submission(id,execution,"QUEUED",false);
        });
    }
    private ExportTask claim()
    {
        return transaction.execute(status->{
            var rows=jdbc.query("SELECT * FROM pv_export_task WHERE state='QUEUED' ORDER BY task_id LIMIT 1 FOR UPDATE SKIP LOCKED",this::read);
            if(rows.isEmpty())return null;
            ExportTask task=rows.get(0);
            if(jdbc.update("UPDATE pv_export_execution SET state='RUNNING',started_at=?,file_key=? WHERE execution_id=? AND state='QUEUED'",utcNow(),UUID.randomUUID().toString(),task.executionId())!=1)throw new IllegalStateException("Export execution state mismatch");
            jdbc.update("UPDATE pv_export_task SET state='RUNNING' WHERE task_id=?",task.taskId());return task;
        });
    }
    private ExportExecution current(ExportTask task)
    {return jdbc.queryForObject("SELECT * FROM pv_export_execution WHERE execution_id=?",(r,n)->new ExportExecution(r.getLong("execution_id"),r.getString("state"),r.getLong("requested_by"),r.getLong("row_count"),r.getObject("file_bytes",Long.class),r.getString("file_sha256"),r.getString("error_code"),r.getString("error_summary"),r.getObject("started_at",LocalDateTime.class),r.getObject("finished_at",LocalDateTime.class),r.getString("file_key")),task.executionId());}
    @Override public boolean processOne()
    {
        ExportTask task=claim();if(task==null)return false;ExportExecution execution=current(task);
        log.info("Export task {} execution {} started",task.taskId(),task.executionId());
        try
        {
            if(task.expectedRows()>MAX_ROWS)throw new ExportFailure("ROW_LIMIT");
            long count;
            try(Writer out=Files.newBufferedWriter(files.file(execution.fileKey(),"tmp"),StandardCharsets.UTF_8,StandardOpenOption.CREATE_NEW))
            {csv.header(out);count=stream(task,out);}
            if(count!=task.expectedRows())throw new ExportFailure("DATA_CHANGED");
            files.publish(execution.fileKey());Path path=files.file(execution.fileKey(),"csv");long bytes=Files.size(path);String hash=files.hash(path);
            transaction.executeWithoutResult(status->{
                if(jdbc.update("UPDATE pv_export_execution SET state='SUCCESS',row_count=?,file_bytes=?,file_sha256=?,finished_at=? WHERE execution_id=? AND state='RUNNING'",count,bytes,hash,utcNow(),task.executionId())!=1)throw new IllegalStateException("Export execution no longer running");
                jdbc.update("UPDATE pv_export_task SET state='SUCCESS' WHERE task_id=? AND current_execution_id=? AND state='RUNNING'",task.taskId(),task.executionId());
            });
            log.info("Export task {} execution {} finished SUCCESS ({} rows)",task.taskId(),task.executionId(),count);
        }
        catch(Exception error)
        {
            if(Thread.currentThread().isInterrupted())return true;
            String code=error instanceof ExportFailure known?known.code:"EXPORT_FAILURE";
            log.warn("Export task {} execution {} failed ({})",task.taskId(),task.executionId(),code,error);
            boolean changed=Boolean.TRUE.equals(transaction.execute(status->{
                int updated=jdbc.update("UPDATE pv_export_execution SET state='FAILED',error_code=?,error_summary=?,finished_at=? WHERE execution_id=? AND state='RUNNING'",code,"导出失败；请按错误代码检查数据或运行日志",utcNow(),task.executionId());
                if(updated==1)jdbc.update("UPDATE pv_export_task SET state='FAILED' WHERE task_id=? AND current_execution_id=? AND state='RUNNING'",task.taskId(),task.executionId());
                return updated==1;
            }));
            if(changed)discard(execution.fileKey());
        }
        return true;
    }
    private long stream(ExportTask task,Writer out)
    {
        BoundTelemetryQuery query=new BoundTelemetryQuery(task.assetId(),task.metricId(),task.startUtc(),task.endUtc(),task.layer());
        String columns=task.layer().equals("raw")?
            "original_start AS start_utc,original_end AS end_utc,raw_value AS value_num,original_unit AS unit_name,source_quality AS quality,time_semantics,batch_id,source_row_key,NULL AS normalization_version,NULL AS normalization_execution_id":
            "s.interval_start AS start_utc,s.interval_end AS end_utc,s.value_num,s.unit_name,s.quality,s.time_semantics,r.batch_id,r.source_row_key,s.normalization_version,s.normalization_execution_id";
        String sql=task.layer().equals("raw")?"SELECT "+columns+" FROM pv_raw_telemetry WHERE "+filter("raw")+" ORDER BY original_start,raw_id":
            "SELECT "+columns+" FROM pv_standard_telemetry s JOIN pv_raw_telemetry r ON s.raw_id=r.raw_id WHERE s.asset_id=? AND s.metric_id=? AND s.interval_start>=? AND s.interval_start<? AND s.standard_id<=? ORDER BY s.interval_start,s.standard_id";
        return jdbc.query(connection->{
            PreparedStatement statement=connection.prepareStatement(sql,ResultSet.TYPE_FORWARD_ONLY,ResultSet.CONCUR_READ_ONLY);
            statement.setFetchSize(Integer.MIN_VALUE);statement.setQueryTimeout(120);Object[] values=parameters(query,task.sourceWatermark());
            for(int i=0;i<values.length;i++)statement.setObject(i+1,values[i]);return statement;
        },(ResultSetExtractor<Long>)result->{
            long count=0;
            while(result.next())
            {
                if(Thread.currentThread().isInterrupted())throw new IllegalStateException("Export interrupted");
                if(++count>MAX_ROWS)throw new ExportFailure("ROW_LIMIT");
                try{csv.row(out,Arrays.asList(task.assetCode(),task.metricCode(),instant(result,"start_utc"),instant(result,"end_utc"),result.getBigDecimal("value_num"),result.getString("unit_name"),result.getString("quality"),result.getString("time_semantics"),result.getLong("batch_id"),result.getString("source_row_key"),result.getString("normalization_version"),result.getObject("normalization_execution_id")));}
                catch(IOException error){throw new UncheckedIOException(error);}
            }
            return count;
        });
    }
    private String instant(ResultSet r,String column) throws SQLException
    {LocalDateTime value=r.getObject(column,LocalDateTime.class);return value==null?null:value.toInstant(ZoneOffset.UTC).toString();}
    private String table(String layer){return layer.equals("raw")?"pv_raw_telemetry":"pv_standard_telemetry";}
    private String id(String layer){return layer.equals("raw")?"raw_id":"standard_id";}
    private String filter(String layer)
    {String start=layer.equals("raw")?"original_start":"interval_start";return "asset_id=? AND metric_id=? AND "+start+">=? AND "+start+"<? AND "+id(layer)+"<=?";}
    private Object[] parameters(BoundTelemetryQuery q,long watermark){return new Object[]{q.assetId(),q.metricId(),q.startUtc(),q.endUtc(),watermark};}
    /** Called under the shared worker lease before any new task is claimed. */
    @Override public void recoverInterrupted()
    {
        transaction.executeWithoutResult(status->{
            jdbc.update("UPDATE pv_export_execution e JOIN pv_export_task t ON t.current_execution_id=e.execution_id SET e.state='INTERRUPTED',e.finished_at=?,e.error_code='SERVICE_RESTART',e.error_summary='服务重启；请显式重试' WHERE t.state='RUNNING' AND e.state='RUNNING'",utcNow());
            jdbc.update("UPDATE pv_export_task SET state='INTERRUPTED' WHERE state='RUNNING'");
        });
        // Includes artifacts left by a crash immediately after committing FAILED.
        var keys=jdbc.queryForList("SELECT file_key FROM pv_export_execution WHERE state IN ('FAILED','INTERRUPTED') AND file_key IS NOT NULL",String.class);
        keys.forEach(this::discard);
    }
    private void discard(String key)
    {try{files.discard(key);}catch(IOException error){log.error("Cannot remove owned unpublished export artifact {}",key,error);}}
    public Download download(long id,long user,boolean admin)
    {
        ExportTask task=requireOwned(id,user,admin);ExportExecution execution=current(task);
        if(!task.state().equals("SUCCESS") || !execution.state().equals("SUCCESS"))throw new ServiceException("导出尚未成功，无法下载",409);
        try
        {
            Path path=files.file(execution.fileKey(),"csv");
            if(!Files.isRegularFile(path) || Files.size(path)!=execution.fileBytes() || !files.hash(path).equals(execution.fileSha256()))throw new IOException("Export artifact missing or changed");
            return new Download(path,execution.fileBytes(),"energy-export-"+task.taskId()+"-"+task.executionId()+".csv");
        }
        catch(IOException error){throw new ServiceException("导出文件缺失或校验失败，请重新申请",409);}
    }
    private static class ExportFailure extends RuntimeException
    {private final String code;ExportFailure(String code){super(code);this.code=code;}}
}
