package com.ruoyi.energy;

import static org.junit.jupiter.api.Assertions.*;
import java.util.*;
import java.util.concurrent.*;
import java.nio.charset.StandardCharsets;
import com.fasterxml.jackson.databind.*;
import com.ruoyi.common.exception.ServiceException;
import com.ruoyi.energy.asset.dto.AssetRequest;
import com.ruoyi.energy.asset.service.AssetCatalogService;
import com.ruoyi.energy.importing.dto.ImportContext;
import com.ruoyi.energy.importing.service.*;
import com.ruoyi.energy.task.TaskExecutionService;
import org.junit.jupiter.api.*;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.*;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

class ReviewDataIntegrityIT extends SourceImportSupport
{
    @Autowired AssetCatalogService catalog;
    @Autowired TelemetryWriteService writer;
    @Autowired PlatformTransactionManager transactions;
    String code;long subject,metric;
    @BeforeEach void subjectFixture()
    {
        code="review-"+UUID.randomUUID();asset(code,"pv_generation_station");subject=jdbc.queryForObject("SELECT asset_id FROM pv_asset WHERE asset_code=?",Long.class,code);
        metric=jdbc.queryForObject("SELECT metric_id FROM pv_metric WHERE metric_code='PV_ACTIVE_POWER_W'",Long.class);
    }
    private TaskExecutionService.Submission json(String value) throws Exception
    {
        byte[] content=new ObjectMapper().writeValueAsBytes(List.of(Map.of("id",39,"label","输出总功率","unit","W","records",List.of(Map.of("time","2024-01-01 00:00:00","value",value)))));
        return imports.submit(new MockMultipartFile("file","numeric.json","application/json",content),"INVERTER_JSON",new ImportContext(area,subject,"inverter-5m-v1",null),1);
    }
    @Test void extremeExponentDoesNotBecomeFabricatedZeroAndFollowingTaskStillRuns() throws Exception
    {
        var invalid=json("1E-1000");assertTrue(worker.runOne());assertEquals("FAILED",tasks.require(invalid.taskId()).state().name());
        assertEquals(0,jdbc.queryForObject("SELECT COUNT(*) FROM pv_raw_telemetry WHERE asset_id=?",Integer.class,subject));
        assertEquals(0,jdbc.queryForObject("SELECT COUNT(*) FROM pv_standard_telemetry WHERE asset_id=?",Integer.class,subject));
        var valid=json("1.25");assertTrue(worker.runOne());assertEquals("SUCCESS",tasks.require(valid.taskId()).state().name());
        assertEquals(1,jdbc.queryForObject("SELECT COUNT(*) FROM pv_standard_telemetry WHERE asset_id=? AND value_num=1.25",Integer.class,subject));
    }
    @Test void validNinetyCharacterAssetCodeSurvivesExportSnapshotAndDownload() throws Exception
    {
        String longCode="A".repeat(90);catalog.update(subject,new AssetRequest(area,longCode,"Long code","pv_generation_station","ACTIVE"));code=longCode;
        var imported=json("1.25");worker.runOne();assertEquals("SUCCESS",tasks.require(imported.taskId()).state().name());
        HttpHeaders admin=login("admin","admin123");
        try
        {
            JsonNode result=http.exchange("/api/v1/energy/exports",HttpMethod.POST,new HttpEntity<>(Map.of("assetId",subject,"metricId",metric,"start","2023-12-31T16:00:00Z","end","2024-01-01T16:00:00Z","layer","standard"),admin),JsonNode.class).getBody();
            assertEquals(200,result.path("code").asInt());long id=result.path("data").path("taskId").asLong();assertTrue(worker.runOne());
            var response=http.exchange("/api/v1/energy/exports/"+id+"/download",HttpMethod.GET,new HttpEntity<>(admin),byte[].class);
            assertTrue(response.getHeaders().getContentType().toString().startsWith("text/csv"));assertTrue(new String(response.getBody(),StandardCharsets.UTF_8).contains("\""+longCode+"\""));
        }
        finally{logout(admin);}
    }
    private record Membership(String parent,long id,List<String> children,long execution) {}
    private Membership membership()
    {
        String parent="p-"+UUID.randomUUID(),child="m-"+UUID.randomUUID();asset(parent,"aggregate_meter");asset(child,"energy_meter");
        long parentId=jdbc.queryForObject("SELECT asset_id FROM pv_asset WHERE asset_code=?",Long.class,parent);
        var job=tasks.submit(new ImportFileStore.StoredFile(UUID.randomUUID()+".bin","relation.xlsx",TaskExecutionService.sha256(UUID.randomUUID().toString()),10),"ENERGY_WORKBOOK",new ImportContext(area,null,"energy-hourly-v1",null),1);
        assertEquals(job.taskId(),tasks.claimNext().taskId());return new Membership(parent,parentId,List.of(child),job.executionId());
    }
    /** The other transaction must be waiting for our row lock, not merely queued in Java. */
    private void awaitDatabaseWait(long connection) throws Exception
    {
        long deadline=System.nanoTime()+TimeUnit.SECONDS.toNanos(10);
        while(System.nanoTime()<deadline)
        {
            var rows=jdbc.queryForList("SELECT TIME,INFO FROM information_schema.PROCESSLIST WHERE ID=?",connection);
            if(!rows.isEmpty() && ((Number)rows.get(0).get("TIME")).longValue()>=1 && Objects.toString(rows.get(0).get("INFO"),"").toLowerCase(Locale.ROOT).contains("pv_asset"))return;
            Thread.sleep(25);
        }
        fail("Other transaction did not reach the database row lock");
    }
    @Test void assetEditRechecksMembershipAfterWaitingForRelationCreation() throws Exception
    {
        var relation=membership();ExecutorService executor=Executors.newSingleThreadExecutor();BlockingQueue<Long> ids=new ArrayBlockingQueue<>(1);List<Future<?>> work=new ArrayList<>();
        try
        {
            new TransactionTemplate(transactions).executeWithoutResult(status->{
                jdbc.queryForObject("SELECT asset_id FROM pv_asset WHERE asset_id=? FOR UPDATE",Long.class,relation.id());
                work.add(executor.submit(()->new TransactionTemplate(transactions).execute(other->{
                    ids.add(jdbc.queryForObject("SELECT CONNECTION_ID()",Long.class));return catalog.update(relation.id(),new AssetRequest(area,relation.parent(),"Parent","pv_generation_station","ACTIVE"));
                })));
                try{awaitDatabaseWait(ids.poll(5,TimeUnit.SECONDS));}catch(Exception e){throw new RuntimeException(e);}
                writer.saveAggregation(relation.execution(),relation.parent(),relation.children());
            });
            ExecutionException error=assertThrows(ExecutionException.class,()->work.get(0).get(10,TimeUnit.SECONDS));assertInstanceOf(ServiceException.class,error.getCause());assertEquals(409,((ServiceException)error.getCause()).getCode());
            assertEquals("aggregate_meter",catalog.requireAsset(relation.id()).getAssetType());assertEquals(1,catalog.members(relation.id()).size());
        }
        finally{executor.shutdownNow();assertTrue(executor.awaitTermination(15,TimeUnit.SECONDS));}
    }
    @Test void relationCreationValidatesCurrentMetadataAfterWaitingForEditCommit() throws Exception
    {
        var relation=membership();ExecutorService executor=Executors.newSingleThreadExecutor();BlockingQueue<Long> ids=new ArrayBlockingQueue<>(1);List<Future<?>> work=new ArrayList<>();
        try
        {
            new TransactionTemplate(transactions).executeWithoutResult(status->{
                catalog.update(relation.id(),new AssetRequest(area,relation.parent(),"Parent","pv_generation_station","ACTIVE"));
                work.add(executor.submit(()->new TransactionTemplate(transactions).execute(other->{
                    ids.add(jdbc.queryForObject("SELECT CONNECTION_ID()",Long.class));writer.saveAggregation(relation.execution(),relation.parent(),relation.children());return null;
                })));
                try{awaitDatabaseWait(ids.poll(5,TimeUnit.SECONDS));}catch(Exception e){throw new RuntimeException(e);}
            });
            ExecutionException error=assertThrows(ExecutionException.class,()->work.get(0).get(10,TimeUnit.SECONDS));assertInstanceOf(IllegalArgumentException.class,error.getCause());assertTrue(catalog.members(relation.id()).isEmpty());
        }
        finally{executor.shutdownNow();assertTrue(executor.awaitTermination(15,TimeUnit.SECONDS));}
    }
    @AfterEach void removeOwnedExportMetadata() throws Exception
    {
        // This test's default export directory is isolated explicitly below.
        for(String key:jdbc.queryForList("SELECT e.file_key FROM pv_export_execution e JOIN pv_export_task t ON e.task_id=t.task_id WHERE t.asset_id=? AND e.file_key IS NOT NULL",String.class,subject))
            if(key.matches("[a-f0-9-]{36}")){java.nio.file.Files.deleteIfExists(exportRoot.resolve(key+".tmp"));java.nio.file.Files.deleteIfExists(exportRoot.resolve(key+".csv"));}
        jdbc.update("DELETE e FROM pv_export_execution e JOIN pv_export_task t ON e.task_id=t.task_id WHERE t.asset_id=?",subject);jdbc.update("DELETE FROM pv_export_task WHERE asset_id=?",subject);
    }
    private static final java.nio.file.Path exportRoot;
    static{try{exportRoot=java.nio.file.Files.createTempDirectory("energy-review-export-");}catch(Exception e){throw new ExceptionInInitializerError(e);}}
    @org.springframework.test.context.DynamicPropertySource static void exportDirectory(org.springframework.test.context.DynamicPropertyRegistry p){p.add("energy.export.directory",()->exportRoot.toString());}
}
