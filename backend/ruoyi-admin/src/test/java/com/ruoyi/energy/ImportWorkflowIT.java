package com.ruoyi.energy;

import static org.junit.jupiter.api.Assertions.*;
import java.io.*;
import java.math.BigDecimal;
import java.time.Instant;
import java.util.*;
import java.util.concurrent.*;
import java.nio.file.*;
import com.fasterxml.jackson.databind.*;
import com.ruoyi.common.exception.ServiceException;
import com.ruoyi.energy.importing.dto.*;
import com.ruoyi.energy.importing.parser.TelemetryParser;
import com.ruoyi.energy.importing.service.*;
import com.ruoyi.energy.task.*;
import org.junit.jupiter.api.*;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.context.annotation.*;
import org.springframework.http.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.test.context.*;
import org.springframework.util.LinkedMultiValueMap;
import org.springframework.core.io.ByteArrayResource;

@Import(ImportWorkflowIT.FixtureConfiguration.class)
class ImportWorkflowIT extends EnergyIntegrationSupport
{
    @Autowired ImportTaskService imports;
    @Autowired TaskExecutionService tasks;
    @Autowired PersistentTaskWorker worker;
    @Autowired TelemetryWriteService writer;
    JdbcTemplate jdbc;
    long area,asset;
    String code,viewer;
    long viewerId;
    private static final Path archive;
    static {try{archive=Files.createTempDirectory("energy-import-it-");}catch(IOException e){throw new ExceptionInInitializerError(e);}}
    @DynamicPropertySource static void isolatedArchive(DynamicPropertyRegistry properties) {properties.add("energy.import.archive",()->archive.toString());}
    @TestConfiguration static class FixtureConfiguration
    {
        @Bean TelemetryParser fixtureParser()
        {
            return new TelemetryParser()
            {
                public String format(){return "FIXTURE_JSON";}
                public String extension(){return "json";}
                public boolean supports(String mapping){return "fixture-v1".equals(mapping);}
                public void parse(InputStream input,ImportContext context,SampleConsumer sink) throws Exception
                {
                    JsonNode source=new ObjectMapper().readTree(input);
                    for(JsonNode row:source.path("rows"))
                    {
                        String key=row.path("row").asText();
                        if(row.path("fatal").asBoolean())throw new IOException("Deliberate parser fixture interruption");
                        if(row.path("bad").asBoolean()){sink.error(key,"BAD_CELL","测试坏单元格");continue;}
                        Instant time=Instant.parse(row.path("time").asText());
                        sink.sample(new ParsedSample(row.path("asset").asText(),"PV_ACTIVE_POWER_W",key,time,time,row.path("value").decimalValue(),"W","POINT",0,true));
                    }
                }
            };
        }
    }
    @BeforeEach void fixture()
    {
        jdbc=new JdbcTemplate(dataSource);code="import-"+UUID.randomUUID();
        jdbc.update("INSERT INTO pv_service_area(area_code,area_name) VALUES(?,?)",code,code);
        area=jdbc.queryForObject("SELECT service_area_id FROM pv_service_area WHERE area_code=?",Long.class,code);
        jdbc.update("INSERT INTO pv_asset(service_area_id,asset_code,asset_name,asset_type) VALUES(?,?,?,'pv_generation_station')",area,code,code);
        asset=jdbc.queryForObject("SELECT asset_id FROM pv_asset WHERE asset_code=?",Long.class,code);
    }
    @AfterEach void cleanup() throws Exception
    {
        var batches=jdbc.queryForList("SELECT batch_id FROM pv_import_task WHERE service_area_id=?",Long.class,area);
        var paths=jdbc.queryForList("SELECT archive_path FROM pv_import_task WHERE service_area_id=?",String.class,area);
        jdbc.update("DELETE k FROM pv_raw_key k JOIN pv_raw_telemetry r ON k.raw_id=r.raw_id WHERE r.asset_id=?",asset);
        jdbc.update("DELETE FROM pv_standard_telemetry WHERE asset_id=?",asset);
        jdbc.update("DELETE FROM pv_raw_telemetry WHERE asset_id=?",asset);
        jdbc.update("DELETE e FROM pv_import_error e JOIN pv_task_execution x ON e.execution_id=x.execution_id JOIN pv_import_task t ON x.task_id=t.task_id WHERE t.service_area_id=?",area);
        jdbc.update("DELETE e FROM pv_task_execution e JOIN pv_import_task t ON e.task_id=t.task_id WHERE t.service_area_id=?",area);
        jdbc.update("DELETE FROM pv_import_task WHERE service_area_id=?",area);
        for(Long batch:batches)jdbc.update("DELETE FROM pv_source_batch WHERE batch_id=?",batch);
        for(String path:paths)Files.deleteIfExists(archive.resolve(path));
        jdbc.update("DELETE FROM pv_asset WHERE asset_id=?",asset);
        jdbc.update("DELETE FROM pv_service_area WHERE service_area_id=?",area);
        if(viewer!=null){jdbc.update("DELETE FROM sys_user_role WHERE user_id=?",viewerId);jdbc.update("DELETE FROM sys_user WHERE user_id=? AND user_name=?",viewerId,viewer);jdbc.update("DELETE FROM sys_logininfor WHERE user_name=?",viewer);}
    }
    private Map<String,Object> row(int hour,int value) {return Map.of("row","r"+hour,"asset",code,"time",Instant.parse("2024-04-01T00:00:00Z").plusSeconds(3600L*hour).toString(),"value",value);}
    private byte[] payload(List<?> rows) throws Exception {return new ObjectMapper().writeValueAsBytes(Map.of("rows",rows));}
    private TaskExecutionService.Submission submit(byte[] bytes) {return imports.submit(new MockMultipartFile("file","fixture.json","application/json",bytes),"FIXTURE_JSON",new ImportContext(area,asset,"fixture-v1",null),1);}
    private Map<String,Object> execution(long id) {return jdbc.queryForMap("SELECT * FROM pv_task_execution WHERE execution_id=?",id);}
    private long count(Map<String,Object> execution,String field) {return ((Number)execution.get(field)).longValue();}

