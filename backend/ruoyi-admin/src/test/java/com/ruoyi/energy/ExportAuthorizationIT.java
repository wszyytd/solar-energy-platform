package com.ruoyi.energy;

import static org.junit.jupiter.api.Assertions.*;
import java.nio.charset.StandardCharsets;
import java.nio.file.*;
import java.util.*;
import com.fasterxml.jackson.databind.JsonNode;
import com.ruoyi.energy.task.TaskExecutionService;
import org.junit.jupiter.api.*;
import org.springframework.http.*;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.test.context.*;

class ExportAuthorizationIT extends SourceImportSupport
{
    @org.springframework.beans.factory.annotation.Autowired com.ruoyi.energy.exporting.service.ExportTaskService exportTasks;
    long assetId,metric,batch;
    HttpHeaders owner,other,admin;
    final List<Long> users=new ArrayList<>();
    final List<String> names=new ArrayList<>();
    private static final Path exports;
    static {try{exports=Files.createTempDirectory("energy-export-it-");}catch(Exception e){throw new ExceptionInInitializerError(e);}}
    @DynamicPropertySource static void exportDirectory(DynamicPropertyRegistry p){p.add("energy.export.directory",()->exports.toString());}
    @BeforeEach void exportFixture()
    {
        String code="export-"+UUID.randomUUID();asset(code,"pv_generation_station");
        assetId=jdbc.queryForObject("SELECT asset_id FROM pv_asset WHERE asset_code=?",Long.class,code);
        metric=jdbc.queryForObject("SELECT metric_id FROM pv_metric WHERE metric_code='PV_ACTIVE_POWER_W'",Long.class);
        batch=TaskExecutionService.insert(jdbc,"INSERT INTO pv_source_batch(source_system,source_filename,source_type,mapping_version,imported_at,status) VALUES('EXPORT_IT','fixture.json','TEST','test',?,'SUCCESS')",TaskExecutionService.utcNow());extraBatches.add(batch);
        raw("2024-01-01 00:00:00","1.25","=SUM(A1)");raw("2024-01-01 02:00:00","-2.5","中文,\"来源\"");
        owner=viewer();other=viewer();admin=login("admin","admin123");
    }
    private HttpHeaders viewer()
    {
        String name="ex_"+UUID.randomUUID().toString().substring(0,8),password="Ex!"+UUID.randomUUID().toString().substring(0,16);
        jdbc.update("INSERT INTO sys_user(dept_id,user_name,nick_name,password,status,del_flag,create_by,create_time) VALUES(100,?,?,?,'0','0','energy-it',NOW())",name,name,new BCryptPasswordEncoder().encode(password));
        long user=jdbc.queryForObject("SELECT user_id FROM sys_user WHERE user_name=?",Long.class,name);users.add(user);names.add(name);
        jdbc.update("INSERT INTO sys_user_role(user_id,role_id) SELECT ?,role_id FROM sys_role WHERE role_key='energy_viewer'",user);
        return login(name,password);
    }
    private void raw(String start,String value,String row)
    {jdbc.update("INSERT INTO pv_raw_telemetry(asset_id,metric_id,batch_id,source_system,source_row_key,original_start,original_end,raw_value,original_unit,time_semantics) VALUES(?,?,?,'EXPORT_IT',?,?,?,?,'W','POINT')",assetId,metric,batch,row,start,start,new java.math.BigDecimal(value));}
    private Map<String,Object> request()
    {return Map.of("assetId",assetId,"metricId",metric,"start","2024-01-01T00:00:00Z","end","2024-01-02T00:00:00Z","layer","raw");}
    private JsonNode post(String path,Object body,HttpHeaders who)
    {return http.exchange(path,HttpMethod.POST,new HttpEntity<>(body,who),JsonNode.class).getBody();}
    private long submit()
    {JsonNode r=post("/api/v1/energy/exports",request(),owner);assertEquals(200,r.path("code").asInt(),r.toString());return r.path("data").path("taskId").asLong();}
    private JsonNode detail(long id){return get("/api/v1/energy/exports/"+id,owner).path("data");}
    private ResponseEntity<byte[]> download(long id,HttpHeaders who)
    {return http.exchange("/api/v1/energy/exports/"+id+"/download",HttpMethod.GET,new HttpEntity<>(who),byte[].class);}
    private int errorCode(ResponseEntity<byte[]> response) throws Exception
    {return new com.fasterxml.jackson.databind.ObjectMapper().readTree(response.getBody()).path("code").asInt();}

