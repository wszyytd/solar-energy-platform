package com.ruoyi.energy.task;

import java.nio.charset.StandardCharsets;
import java.security.*;
import java.sql.*;
import java.time.*;
import java.util.*;
import javax.sql.DataSource;
import com.fasterxml.jackson.annotation.JsonIgnore;
import com.ruoyi.common.exception.ServiceException;
import com.ruoyi.energy.importing.dto.ImportContext;
import com.ruoyi.energy.importing.service.ImportFileStore.StoredFile;
import org.springframework.jdbc.core.*;
import org.springframework.jdbc.support.GeneratedKeyHolder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

@Service
public class TaskExecutionService
{
    private final JdbcTemplate jdbc;
    private final TransactionTemplate transaction;
    public TaskExecutionService(DataSource source,PlatformTransactionManager manager) {jdbc=new JdbcTemplate(source);transaction=new TransactionTemplate(manager);}
    public record ImportTask(long taskId,String sourceHash,String originalFilename,long fileBytes,String format,
                             ImportContext context,long batchId,TaskState state,long executionId,long createdBy,
                             @JsonIgnore String archivePath) {}
    public record Submission(long taskId,long executionId,String state,boolean duplicate) {}
    public record Page(List<?> rows,long total) {}
    public static String sha256(String value)
    {
        try{return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(value.getBytes(StandardCharsets.UTF_8)));}
        catch(NoSuchAlgorithmException impossible){throw new IllegalStateException(impossible);}
    }

    public Submission submit(StoredFile file,String format,ImportContext context,long user)
    {
        String key=sha256(String.join("\n",file.hash(),format,context.mappingVersion(),Long.toString(context.serviceAreaId()),Objects.toString(context.assetId(),""),Objects.toString(context.sourceUnit(),"")));
        return transaction.execute(status->{
            gate();
            var existing=jdbc.query("SELECT * FROM pv_import_task WHERE request_key=?",this::read,key);
            if(!existing.isEmpty())return submission(existing.get(0),true);
            capacity();
            long batch=insert(jdbc,"INSERT INTO pv_source_batch(source_system,source_filename,source_type,source_hash,mapping_version,imported_at,status,source_timezone,source_archive_path) VALUES('UPLOAD',?,?,?,?,?,'QUEUED','Asia/Shanghai',?)",file.originalName(),format,file.hash(),context.mappingVersion(),utcNow(),file.relativePath());
            long id=insert(jdbc,"INSERT INTO pv_import_task(request_key,source_hash,original_filename,archive_path,file_bytes,format_code,mapping_version,service_area_id,target_asset_id,source_unit,batch_id,state,created_by) VALUES(?,?,?,?,?,?,?,?,?,?,?,'QUEUED',?)",key,file.hash(),file.originalName(),file.relativePath(),file.bytes(),format,context.mappingVersion(),context.serviceAreaId(),context.assetId(),context.sourceUnit(),batch,user);
            long execution=insert(jdbc,"INSERT INTO pv_task_execution(task_id,state,requested_by) VALUES(?,'QUEUED',?)",id,user);
            jdbc.update("UPDATE pv_import_task SET current_execution_id=? WHERE task_id=?",execution,id);
            return new Submission(id,execution,"QUEUED",false);
        });
    }

    public Submission retry(long id,long user)
    {
        return transaction.execute(status->{
            gate();ImportTask task=locked(id);
            if(!task.state().retryable())throw new ServiceException("仅失败、部分成功或中断任务可重试",409);
            capacity();long execution=insert(jdbc,"INSERT INTO pv_task_execution(task_id,state,requested_by) VALUES(?,'QUEUED',?)",id,user);
            jdbc.update("UPDATE pv_import_task SET state='QUEUED',current_execution_id=? WHERE task_id=?",execution,id);
            jdbc.update("UPDATE pv_source_batch SET status='QUEUED' WHERE batch_id=?",task.batchId());
            return new Submission(id,execution,"QUEUED",false);
        });
    }
    private void gate() {jdbc.queryForObject("SELECT gate_id FROM pv_task_gate WHERE gate_id=1 FOR UPDATE",Integer.class);}
    private void capacity()
    {
        if(jdbc.queryForObject("SELECT COUNT(*) FROM pv_import_task WHERE state IN ('QUEUED','RUNNING')",Long.class)>=64)throw new ServiceException("导入队列已满，请稍后重试",503);
    }
    private Submission submission(ImportTask task,boolean duplicate) {return new Submission(task.taskId(),task.executionId(),task.state().name(),duplicate);}
    public ImportTask require(long id)
    {
        var rows=jdbc.query("SELECT * FROM pv_import_task WHERE task_id=?",this::read,id);
        if(rows.isEmpty())throw new ServiceException("导入任务不存在",404);return rows.get(0);
    }
    private ImportTask locked(long id)
    {
        var rows=jdbc.query("SELECT * FROM pv_import_task WHERE task_id=? FOR UPDATE",this::read,id);
        if(rows.isEmpty())throw new ServiceException("导入任务不存在",404);return rows.get(0);
    }
    private ImportTask read(ResultSet r,int row) throws SQLException
    {
        return new ImportTask(r.getLong("task_id"),r.getString("source_hash"),r.getString("original_filename"),r.getLong("file_bytes"),r.getString("format_code"),new ImportContext(r.getLong("service_area_id"),r.getObject("target_asset_id",Long.class),r.getString("mapping_version"),r.getString("source_unit")),r.getLong("batch_id"),TaskState.valueOf(r.getString("state")),r.getLong("current_execution_id"),r.getLong("created_by"),r.getString("archive_path"));
    }
    public List<Map<String,Object>> executions(long id)
    {
        require(id);
        return jdbc.queryForList("SELECT execution_id AS executionId,state,requested_by AS requestedBy,started_at AS startedAt,finished_at AS finishedAt,parsed_count AS parsedCount,raw_inserted AS rawInserted,standard_inserted AS standardInserted,duplicate_count AS duplicateCount,conflict_count AS conflictCount,failed_count AS failedCount,error_summary AS errorSummary FROM pv_task_execution WHERE task_id=? ORDER BY execution_id",id);
    }
    public Page list(int page,int size)
    {
        return new Page(jdbc.query("SELECT * FROM pv_import_task ORDER BY task_id DESC LIMIT ? OFFSET ?",this::read,size,offset(page,size)),jdbc.queryForObject("SELECT COUNT(*) FROM pv_import_task",Long.class));
    }
    public Page errors(long taskId,Long executionId,int page,int size)
    {
        ImportTask task=require(taskId);long execution=executionId==null?task.executionId():executionId;
        if(jdbc.queryForObject("SELECT COUNT(*) FROM pv_task_execution WHERE execution_id=? AND task_id=?",Integer.class,execution,taskId)==0)throw new ServiceException("执行记录不存在",404);
        var rows=jdbc.queryForList("SELECT error_id AS errorId,source_row_key AS sourceRowKey,error_code AS errorCode,message FROM pv_import_error WHERE execution_id=? ORDER BY error_id LIMIT ? OFFSET ?",execution,size,offset(page,size));
        return new Page(rows,jdbc.queryForObject("SELECT COUNT(*) FROM pv_import_error WHERE execution_id=?",Long.class,execution));
    }
    private long offset(int page,int size)
    {
        if(page<1 || size<1 || size>100)throw new ServiceException("分页参数不合法，pageSize最大100",400);return (long)(page-1)*size;
    }

    public ImportTask claimNext()
    {
        return transaction.execute(status->{
            List<Long> ids=jdbc.queryForList("SELECT task_id FROM pv_import_task WHERE state='QUEUED' ORDER BY task_id LIMIT 1 FOR UPDATE SKIP LOCKED",Long.class);
            if(ids.isEmpty())return null;
            ImportTask task=locked(ids.get(0));
            if(jdbc.update("UPDATE pv_import_task SET state='RUNNING' WHERE task_id=? AND state='QUEUED'",task.taskId())!=1)return null;
            if(jdbc.update("UPDATE pv_task_execution SET state='RUNNING',started_at=? WHERE execution_id=? AND state='QUEUED'",utcNow(),task.executionId())!=1)throw new IllegalStateException("Task execution state mismatch");
            jdbc.update("UPDATE pv_source_batch SET status='RUNNING' WHERE batch_id=?",task.batchId());
            return require(task.taskId());
        });
    }

    /** Called once only after the single-instance database lease has been acquired. */
    public void recoverInterrupted()
    {
        transaction.executeWithoutResult(status->{
            jdbc.update("UPDATE pv_task_execution e JOIN pv_import_task t ON t.current_execution_id=e.execution_id SET e.state='INTERRUPTED',e.finished_at=?,e.error_summary='服务重启；请显式重试' WHERE t.state='RUNNING' AND e.state='RUNNING'",utcNow());
            jdbc.update("UPDATE pv_source_batch b JOIN pv_import_task t ON b.batch_id=t.batch_id SET b.status='INTERRUPTED' WHERE t.state='RUNNING'");
            jdbc.update("UPDATE pv_import_task SET state='INTERRUPTED' WHERE state='RUNNING'");
        });
    }
    public void finish(long executionId)
    {
        transaction.executeWithoutResult(status->{
            Map<String,Object> e=jdbc.queryForMap("SELECT * FROM pv_task_execution WHERE execution_id=? FOR UPDATE",executionId);
            if(!"RUNNING".equals(e.get("state")))throw new IllegalStateException("Execution is no longer running");
            long good=((Number)e.get("raw_inserted")).longValue()+((Number)e.get("duplicate_count")).longValue();
            long bad=((Number)e.get("conflict_count")).longValue()+((Number)e.get("failed_count")).longValue();
            String state=bad==0 && good>0?"SUCCESS":good>0?"PARTIAL":"FAILED";
            jdbc.update("UPDATE pv_task_execution SET state=?,finished_at=? WHERE execution_id=?",state,utcNow(),executionId);
            jdbc.update("UPDATE pv_import_task SET state=? WHERE task_id=? AND current_execution_id=? AND state='RUNNING'",state,e.get("task_id"),executionId);
            jdbc.update("UPDATE pv_source_batch b JOIN pv_import_task t ON t.batch_id=b.batch_id SET b.status=?,b.raw_count=(SELECT COUNT(*) FROM pv_raw_telemetry r WHERE r.batch_id=b.batch_id) WHERE t.task_id=?",state,e.get("task_id"));
        });
    }
    public static LocalDateTime utcNow() {return LocalDateTime.now(Clock.systemUTC());}
    public static long insert(JdbcTemplate jdbc,String sql,Object... values)
    {
        GeneratedKeyHolder key=new GeneratedKeyHolder();
        jdbc.update(connection->{PreparedStatement statement=connection.prepareStatement(sql,Statement.RETURN_GENERATED_KEYS);for(int i=0;i<values.length;i++)statement.setObject(i+1,values[i]);return statement;},key);
        return Objects.requireNonNull(key.getKey()).longValue();
    }
}