    @Test void importJobsHaveAnAuthenticatedReadEndpoint()
    {
        HttpHeaders admin=login("admin","admin123");
        try
        {
            JsonNode response=get("/api/v1/energy/imports",admin);
            assertEquals(200,response.path("code").asInt());
            assertTrue(response.path("rows").isArray());
        }
        finally{logout(admin);}
    }

    @Test void concurrentIdenticalRequestsHaveOneTaskAndSuccessfulExecutionCannotRepeat() throws Exception
    {
        byte[] bytes=payload(List.of(row(0,10),row(1,20)));ExecutorService pool=Executors.newFixedThreadPool(2);
        try
        {
            var futures=pool.<TaskExecutionService.Submission>invokeAll(List.of(()->submit(bytes),()->submit(bytes)));
            var one=futures.get(0).get();var two=futures.get(1).get();
            assertEquals(one.taskId(),two.taskId());assertNotEquals(one.duplicate(),two.duplicate());
            assertTrue(worker.runOne());assertFalse(worker.runOne());
            assertEquals(TaskState.SUCCESS,tasks.require(one.taskId()).state());
            assertEquals(2,count(execution(one.executionId()),"raw_inserted"));
            assertEquals(2,jdbc.queryForObject("SELECT COUNT(*) FROM pv_raw_telemetry WHERE asset_id=?",Integer.class,asset));
            assertTrue(submit(bytes).duplicate());
            assertEquals(409,assertThrows(ServiceException.class,()->tasks.retry(one.taskId(),1)).getCode());
        }
        finally{pool.shutdownNow();}
    }

    @Test void conflictsNeverOverwriteAndEveryBadRowRemainsPageable() throws Exception
    {
        var original=submit(payload(List.of(row(0,10))));worker.runOne();
        List<Object> rows=new ArrayList<>();rows.add(row(0,99));rows.add(row(1,20));
        for(int i=0;i<201;i++)rows.add(Map.of("row","bad-"+i,"bad",true));
        var next=submit(payload(rows));worker.runOne();var e=execution(next.executionId());
        assertEquals(TaskState.PARTIAL,tasks.require(next.taskId()).state());
        assertEquals(203,count(e,"parsed_count"));assertEquals(1,count(e,"raw_inserted"));assertEquals(1,count(e,"conflict_count"));assertEquals(201,count(e,"failed_count"));
        assertEquals(0,new BigDecimal("10").compareTo(jdbc.queryForObject("SELECT raw_value FROM pv_raw_telemetry WHERE batch_id=?",BigDecimal.class,tasks.require(original.taskId()).batchId())));
        var errors=tasks.errors(next.taskId(),null,3,100);assertEquals(202,errors.total());assertEquals(2,errors.rows().size());
        assertEquals(400,assertThrows(ServiceException.class,()->tasks.errors(next.taskId(),null,1,101)).getCode());
    }

