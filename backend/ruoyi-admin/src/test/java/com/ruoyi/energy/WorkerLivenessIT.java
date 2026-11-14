package com.ruoyi.energy;
import static org.junit.jupiter.api.Assertions.*;
import java.util.List;
import java.util.concurrent.*;
import com.ruoyi.energy.asset.service.AssetCatalogService;
import com.ruoyi.energy.importing.parser.ParserRegistry;
import com.ruoyi.energy.importing.service.*;
import com.ruoyi.energy.task.*;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
class WorkerLivenessIT extends SourceImportSupport
{
    @Autowired ParserRegistry registry;
    @Autowired ImportFileStore files;
    @Autowired TelemetryWriteService writer;
    @Autowired AssetCatalogService catalog;
    @Test void fatalScheduledHandlerMakesReadinessDownAndStopReleasesOwnedLease() throws Exception
    {
        assertEquals(0,jdbc.queryForObject("SELECT COUNT(*) FROM pv_import_task WHERE state IN ('QUEUED','RUNNING')",Integer.class));
        CountDownLatch invoked=new CountDownLatch(1);
        BackgroundTaskHandler fatal=new BackgroundTaskHandler(){public void recoverInterrupted(){}public boolean processOne(){invoked.countDown();throw new AssertionError("Controlled fatal handler; no OOM");}};
        PersistentTaskWorker owned=new PersistentTaskWorker(tasks,registry,files,writer,dataSource,catalog,List.of(fatal),true);
        try
        {
            owned.start();assertTrue(invoked.await(5,TimeUnit.SECONDS));long deadline=System.nanoTime()+TimeUnit.SECONDS.toNanos(3);
            while(System.nanoTime()<deadline && !owned.status().equals("DOWN"))Thread.sleep(10);
            assertEquals("DOWN",owned.status());
        }
        finally{owned.stop();}
        assertEquals(1,jdbc.queryForObject("SELECT IS_FREE_LOCK(CONCAT('energy-worker:',DATABASE()))",Integer.class));
    }
}