    @Test void onlyOwnerAndAdminCanInspectOrDownloadAndNoMissingRowsAreInvented() throws Exception
    {
        long id=submit();assertEquals("QUEUED",detail(id).path("task").path("state").asText());
        assertEquals(409,errorCode(download(id,owner)));assertTrue(worker.runOne());
        assertEquals("SUCCESS",detail(id).path("task").path("state").asText());
        assertEquals(403,get("/api/v1/energy/exports/"+id,other).path("code").asInt());
        assertEquals(403,errorCode(download(id,other)));assertEquals(401,errorCode(download(id,new HttpHeaders())));
        ResponseEntity<byte[]> result=download(id,owner);assertEquals(MediaType.parseMediaType("text/csv;charset=UTF-8"),result.getHeaders().getContentType());
        String csv=new String(result.getBody(),StandardCharsets.UTF_8);assertTrue(csv.startsWith("\uFEFF"));
        assertEquals(3,csv.split("\r\n").length);assertTrue(csv.contains("\"'=SUM(A1)\""));assertTrue(csv.contains(",-2.50000000,"));
        assertFalse(csv.contains("2024-01-01T01:00:00Z"));assertArrayEquals(result.getBody(),download(id,admin).getBody());
        assertFalse(detail(id).toString().contains(exports.toString()));
    }
    @Test void freezesDataBoundaryAndRejectsInjectedPathsAndInvalidFilters() throws Exception
    {
        long id=submit();raw("2024-01-01 03:00:00","9","later");assertTrue(worker.runOne());
        assertEquals(2,detail(id).path("executions").get(0).path("rowCount").asInt());
        assertFalse(new String(download(id,owner).getBody(),StandardCharsets.UTF_8).contains("later"));
        assertEquals(400,post("/api/v1/energy/exports",Map.of("assetId",assetId,"metricId",metric,"layer","../../other","start","2024-01-01T00:00:00Z","end","2024-01-02T00:00:00Z"),owner).path("code").asInt());
        assertEquals(400,get("/api/v1/energy/exports/not-a-number/download",owner).path("code").asInt());
        assertEquals(400,post("/api/v1/energy/exports",Map.of("assetId",assetId,"metricId",metric,"start","bad","end","bad"),owner).path("code").asInt());
        assertEquals(404,get("/api/v1/energy/exports/999999999",owner).path("code").asInt());
    }
    @Test void moreThanOneHundredThousandRowsFailsWithoutPublishingHalfFile() throws Exception
    {
        String digits="(SELECT 0 n UNION ALL SELECT 1 UNION ALL SELECT 2 UNION ALL SELECT 3 UNION ALL SELECT 4 UNION ALL SELECT 5 UNION ALL SELECT 6 UNION ALL SELECT 7 UNION ALL SELECT 8 UNION ALL SELECT 9)";
        jdbc.update("INSERT INTO pv_raw_telemetry(asset_id,metric_id,batch_id,source_system,source_row_key,original_start,original_end,raw_value,original_unit,time_semantics) SELECT ?,?,?,'EXPORT_IT',CONCAT('bulk-',a.n,b.n,c.n,d.n,e.n),'2024-01-01 04:00:00','2024-01-01 04:00:00',1,'W','POINT' FROM "+digits+" a CROSS JOIN "+digits+" b CROSS JOIN "+digits+" c CROSS JOIN "+digits+" d CROSS JOIN "+digits+" e",assetId,metric,batch);
        long id=submit();assertTrue(worker.runOne());JsonNode task=detail(id);
        assertEquals("FAILED",task.path("task").path("state").asText());assertEquals("ROW_LIMIT",task.path("executions").get(0).path("errorCode").asText());
        assertEquals(409,errorCode(download(id,owner)));try(var files=Files.list(exports)){assertEquals(0,files.count());}
    }
    @Test void dataRemovedAfterSubmissionFailsWithoutFileAndExplicitRetryKeepsHistory() throws Exception
    {
        long id=submit();jdbc.update("DELETE FROM pv_raw_telemetry WHERE asset_id=? AND source_row_key='=SUM(A1)'",assetId);assertTrue(worker.runOne());
        assertEquals("FAILED",detail(id).path("task").path("state").asText());assertEquals(409,errorCode(download(id,owner)));
        assertEquals(403,post("/api/v1/energy/exports/"+id+"/retry",Map.of(),other).path("code").asInt());
        assertEquals(200,post("/api/v1/energy/exports/"+id+"/retry",Map.of(),owner).path("code").asInt());assertTrue(worker.runOne());
        assertEquals(2,detail(id).path("executions").size());assertEquals("FAILED",detail(id).path("task").path("state").asText());
        try(var files=Files.list(exports)){assertEquals(0,files.count());}
    }
    @Test void restartMarksRunningInterruptedKeepsQueueAndRetryCreatesNewExecution() throws Exception
    {
        long interrupted=submit(),queued=submit();String key=UUID.randomUUID().toString();
        jdbc.update("UPDATE pv_export_task SET state='RUNNING' WHERE task_id=?",interrupted);
        jdbc.update("UPDATE pv_export_execution SET state='RUNNING',file_key=? WHERE task_id=?",key,interrupted);
        Files.writeString(exports.resolve(key+".tmp"),"unfinished");Files.writeString(exports.resolve(key+".csv"),"unpublished");
        Path unrelated=exports.resolve("operator-note.txt");Files.writeString(unrelated,"keep");
        try
        {
            exportTasks.recoverInterrupted();assertEquals("INTERRUPTED",detail(interrupted).path("task").path("state").asText());
            assertEquals("QUEUED",detail(queued).path("task").path("state").asText());
            assertFalse(Files.exists(exports.resolve(key+".tmp")));assertFalse(Files.exists(exports.resolve(key+".csv")));assertEquals("keep",Files.readString(unrelated));
            assertEquals(409,errorCode(download(interrupted,owner)));
            assertEquals(200,post("/api/v1/energy/exports/"+interrupted+"/retry",Map.of(),owner).path("code").asInt());
            assertTrue(worker.runOne());assertTrue(worker.runOne());
            assertEquals("SUCCESS",detail(interrupted).path("task").path("state").asText());assertEquals("SUCCESS",detail(queued).path("task").path("state").asText());
            assertEquals(2,detail(interrupted).path("executions").size());assertEquals("INTERRUPTED",detail(interrupted).path("executions").get(0).path("state").asText());
        }
        finally{Files.deleteIfExists(unrelated);}
    }
    @Test void fullExportQueueReturnsRetryableErrorAndQueuedTasksCannotBeRetried()
    {
        long first=submit();for(int i=1;i<32;i++)submit();
        assertEquals(503,post("/api/v1/energy/exports",request(),owner).path("code").asInt());
        assertEquals(409,post("/api/v1/energy/exports/"+first+"/retry",Map.of(),owner).path("code").asInt());
    }
    @AfterEach void removeExportFixture() throws Exception
    {
        for(HttpHeaders headers:new HttpHeaders[]{owner,other,admin})if(headers!=null)logout(headers);
        if(jdbc.queryForObject("SELECT COUNT(*) FROM information_schema.TABLES WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='pv_export_task'",Integer.class)==1)
        {
            var paths=jdbc.queryForList("SELECT e.file_key FROM pv_export_execution e JOIN pv_export_task t ON e.task_id=t.task_id WHERE t.asset_id=? AND e.file_key IS NOT NULL",String.class,assetId);
            for(String key:paths)if(key.matches("[a-f0-9-]{36}")){Files.deleteIfExists(exports.resolve(key+".tmp"));Files.deleteIfExists(exports.resolve(key+".csv"));}
            jdbc.update("DELETE e FROM pv_export_execution e JOIN pv_export_task t ON e.task_id=t.task_id WHERE t.asset_id=?",assetId);jdbc.update("DELETE FROM pv_export_task WHERE asset_id=?",assetId);
        }
        for(int i=0;i<users.size();i++){jdbc.update("DELETE FROM sys_user_role WHERE user_id=?",users.get(i));jdbc.update("DELETE FROM sys_user WHERE user_id=?",users.get(i));jdbc.update("DELETE FROM sys_logininfor WHERE user_name=?",names.get(i));}
    }
}