    @Test void restartMarksRunningInterruptedKeepsQueuedAndRetryReusesCommittedRows() throws Exception
    {
        var first=submit(payload(List.of(row(0,10),row(1,20))));
        var queued=submit(payload(List.of(row(2,30))));
        var claimed=tasks.claimNext();assertEquals(first.taskId(),claimed.taskId());
        Instant time=Instant.parse("2024-04-01T00:00:00Z");
        writer.writeBatch(first.executionId(),List.of(new ParsedSample(code,"PV_ACTIVE_POWER_W","r0",time,time,BigDecimal.TEN,"W","POINT",0,true)));
        tasks.recoverInterrupted();assertEquals(TaskState.INTERRUPTED,tasks.require(first.taskId()).state());assertEquals(TaskState.QUEUED,tasks.require(queued.taskId()).state());
        var retried=tasks.retry(first.taskId(),1);assertNotEquals(first.executionId(),retried.executionId());worker.runOne();
        var e=execution(retried.executionId());assertEquals(1,count(e,"raw_inserted"));assertEquals(1,count(e,"duplicate_count"));
        assertEquals("INTERRUPTED",execution(first.executionId()).get("state"));assertEquals(TaskState.SUCCESS,tasks.require(first.taskId()).state());
        worker.runOne();assertEquals(TaskState.SUCCESS,tasks.require(queued.taskId()).state());
    }

    @Test void differentExecutionsCompetingForOneBusinessKeyInsertOnlyOnce() throws Exception
    {
        byte[] bytes=payload(List.of(row(0,10)));var one=submit(bytes);var two=submit(payload(List.of(row(0,10),Map.of("row","bad","bad",true))));
        tasks.claimNext();tasks.claimNext();Instant time=Instant.parse("2024-04-01T00:00:00Z");
        var samples=List.of(new ParsedSample(code,"PV_ACTIVE_POWER_W","r0",time,time,BigDecimal.TEN,"W","POINT",0,true));
        ExecutorService pool=Executors.newFixedThreadPool(2);
        try
        {
            var results=pool.<TelemetryWriteService.WriteCounts>invokeAll(List.of(()->writer.writeBatch(one.executionId(),samples),()->writer.writeBatch(two.executionId(),samples)));
            var a=results.get(0).get();var b=results.get(1).get();assertEquals(1,a.inserted()+b.inserted());assertEquals(1,a.duplicates()+b.duplicates());
            tasks.finish(one.executionId());tasks.finish(two.executionId());
        }
        finally{pool.shutdownNow();}
    }

    @Test void emptyBadAndTamperedFilesFailWithoutFalseSuccess() throws Exception
    {
        assertEquals(400,assertThrows(ServiceException.class,()->submit(new byte[0])).getCode());
        assertEquals(400,assertThrows(ServiceException.class,()->submit("not-json".getBytes())).getCode());
        var empty=submit(payload(List.of()));worker.runOne();assertEquals(TaskState.FAILED,tasks.require(empty.taskId()).state());
        var tampered=submit(payload(List.of(row(0,10))));Files.writeString(archive.resolve(tasks.require(tampered.taskId()).archivePath()),"{}");
        worker.runOne();assertEquals(TaskState.FAILED,tasks.require(tampered.taskId()).state());assertEquals(0,count(execution(tampered.executionId()),"raw_inserted"));
        assertEquals(1,tasks.errors(tampered.taskId(),null,1,20).total());
    }

    @Test void queueCapacityIsExplicitAndDuplicateRequestStillReturnsExistingTask() throws Exception
    {
        byte[] original=payload(List.of(row(0,10)));var first=submit(original);
        for(int i=1;i<64;i++)submit(payload(List.of(row(i,i))));
        byte[] extra=payload(List.of(row(64,64)));
        assertEquals(503,assertThrows(ServiceException.class,()->submit(extra)).getCode());
        assertEquals(first.taskId(),submit(original).taskId());
        assertEquals(64,jdbc.queryForObject("SELECT COUNT(*) FROM pv_import_task WHERE service_area_id=?",Integer.class,area));
    }

