package com.ruoyi.energy.task;

import java.io.InputStream;
import java.sql.*;
import java.util.*;
import java.util.concurrent.*;
import javax.sql.DataSource;
import jakarta.annotation.PreDestroy;
import com.ruoyi.energy.importing.dto.ParsedSample;
import com.ruoyi.energy.importing.dto.ImportContext;
import com.ruoyi.energy.asset.service.AssetCatalogService;
import com.ruoyi.energy.importing.parser.*;
import com.ruoyi.energy.importing.service.*;
import org.slf4j.*;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.context.event.ApplicationReadyEvent;
import org.springframework.context.event.EventListener;
import org.springframework.stereotype.Component;

/** One worker, one in-flight file; the bounded queue lives in MySQL, not JVM memory. */
@Component
public class PersistentTaskWorker
{
    private static final Logger log=LoggerFactory.getLogger(PersistentTaskWorker.class);
    private final TaskExecutionService tasks;
    private final ParserRegistry registry;
    private final ImportFileStore files;
    private final TelemetryWriteService writer;
    private final DataSource source;
    private final AssetCatalogService catalog;
    private final boolean enabled;
    private final List<BackgroundTaskHandler> background;
    private int nextHandler;
    private volatile ScheduledExecutorService executor;
    private volatile ScheduledFuture<?> scheduled;
    private volatile Connection lease;
    public PersistentTaskWorker(TaskExecutionService tasks,ParserRegistry registry,ImportFileStore files,TelemetryWriteService writer,DataSource source,AssetCatalogService catalog,List<BackgroundTaskHandler> background,@Value("${energy.tasks.enabled:true}") boolean enabled)
    {this.tasks=tasks;this.registry=registry;this.files=files;this.writer=writer;this.source=source;this.catalog=catalog;this.enabled=enabled;this.background=List.copyOf(background);}

    @EventListener(ApplicationReadyEvent.class)
    public void start() throws SQLException
    {
        if(!enabled)return;
        lease=source.getConnection();
        try(PreparedStatement statement=lease.prepareStatement("SELECT GET_LOCK(CONCAT('energy-worker:',DATABASE()),0)"))
        {
            try(ResultSet result=statement.executeQuery())
            {if(!result.next() || result.getInt(1)!=1){lease.close();lease=null;throw new IllegalStateException("Another energy worker owns this database; single instance required");}}
        }
        tasks.recoverInterrupted();
        background.forEach(BackgroundTaskHandler::recoverInterrupted);
        executor=Executors.newSingleThreadScheduledExecutor(r->{Thread thread=new Thread(r,"energy-task-worker");thread.setDaemon(true);return thread;});
        scheduled=executor.scheduleWithFixedDelay(()->{
            try
            {
                if(!ownsLease())throw new IllegalStateException("Energy worker lease lost");
                runOne();
            }
            catch(Exception error){log.error("Energy import worker stopped; inspect dependency and restart backend",error);executor.shutdown();}
        },0,1,TimeUnit.SECONDS);
    }

    /** Explicit entry point also permits deterministic integration tests with scheduling disabled. */
    public synchronized boolean runOne()
    {
        int count=background.size()+1;
        for(int attempt=0;attempt<count;attempt++)
        {
            int index=(nextHandler+attempt)%count;
            boolean processed=index==0?runImportOne():background.get(index-1).processOne();
            if(processed){nextHandler=(index+1)%count;return true;}
        }
        return false;
    }

    private boolean runImportOne()
    {
        var task=tasks.claimNext();if(task==null)return false;
        log.info("Import task {} execution {} started ({})",task.taskId(),task.executionId(),task.format());
        List<ParsedSample> buffer=new ArrayList<>(250);
        TelemetryParser.SampleConsumer sink=new TelemetryParser.SampleConsumer()
        {
            long processed;
            private void checkLimit()
            {
                if(Thread.currentThread().isInterrupted())throw new IllegalStateException("Import interrupted");
                if(++processed>250000)throw new IllegalArgumentException("Sample limit exceeded");
            }
            private void flush() {if(!buffer.isEmpty()){writer.writeBatch(task.executionId(),List.copyOf(buffer));buffer.clear();}}
            public void relation(String parent,List<String> children) {flush();writer.saveAggregation(task.executionId(),parent,children);}
            public void sample(ParsedSample sample) {checkLimit();buffer.add(sample);if(buffer.size()==250)flush();}
            public void error(String row,String code,String message) {checkLimit();flush();writer.recordError(task.executionId(),row,code,message);}
        };
        try(InputStream input=files.open(task.archivePath(),task.sourceHash()))
        {
            var context=task.context();
            if(context.assetId()!=null)context=new ImportContext(context.serviceAreaId(),context.assetId(),context.mappingVersion(),context.sourceUnit(),catalog.requireAsset(context.assetId()).getAssetCode());
            registry.require(task.format(),context.mappingVersion()).parse(input,context,sink);
            if(!buffer.isEmpty()){writer.writeBatch(task.executionId(),List.copyOf(buffer));buffer.clear();}
            if(((Number)tasks.executions(task.taskId()).stream().filter(e->((Number)e.get("executionId")).longValue()==task.executionId()).findFirst().orElseThrow().get("parsedCount")).longValue()==0)writer.recordError(task.executionId(),"file","EMPTY_DATA","文件中没有可处理数据");
        }
        catch(Exception error)
        {
            log.warn("Import task {} execution {} failed",task.taskId(),task.executionId(),error);
            if(Thread.currentThread().isInterrupted())return true;
            // Parsing may fail after yielding valid samples but before filling one batch.
            if(!buffer.isEmpty())
            {
                try{writer.writeBatch(task.executionId(),List.copyOf(buffer));buffer.clear();}
                catch(RuntimeException writeError){log.warn("Import task {} execution {} could not commit pending samples",task.taskId(),task.executionId(),writeError);}
            }
            writer.recordError(task.executionId(),"file","PARSER_FAILURE","文件解析或写入失败，请检查格式与映射");
        }
        tasks.finish(task.executionId());log.info("Import task {} execution {} finished {}",task.taskId(),task.executionId(),tasks.require(task.taskId()).state());return true;
    }

    /** Does not take the long-running file-processing monitor. */
    public String status()
    {
        if(!enabled)return "DISABLED";
        ScheduledExecutorService running=executor;
        ScheduledFuture<?> loop=scheduled;
        if(running==null || running.isShutdown() || loop==null || loop.isDone() || loop.isCancelled())return "DOWN";
        try{return ownsLease()?"UP":"DOWN";}catch(SQLException unavailable){return "DOWN";}
    }
    private boolean ownsLease() throws SQLException
    {
        Connection current=lease;if(current==null)return false;
        synchronized(current)
        {
            if(!current.isValid(2))return false;
            try(PreparedStatement statement=current.prepareStatement("SELECT COALESCE(IS_USED_LOCK(CONCAT('energy-worker:',DATABASE()))=CONNECTION_ID(),0)"))
            {statement.setQueryTimeout(2);try(ResultSet result=statement.executeQuery()){return result.next() && result.getInt(1)==1;}}
        }
    }
    @PreDestroy public void stop() throws Exception
    {
        if(executor!=null){executor.shutdownNow();if(!executor.awaitTermination(10,TimeUnit.SECONDS))return;}
        if(lease!=null){synchronized(lease){try(Statement statement=lease.createStatement()){statement.execute("SELECT RELEASE_LOCK(CONCAT('energy-worker:',DATABASE()))");}finally{lease.close();}}}
    }
}
