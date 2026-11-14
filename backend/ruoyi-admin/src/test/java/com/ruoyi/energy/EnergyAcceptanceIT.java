package com.ruoyi.energy;

import static org.junit.jupiter.api.Assertions.*;
import java.net.ServerSocket;
import java.nio.charset.StandardCharsets;
import java.nio.file.*;
import java.time.*;
import java.time.format.DateTimeFormatter;
import java.util.*;
import java.util.concurrent.TimeUnit;
import com.fasterxml.jackson.databind.*;
import com.ruoyi.common.constant.CacheConstants;
import org.junit.jupiter.api.*;
import org.springframework.boot.test.web.client.TestRestTemplate;
import org.springframework.core.io.ByteArrayResource;
import org.springframework.http.*;
import org.springframework.util.*;

/** Kills only a ProcessBuilder-owned test JVM; child writes are restricted to the guarded test schema. */
class EnergyAcceptanceIT extends SourceImportSupport
{
    Process child;
    Path runtime,importsDirectory,exportsDirectory;
    TestRestTemplate remote;
    HttpHeaders headers;
    long target,metric;
    int childPort;
    boolean completed;
    final String secret=UUID.randomUUID().toString()+UUID.randomUUID();
    @BeforeEach void processFixture() throws Exception
    {
        assertEquals(0,jdbc.queryForObject("SELECT COUNT(*) FROM pv_import_task WHERE state IN ('QUEUED','RUNNING')",Integer.class),"Inspect pre-existing active test tasks before acceptance");
        assertEquals(0,jdbc.queryForObject("SELECT COUNT(*) FROM pv_export_task WHERE state IN ('QUEUED','RUNNING')",Integer.class));
        String code="accept-"+UUID.randomUUID();asset(code,"pv_generation_station");target=jdbc.queryForObject("SELECT asset_id FROM pv_asset WHERE asset_code=?",Long.class,code);
        metric=jdbc.queryForObject("SELECT metric_id FROM pv_metric WHERE metric_code='PV_ACTIVE_POWER_W'",Long.class);
        Path repo=Path.of(System.getProperty("user.dir")).toAbsolutePath().getParent();runtime=Files.createTempDirectory(repo.resolve("runtime"),"process-acceptance-");
        importsDirectory=Files.createDirectory(runtime.resolve("imports"));exportsDirectory=Files.createDirectory(runtime.resolve("exports"));
        try(ServerSocket port=new ServerSocket(0)){childPort=port.getLocalPort();}
        remote=new TestRestTemplate();
    }
    private void startChild() throws Exception
    {
        Path repo=Path.of(System.getProperty("user.dir")).toAbsolutePath().getParent(),jar=repo.resolve("ruoyi-admin/target/ruoyi-admin.jar");assertTrue(Files.isRegularFile(jar));
        String url=System.getenv("ENERGY_IT_DB_URL");assertNotNull(url);
        assertTrue(url.matches("jdbc:mysql://(localhost|127\\.0\\.0\\.1):[0-9]+/ry_energy_[a-zA-Z0-9_]*test(\\?.*)?"));
        Path java=Path.of(System.getProperty("java.home"),"bin",System.getProperty("os.name").startsWith("Windows")?"java.exe":"java");
        ProcessBuilder builder=new ProcessBuilder(java.toString(),"-Dfile.encoding=UTF-8","-jar",jar.toString(),"--server.port="+childPort,
            "--spring.datasource.druid.master.url="+url,"--spring.data.redis.database=15","--spring.data.redis.host=127.0.0.1",
            "--spring.data.redis.port="+System.getenv().getOrDefault("ENERGY_IT_REDIS_PORT","6380"),"--spring.quartz.auto-startup=false",
            "--energy.tasks.enabled=true","--energy.import.archive="+importsDirectory,"--energy.export.directory="+exportsDirectory,"--logging.level.com.ruoyi=WARN");
        builder.environment().put("SPRING_DATASOURCE_DRUID_MASTER_USERNAME",System.getenv("ENERGY_IT_DB_USERNAME"));
        builder.environment().put("SPRING_DATASOURCE_DRUID_MASTER_PASSWORD",System.getenv("ENERGY_IT_DB_PASSWORD"));
        builder.environment().put("SPRING_DATA_REDIS_PASSWORD",System.getenv().getOrDefault("ENERGY_IT_REDIS_PASSWORD",""));builder.environment().put("TOKEN_SECRET",secret);
        builder.directory(repo.toFile()).redirectErrorStream(true).redirectOutput(ProcessBuilder.Redirect.appendTo(runtime.resolve("backend.log").toFile()));child=builder.start();
        long deadline=System.nanoTime()+TimeUnit.SECONDS.toNanos(75);
        while(System.nanoTime()<deadline)
        {
            assertTrue(child.isAlive(),"Owned test backend exited; inspect "+runtime.resolve("backend.log"));
            try{var result=remote.getForEntity(base()+"/api/v1/energy/health/ready",JsonNode.class);if(result.getStatusCode().value()==200 && result.getBody().path("data").path("ready").asBoolean())return;}
            catch(org.springframework.web.client.RestClientException starting){}
            Thread.sleep(100);
        }
        fail("Owned test backend readiness timed out; inspect "+runtime.resolve("backend.log"));
    }
    private String base(){return "http://127.0.0.1:"+childPort;}
    private HttpHeaders childLogin()
    {
        JsonNode captcha=remote.getForObject(base()+"/captchaImage",JsonNode.class);Object answer=redis.getCacheObject(CacheConstants.CAPTCHA_CODE_KEY+captcha.path("uuid").asText());assertNotNull(answer);
        JsonNode result=remote.postForObject(base()+"/login",Map.of("username","admin","password","admin123","uuid",captcha.path("uuid").asText(),"code",answer.toString()),JsonNode.class);
        assertEquals(200,result.path("code").asInt());HttpHeaders authenticated=new HttpHeaders();authenticated.setBearerAuth(result.path("token").asText());return authenticated;
    }
    private JsonNode call(String path,HttpMethod method,Object body)
    {return remote.exchange(base()+path,method,new HttpEntity<>(body,headers),JsonNode.class).getBody();}
    private long upload(int count,LocalDateTime start) throws Exception
    {
        List<Object> records=new ArrayList<>();for(int i=0;i<count;i++)records.add(Map.of("time",start.plusMinutes(5L*i).format(DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm:ss")),"value",i==0?"0":"1"));
        byte[] json=new ObjectMapper().writeValueAsBytes(List.of(Map.of("id",39,"label","输出总功率","unit","W","records",records)));
        MultiValueMap<String,Object> body=new LinkedMultiValueMap<>();body.add("file",new ByteArrayResource(json){@Override public String getFilename(){return "acceptance.json";}});
        body.add("format","INVERTER_JSON");body.add("serviceAreaId",Long.toString(area));body.add("assetId",Long.toString(target));body.add("mappingVersion","inverter-5m-v1");
        HttpHeaders multipart=new HttpHeaders();multipart.putAll(headers);multipart.setContentType(MediaType.MULTIPART_FORM_DATA);
        JsonNode response=remote.exchange(base()+"/api/v1/energy/imports",HttpMethod.POST,new HttpEntity<>(body,multipart),JsonNode.class).getBody();assertEquals(200,response.path("code").asInt());return response.path("data").path("taskId").asLong();
    }
    private String state(long id){return jdbc.queryForObject("SELECT state FROM pv_import_task WHERE task_id=?",String.class,id);}
    private void awaitState(long id,String expected) throws Exception
    {
        long deadline=System.nanoTime()+TimeUnit.SECONDS.toNanos(150);
        while(System.nanoTime()<deadline)
        {
            String actual=state(id);if(actual.equals(expected))return;
            assertTrue(Set.of("QUEUED","RUNNING").contains(actual),"Unexpected task state "+actual);Thread.sleep(100);
        }
        fail("Task did not reach "+expected);
    }
    private void killOwnedChild() throws Exception
    {if(child!=null && child.isAlive()){child.destroyForcibly();assertTrue(child.waitFor(15,TimeUnit.SECONDS));}child=null;}
    @Test void realProcessInterruptionPreservesCommittedCountsThenRetryAndExportComplete() throws Exception
    {
        startChild();headers=childLogin();long first=upload(10000,LocalDateTime.of(2024,1,1,0,0)),queued=upload(1,LocalDateTime.of(2025,1,1,0,0));
        long deadline=System.nanoTime()+TimeUnit.SECONDS.toNanos(90);long committed=0;
        while(System.nanoTime()<deadline)
        {
            committed=jdbc.queryForObject("SELECT e.raw_inserted FROM pv_task_execution e JOIN pv_import_task t ON e.execution_id=t.current_execution_id WHERE t.task_id=?",Long.class,first);
            if(committed>=250 && state(first).equals("RUNNING"))break;Thread.sleep(25);
        }
        assertTrue(committed>=250 && committed<10000,"Must observe a genuinely partially committed running import before stopping its JVM");
        assertEquals("QUEUED",state(queued));killOwnedChild();startChild();
        assertEquals("INTERRUPTED",state(first));awaitState(queued,"SUCCESS");
        var execution=jdbc.queryForMap("SELECT e.* FROM pv_task_execution e JOIN pv_import_task t ON e.execution_id=t.current_execution_id WHERE t.task_id=?",first);
        long interrupted=((Number)execution.get("raw_inserted")).longValue();assertTrue(interrupted>=250 && interrupted<10000);
        assertEquals(interrupted+1,jdbc.queryForObject("SELECT COUNT(*) FROM pv_raw_telemetry WHERE asset_id=?",Long.class,target));
        // Clear the old process's owned login session, then authenticate against the restarted process.
        call("/logout",HttpMethod.POST,null);headers=childLogin();
        assertEquals(200,call("/api/v1/energy/imports/"+first+"/retry",HttpMethod.POST,null).path("code").asInt());awaitState(first,"SUCCESS");
        var attempts=jdbc.queryForList("SELECT state,raw_inserted,duplicate_count,parsed_count FROM pv_task_execution WHERE task_id=? ORDER BY execution_id",first);
        assertEquals(2,attempts.size());assertEquals("INTERRUPTED",attempts.get(0).get("state"));assertEquals("SUCCESS",attempts.get(1).get("state"));
        assertEquals(interrupted,((Number)attempts.get(1).get("duplicate_count")).longValue());assertEquals(10000-interrupted,((Number)attempts.get(1).get("raw_inserted")).longValue());
        assertEquals(10001,jdbc.queryForObject("SELECT COUNT(*) FROM pv_raw_telemetry WHERE asset_id=?",Integer.class,target));assertEquals(10001,jdbc.queryForObject("SELECT COUNT(*) FROM pv_standard_telemetry WHERE asset_id=?",Integer.class,target));
        String filters="?assetId="+target+"&metricId="+metric+"&start=2023-12-31T16:00:00Z&end=2026-01-01T00:00:00Z";
        assertEquals(10001,call("/api/v1/energy/telemetry"+filters,HttpMethod.GET,null).path("total").asInt());
        assertEquals(400,call("/api/v1/energy/telemetry/trend"+filters,HttpMethod.GET,null).path("code").asInt());
        JsonNode export=call("/api/v1/energy/exports",HttpMethod.POST,Map.of("assetId",target,"metricId",metric,"start","2023-12-31T16:00:00Z","end","2026-01-01T00:00:00Z","layer","standard"));
        assertEquals(200,export.path("code").asInt());long exportId=export.path("data").path("taskId").asLong();deadline=System.nanoTime()+TimeUnit.SECONDS.toNanos(60);
        while(System.nanoTime()<deadline)
        {
            String current=jdbc.queryForObject("SELECT state FROM pv_export_task WHERE task_id=?",String.class,exportId);if(current.equals("SUCCESS"))break;
            assertTrue(Set.of("QUEUED","RUNNING").contains(current));Thread.sleep(100);
        }
        var response=remote.exchange(base()+"/api/v1/energy/exports/"+exportId+"/download",HttpMethod.GET,new HttpEntity<>(headers),byte[].class);
        assertTrue(response.getHeaders().getContentType().toString().startsWith("text/csv"));assertEquals(10002,new String(response.getBody(),StandardCharsets.UTF_8).split("\r\n").length);
        assertEquals(0,jdbc.queryForObject("SELECT COUNT(*) FROM pv_import_task WHERE service_area_id=? AND state='RUNNING'",Integer.class,area));
        call("/logout",HttpMethod.POST,null);headers=null;
        new ObjectMapper().writeValue(runtime.getParent().resolve("acceptance-recovery.json").toFile(),Map.of(
            "real_jvm_restart",true,"interrupted_rows",interrupted,"retry_duplicate",((Number)attempts.get(1).get("duplicate_count")).longValue(),
            "retry_inserted",((Number)attempts.get(1).get("raw_inserted")).longValue(),"final_raw_count",10001,"final_standard_count",10001,"export_rows",10001));
        completed=true;
    }
    @AfterEach void removeOwnedProcessArtifacts() throws Exception
    {
        killOwnedChild();if(runtime==null || area==0)return;
        for(String path:jdbc.queryForList("SELECT archive_path FROM pv_import_task WHERE service_area_id=?",String.class,area))
            if(path.matches("[a-f0-9-]{36}\\.bin"))Files.deleteIfExists(importsDirectory.resolve(path));
        for(String key:jdbc.queryForList("SELECT e.file_key FROM pv_export_execution e JOIN pv_export_task t ON e.task_id=t.task_id JOIN pv_asset a ON t.asset_id=a.asset_id WHERE a.service_area_id=? AND e.file_key IS NOT NULL",String.class,area))
            if(key.matches("[a-f0-9-]{36}")){Files.deleteIfExists(exportsDirectory.resolve(key+".tmp"));Files.deleteIfExists(exportsDirectory.resolve(key+".csv"));}
        jdbc.update("DELETE e FROM pv_export_execution e JOIN pv_export_task t ON e.task_id=t.task_id JOIN pv_asset a ON t.asset_id=a.asset_id WHERE a.service_area_id=?",area);
        jdbc.update("DELETE t FROM pv_export_task t JOIN pv_asset a ON t.asset_id=a.asset_id WHERE a.service_area_id=?",area);
        if(completed){Files.deleteIfExists(runtime.resolve("backend.log"));Files.deleteIfExists(importsDirectory);Files.deleteIfExists(exportsDirectory);Files.deleteIfExists(runtime);}
    }
}