    @Test void fatalParserErrorAfterCommittedBatchesKeepsTruePartialCounts() throws Exception
    {
        List<Object> rows=new ArrayList<>();for(int i=0;i<250;i++)rows.add(row(i,i));rows.add(Map.of("row","fatal","fatal",true));
        var task=submit(payload(rows));worker.runOne();var e=execution(task.executionId());
        assertEquals(TaskState.PARTIAL,tasks.require(task.taskId()).state());
        assertEquals(250,count(e,"raw_inserted"));assertEquals(1,count(e,"failed_count"));assertEquals(251,count(e,"parsed_count"));
        var retried=tasks.retry(task.taskId(),1);worker.runOne();
        assertEquals(0,count(execution(retried.executionId()),"raw_inserted"));assertEquals(250,count(execution(retried.executionId()),"duplicate_count"));
    }

    @Test void validSamplesBeforeAnEarlyParserFailureAreRetainedAsPartial() throws Exception
    {
        var task=submit(payload(List.of(row(0,10),Map.of("row","fatal","fatal",true))));worker.runOne();
        assertEquals(TaskState.PARTIAL,tasks.require(task.taskId()).state());
        assertEquals(1,count(execution(task.executionId()),"raw_inserted"));
        assertEquals(1,count(execution(task.executionId()),"failed_count"));
    }

    @Test void multipartEndpointUsesPermissionsAndArchivesServerChosenNames() throws Exception
    {
        byte[] bytes=payload(List.of(row(0,10)));HttpHeaders admin=login("admin","admin123");
        var body=new LinkedMultiValueMap<String,Object>();
        body.add("file",new ByteArrayResource(bytes){@Override public String getFilename(){return "../../fixture.json";}});
        body.add("format","FIXTURE_JSON");body.add("mappingVersion","fixture-v1");body.add("serviceAreaId",Long.toString(area));body.add("assetId",Long.toString(asset));
        try
        {
            HttpHeaders headers=new HttpHeaders();headers.putAll(admin);headers.setContentType(MediaType.MULTIPART_FORM_DATA);
            JsonNode result=http.postForObject("/api/v1/energy/imports",new HttpEntity<>(body,headers),JsonNode.class);
            assertEquals(200,result.path("code").asInt());long id=result.path("data").path("taskId").asLong();
            assertEquals("fixture.json",tasks.require(id).originalFilename());assertTrue(tasks.require(id).archivePath().matches("[a-f0-9-]+\\.bin"));
            assertEquals(400,get("/api/v1/energy/imports?pageSize=101",admin).path("code").asInt());
            viewer="iv_"+UUID.randomUUID().toString().substring(0,8);String password="Iv!"+UUID.randomUUID().toString().substring(0,16);
            jdbc.update("INSERT INTO sys_user(dept_id,user_name,nick_name,password,status,del_flag,create_by,create_time) VALUES(100,?,?,?,'0','0','energy-it',NOW())",viewer,viewer,new BCryptPasswordEncoder().encode(password));
            viewerId=jdbc.queryForObject("SELECT user_id FROM sys_user WHERE user_name=?",Long.class,viewer);
            jdbc.update("INSERT INTO sys_user_role(user_id,role_id) SELECT ?,role_id FROM sys_role WHERE role_key='energy_viewer'",viewerId);
            HttpHeaders read=login(viewer,password);
            try
            {
                assertEquals(200,get("/api/v1/energy/imports/"+id,read).path("code").asInt());
                assertEquals(403,http.postForObject("/api/v1/energy/imports/"+id+"/retry",new HttpEntity<>(read),JsonNode.class).path("code").asInt());
                HttpHeaders uploadRead=new HttpHeaders();uploadRead.putAll(read);uploadRead.setContentType(MediaType.MULTIPART_FORM_DATA);
                assertEquals(403,http.postForObject("/api/v1/energy/imports",new HttpEntity<>(body,uploadRead),JsonNode.class).path("code").asInt());
            }
            finally{logout(read);}
        }
        finally{logout(admin);}
    }
}
