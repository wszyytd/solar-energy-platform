package com.ruoyi.energy;

import static org.junit.jupiter.api.Assertions.*;
import java.math.BigDecimal;
import java.time.*;
import java.util.*;
import com.fasterxml.jackson.databind.JsonNode;
import com.ruoyi.energy.task.TaskExecutionService;
import org.junit.jupiter.api.*;
import org.springframework.http.*;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;

class TelemetryQueryIT extends SourceImportSupport
{
    long powerAsset,energyAsset,powerMetric,energyMetric,batch;
    Instant origin=Instant.parse("2024-03-15T16:00:00Z");
    @BeforeEach void queryFixture()
    {
        String code="query-"+UUID.randomUUID();asset(code,"pv_generation_station");asset(code+"-meter","energy_meter");
        powerAsset=jdbc.queryForObject("SELECT asset_id FROM pv_asset WHERE asset_code=?",Long.class,code);energyAsset=jdbc.queryForObject("SELECT asset_id FROM pv_asset WHERE asset_code=?",Long.class,code+"-meter");
        powerMetric=jdbc.queryForObject("SELECT metric_id FROM pv_metric WHERE metric_code='PV_ACTIVE_POWER_W'",Long.class);energyMetric=jdbc.queryForObject("SELECT metric_id FROM pv_metric WHERE metric_code='ENERGY_CONSUMPTION_KWH'",Long.class);
        batch=TaskExecutionService.insert(jdbc,"INSERT INTO pv_source_batch(source_system,source_filename,source_type,mapping_version,imported_at,status) VALUES('QUERY_IT','query-fixture.json','TEST','test',?,'SUCCESS')",TaskExecutionService.utcNow());extraBatches.add(batch);
        value(powerAsset,powerMetric,origin,origin,"10","W","POINT");value(powerAsset,powerMetric,origin.plusSeconds(378),origin.plusSeconds(378),"20","W","POINT");value(powerAsset,powerMetric,origin.plusSeconds(3600),origin.plusSeconds(3600),"999","W","POINT");
        Instant late=origin.plusSeconds(23*3600);value(energyAsset,energyMetric,late,late.plusSeconds(3600),"2","kWh","INTERVAL");value(energyAsset,energyMetric,late.plusSeconds(3600),late.plusSeconds(7200),"3","kWh","INTERVAL");
    }
    private void value(long asset,long metric,Instant start,Instant end,String value,String unit,String semantics)
    {
        long raw=TaskExecutionService.insert(jdbc,"INSERT INTO pv_raw_telemetry(asset_id,metric_id,batch_id,source_system,source_row_key,original_start,original_end,raw_value,original_unit,time_semantics) VALUES(?,?,?,'QUERY_IT',?,?,?,?,?,?)",asset,metric,batch,"query-"+UUID.randomUUID(),LocalDateTime.ofInstant(start,ZoneOffset.UTC),LocalDateTime.ofInstant(end,ZoneOffset.UTC),new BigDecimal(value),unit,semantics);
        jdbc.update("INSERT INTO pv_standard_telemetry(raw_id,asset_id,metric_id,interval_start,interval_end,time_semantics,value_num,unit_name,quality,normalization_version) VALUES(?,?,?,?,?,?,?,?,'VALID','query-test')",raw,asset,metric,LocalDateTime.ofInstant(start,ZoneOffset.UTC),LocalDateTime.ofInstant(end,ZoneOffset.UTC),semantics,new BigDecimal(value),unit);
    }
    private String path(String route,long asset,long metric,Instant start,Instant end,String aggregation)
    {
        return "/api/v1/energy"+route+"?assetId="+asset+"&metricId="+metric+"&start="+start+"&end="+end+(aggregation==null?"":"&aggregation="+aggregation);
    }
    @Test void trendAndStatisticsRespectHalfOpenPointsAndLatestReportsHistoricalBusinessTime()
    {
        HttpHeaders admin=login("admin","admin123");
        try
        {
            JsonNode trend=get(path("/telemetry/trend",powerAsset,powerMetric,origin,origin.plusSeconds(3600),"none"),admin);assertEquals(200,trend.path("code").asInt());
            assertEquals(2,trend.path("data").path("points").size());assertEquals(2,trend.path("data").path("statistics").path("sampleCount").asInt());
            JsonNode stats=get(path("/statistics",powerAsset,powerMetric,origin,origin.plusSeconds(3600),null),admin).path("data");assertEquals(2,stats.path("sampleCount").asInt());assertTrue(stats.path("sum").isNull() || stats.path("sum").isMissingNode());assertTrue(stats.path("coverage").isNull() || stats.path("coverage").isMissingNode());assertEquals(378,stats.path("maxGapSeconds").asInt());
            JsonNode latest=get("/api/v1/energy/telemetry/latest?assetId="+powerAsset+"&metricId="+powerMetric,admin);assertEquals(200,latest.path("code").asInt());assertEquals("HISTORICAL",latest.path("data").path("freshness").asText());assertTrue(latest.path("data").path("historical").asBoolean());assertEquals(origin.plusSeconds(3600).toString(),latest.path("data").path("value").path("start").asText());
        }
        finally{logout(admin);}
    }
    @Test void energyGroupingUsesShanghaiMidnightAndEmptyWindowsAreExplicit()
    {
        HttpHeaders admin=login("admin","admin123");Instant start=origin.plusSeconds(23*3600),end=start.plusSeconds(7200);
        try
        {
            JsonNode trend=get(path("/telemetry/trend",energyAsset,energyMetric,start,end,"day"),admin);assertEquals(200,trend.path("code").asInt());assertEquals(2,trend.path("data").path("points").size());assertEquals("Asia/Shanghai",trend.path("data").path("timezone").asText());
            JsonNode stats=get(path("/statistics",energyAsset,energyMetric,start,end,null),admin).path("data");assertEquals(5,stats.path("sum").asDouble());assertEquals(1,stats.path("coverage").asDouble());assertEquals(7200,stats.path("coveredSeconds").asDouble());
            JsonNode empty=get(path("/telemetry/trend",energyAsset,energyMetric,Instant.parse("2030-01-01T00:00:00Z"),Instant.parse("2030-01-02T00:00:00Z"),"none"),admin);assertEquals(200,empty.path("code").asInt());assertEquals(0,empty.path("data").path("points").size());assertEquals(0,empty.path("data").path("statistics").path("sampleCount").asInt());
        }
        finally{logout(admin);}
    }
    @Test void invalidAggregationPartialEnergyAndUnknownResourcesHaveExplicitErrors()
    {
        HttpHeaders admin=login("admin","admin123");
        try
        {
            assertEquals(400,get(path("/telemetry/trend",powerAsset,powerMetric,origin,origin.plusSeconds(3600),"hour"),admin).path("code").asInt());
            assertEquals(400,get(path("/telemetry/trend",powerAsset,powerMetric,origin,origin.plusSeconds(3600),"unknown"),admin).path("code").asInt());
            assertEquals(400,get(path("/statistics",energyAsset,energyMetric,origin.plusSeconds(23*3600+1800),origin.plusSeconds(25*3600),null),admin).path("code").asInt());
            assertEquals(400,get(path("/statistics",energyAsset,energyMetric,origin,origin,null),admin).path("code").asInt());
            assertEquals(404,get(path("/statistics",999999999,energyMetric,origin,origin.plusSeconds(3600),null),admin).path("code").asInt());
            assertEquals(400,get(path("/statistics",energyAsset,energyMetric,origin,origin.plusSeconds(3600),null)+"&layer=raw",admin).path("code").asInt());
        }
        finally{logout(admin);}
    }
    @Test void viewerCanReadAnalyticsWithExistingTelemetryPermission()
    {
        String user="qv_"+UUID.randomUUID().toString().substring(0,8),password="Qv!"+UUID.randomUUID().toString().substring(0,16);
        jdbc.update("INSERT INTO sys_user(dept_id,user_name,nick_name,password,status,del_flag,create_by,create_time) VALUES(100,?,?,?,'0','0','energy-it',NOW())",user,user,new BCryptPasswordEncoder().encode(password));
        long id=jdbc.queryForObject("SELECT user_id FROM sys_user WHERE user_name=?",Long.class,user);jdbc.update("INSERT INTO sys_user_role(user_id,role_id) SELECT ?,role_id FROM sys_role WHERE role_key='energy_viewer'",id);HttpHeaders viewer=login(user,password);
        try
        {
            assertEquals(200,get(path("/telemetry/trend",powerAsset,powerMetric,origin,origin.plusSeconds(3600),"none"),viewer).path("code").asInt());assertEquals(200,get(path("/statistics",powerAsset,powerMetric,origin,origin.plusSeconds(3600),null),viewer).path("code").asInt());
        }
        finally{logout(viewer);jdbc.update("DELETE FROM sys_user_role WHERE user_id=?",id);jdbc.update("DELETE FROM sys_user WHERE user_id=? AND user_name=?",id,user);jdbc.update("DELETE FROM sys_logininfor WHERE user_name=?",user);}
    }
}
