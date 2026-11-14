package com.ruoyi.energy;

import static org.junit.jupiter.api.Assertions.*;
import java.net.*;
import java.time.Duration;
import java.util.*;
import com.ruoyi.energy.health.EnergyReadinessService;
import com.ruoyi.energy.importing.dto.ImportContext;
import com.ruoyi.energy.importing.service.ImportFileStore.StoredFile;
import com.ruoyi.energy.task.TaskExecutionService;
import com.fasterxml.jackson.databind.JsonNode;
import io.lettuce.core.*;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.data.redis.connection.*;
import org.springframework.data.redis.connection.lettuce.*;
import org.springframework.http.*;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

class EnergyReadinessIT extends SourceImportSupport
{
    @Autowired EnergyReadinessService readiness;
    @Autowired PlatformTransactionManager transactions;
    @Autowired RedisConnectionFactory redisFactory;
    @Test void anonymousProbesAreMinimalAndDisabledWorkerPreventsReadyStatus()
    {
        JsonNode live=http.getForObject("/api/v1/energy/health/live",JsonNode.class);
        assertEquals(200,live.path("code").asInt());assertEquals("UP",live.path("data").path("status").asText());
        ResponseEntity<JsonNode> result=http.getForEntity("/api/v1/energy/health/ready",JsonNode.class);
        assertEquals(503,result.getStatusCode().value());JsonNode data=result.getBody().path("data");
        assertFalse(data.path("ready").asBoolean());assertEquals("UP",data.path("components").path("mysql").asText());
        assertEquals("UP",data.path("components").path("schema").asText());assertEquals("UP",data.path("components").path("redis").asText());
        assertEquals("DISABLED",data.path("components").path("executor").asText());assertEquals("NOT_DELIVERED",data.path("prediction").asText());
        assertFalse(data.toString().contains("127.0.0.1"));assertFalse(data.toString().contains("jdbc:"));assertFalse(data.toString().contains("password"));
        assertEquals(401,http.getForObject("/api/v1/energy/tasks/diagnostics",JsonNode.class).path("code").asInt());
    }
    @Test void missingMigrationIsReportedAndTransactionRestoresTestSchemaHistory()
    {
        new TransactionTemplate(transactions).executeWithoutResult(status->{
            jdbc.update("DELETE FROM pv_schema_version WHERE version='V006'");
            var result=readiness.check();assertEquals("MISSING",components(result).get("schema"));
            assertEquals("UNAVAILABLE",result.get("dataQueries"));assertEquals(false,result.get("ready"));status.setRollbackOnly();
        });
        assertEquals(1,jdbc.queryForObject("SELECT COUNT(*) FROM pv_schema_version WHERE version='V006'",Integer.class));
    }
    @Test void unreachableRedisIsReportedWithoutStoppingSharedWslRedis() throws Exception
    {
        // A test-owned listening socket that cannot speak Redis; never changes the real Redis service.
        try(ServerSocket blackhole=new ServerSocket(0,1,InetAddress.getLoopbackAddress()))
        {
            var options=ClientOptions.builder().socketOptions(io.lettuce.core.SocketOptions.builder().connectTimeout(Duration.ofMillis(300)).build()).build();
            var config=LettuceClientConfiguration.builder().commandTimeout(Duration.ofMillis(300)).shutdownTimeout(Duration.ofMillis(100)).clientOptions(options).build();
            LettuceConnectionFactory unavailable=new LettuceConnectionFactory(new RedisStandaloneConfiguration("127.0.0.1",blackhole.getLocalPort()),config);unavailable.afterPropertiesSet();unavailable.start();
            try
            {
                var result=new EnergyReadinessService(dataSource,unavailable,worker).check();assertEquals("DOWN",components(result).get("redis"));
                assertEquals("UP",components(result).get("mysql"));assertEquals(false,result.get("ready"));assertEquals("UNAVAILABLE",result.get("dataQueries"));
            }
            finally{unavailable.destroy();}
        }
        assertEquals("UP",components(readiness.check()).get("redis"));
    }
    @Test void failedTaskIsDiagnosableAndDoesNotMarkWorkingDataDependenciesDown()
    {
        var job=tasks.submit(new StoredFile(UUID.randomUUID()+".bin","broken.json",TaskExecutionService.sha256(UUID.randomUUID().toString()),10),"TEST",new ImportContext(area,null,"test",null),1);
        jdbc.update("UPDATE pv_import_task SET state='FAILED' WHERE task_id=?",job.taskId());
        jdbc.update("UPDATE pv_task_execution SET state='FAILED',error_summary='D:/private/secret.txt',finished_at=? WHERE execution_id=?",TaskExecutionService.utcNow(),job.executionId());
        HttpHeaders admin=login("admin","admin123");
        try
        {
            JsonNode diagnostics=get("/api/v1/energy/tasks/diagnostics",admin);assertEquals(200,diagnostics.path("code").asInt());
            assertTrue(diagnostics.path("data").path("imports").path("counts").path("FAILED").asInt()>=1);assertFalse(diagnostics.toString().contains("secret.txt"));
            assertEquals(64,diagnostics.path("data").path("imports").path("capacity").asInt());assertEquals(32,diagnostics.path("data").path("exports").path("capacity").asInt());
            var result=readiness.check();assertEquals("AVAILABLE",result.get("dataQueries"));assertEquals("NOT_DELIVERED",result.get("prediction"));
        }
        finally{logout(admin);}
    }
    @SuppressWarnings("unchecked") private Map<String,Object> components(Map<String,Object> result)
    {return (Map<String,Object>)result.getOrDefault("components",Map.of());}
}
