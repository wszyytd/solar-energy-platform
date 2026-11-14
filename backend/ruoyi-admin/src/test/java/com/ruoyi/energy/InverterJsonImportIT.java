package com.ruoyi.energy;

import static org.junit.jupiter.api.Assertions.*;
import java.math.*;
import java.nio.file.*;
import java.sql.*;
import java.util.*;
import com.fasterxml.jackson.databind.*;
import com.fasterxml.jackson.databind.node.*;
import com.ruoyi.common.exception.ServiceException;
import com.ruoyi.energy.importing.dto.ImportContext;
import com.ruoyi.energy.migration.LegacySourceReader;
import com.ruoyi.energy.task.*;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpHeaders;
import org.springframework.mock.web.MockMultipartFile;

class InverterJsonImportIT extends SourceImportSupport
{
    private static final String FILE="6T2349014034_2024-03-16.json",CODE="6T2349014034";
    private long target()
    {
        return jdbc.queryForObject("SELECT asset_id FROM pv_asset WHERE service_area_id=? AND asset_code=?",Long.class,area,CODE);
    }
    private TaskExecutionService.Submission upload(byte[] bytes,String name)
    {
        return imports.submit(new MockMultipartFile("file",name,"application/json",bytes),"INVERTER_JSON",new ImportContext(area,target(),"inverter-5m-v1",null),1);
    }
    private long legacyFixture() throws Exception
    {
        String origin="LEGACY_IT_"+UUID.randomUUID().toString().substring(0,8);long batch=TaskExecutionService.insert(jdbc,"INSERT INTO pv_source_batch(source_system,source_filename,source_type,mapping_version,imported_at,status,source_timezone,legacy_source_hash) VALUES(?,?,'LEGACY_SQLITE/json_point_series','legacy-shanghai-v1',?,'MIGRATED','Asia/Shanghai',?)",origin,FILE,TaskExecutionService.utcNow(),LegacySourceReader.fingerprint(sourceRoot.resolve("database/pv_microgrid_demo.sqlite")));
        extraBatches.add(batch);long metric=jdbc.queryForObject("SELECT metric_id FROM pv_metric WHERE metric_code='PV_ACTIVE_POWER_W'",Long.class);
        try(Connection source=LegacySourceReader.openReadOnly(sourceRoot.resolve("database/pv_microgrid_demo.sqlite"));Statement sql=source.createStatement();ResultSet r=sql.executeQuery("SELECT t.telemetry_value_id,t.interval_start,t.interval_end,t.value_num,t.source_row_key FROM telemetry_value t JOIN data_batch b ON t.batch_id=b.batch_id WHERE b.source_type='json_point_series' ORDER BY t.telemetry_value_id"))
        {
            while(r.next())jdbc.update("INSERT INTO pv_raw_telemetry(asset_id,metric_id,batch_id,source_system,legacy_id,source_row_key,original_start,original_end,raw_value,original_unit,time_semantics,source_quality,source_granularity_minutes) VALUES(?,?,?,?,?,?,?,?,?,'W','UNVERIFIED','RAW',5)",target(),metric,batch,origin,r.getLong(1),r.getString(5),LegacySourceReader.utc(r.getString(2)),LegacySourceReader.utc(r.getString(3)),r.getBigDecimal(4).setScale(8,RoundingMode.HALF_UP));
        }
        assertEquals(288,jdbc.queryForObject("SELECT COUNT(*) FROM pv_raw_telemetry WHERE batch_id=?",Integer.class,batch));return batch;
    }
    @Test void allRealSeriesBecomePointsWhileLegacyPowerIsReusedAndWrongUnitsCannotOverwrite() throws Exception
    {
        asset(CODE,"pv_generation_station");long legacy=legacyFixture();String original=jdbc.queryForList("SELECT * FROM pv_raw_telemetry WHERE batch_id=? ORDER BY raw_id",legacy).toString();
        byte[] bytes=Files.readAllBytes(sourceRoot.resolve(FILE));String hash=LegacySourceReader.fingerprint(sourceRoot.resolve(FILE));
        var job=upload(bytes,FILE);assertTrue(worker.runOne());var e=execution(job.executionId());
        assertEquals(TaskState.SUCCESS,tasks.require(job.taskId()).state());assertEquals(2304,count(e,"parsed_count"));assertEquals(2016,count(e,"raw_inserted"));assertEquals(288,count(e,"duplicate_count"));assertEquals(2304,count(e,"standard_inserted"));assertEquals(0,count(e,"conflict_count"));assertEquals(0,count(e,"failed_count"));
        assertEquals(original,jdbc.queryForList("SELECT * FROM pv_raw_telemetry WHERE batch_id=? ORDER BY raw_id",legacy).toString());assertEquals(hash,LegacySourceReader.fingerprint(sourceRoot.resolve(FILE)));
        var grouped=jdbc.queryForList("SELECT m.metric_code,COUNT(*) AS n FROM pv_standard_telemetry s JOIN pv_metric m ON s.metric_id=m.metric_id WHERE s.asset_id=? GROUP BY m.metric_code",target());assertEquals(8,grouped.size());assertTrue(grouped.stream().allMatch(row->((Number)row.get("n")).intValue()==288));
        assertEquals(2304,jdbc.queryForObject("SELECT COUNT(*) FROM pv_standard_telemetry WHERE asset_id=? AND time_semantics='POINT' AND interval_start=interval_end AND normalization_execution_id=?",Integer.class,target(),job.executionId()));
        JsonNode source=new ObjectMapper().readTree(bytes);
        for(JsonNode series:source)
        {
            int id=series.path("id").asInt();String metric=id==39?"PV_ACTIVE_POWER_W":id==59?"GRID_FREQUENCY_HZ":id<=63?"AC_VOLTAGE_L"+(id-60)+"_V":"AC_CURRENT_L"+(id-63)+"_A";
            long metricId=jdbc.queryForObject("SELECT metric_id FROM pv_metric WHERE metric_code=?",Long.class,metric);
            for(JsonNode row:series.path("records"))
            {
                BigDecimal value=jdbc.queryForObject("SELECT value_num FROM pv_standard_telemetry WHERE asset_id=? AND metric_id=? AND interval_start=?",BigDecimal.class,target(),metricId,LegacySourceReader.utc(row.path("time").asText()));
                assertEquals(0,new BigDecimal(row.path("value").asText()).setScale(8,RoundingMode.HALF_UP).compareTo(value));
            }
        }
        assertTrue(upload(bytes,FILE).duplicate());assertFalse(worker.runOne());
        ArrayNode kw=(ArrayNode)source.deepCopy();ObjectNode power=(ObjectNode)kw.get(0);power.put("unit","kW");
        for(JsonNode record:power.path("records"))((ObjectNode)record).put("value",new BigDecimal(record.path("value").asText()).divide(new BigDecimal("1000")).toPlainString());
        var equivalent=upload(new ObjectMapper().writeValueAsBytes(kw),"equivalent-kw.json");worker.runOne();var same=execution(equivalent.executionId());
        assertEquals(TaskState.SUCCESS,tasks.require(equivalent.taskId()).state());assertEquals(0,count(same,"raw_inserted"));assertEquals(2304,count(same,"duplicate_count"));assertEquals(0,count(same,"standard_inserted"));
        ArrayNode wrong=(ArrayNode)source.deepCopy();((ObjectNode)wrong.get(0)).put("unit","Hz");
        var invalid=upload(new ObjectMapper().writeValueAsBytes(wrong),"wrong-unit.json");worker.runOne();var bad=execution(invalid.executionId());
        assertEquals(TaskState.PARTIAL,tasks.require(invalid.taskId()).state());assertEquals(288,count(bad,"failed_count"));assertEquals(288,count(bad,"raw_inserted"));assertEquals(2016,count(bad,"duplicate_count"));assertEquals(0,count(bad,"standard_inserted"));assertEquals(288,tasks.errors(invalid.taskId(),null,1,100).total());
        assertEquals(2304,jdbc.queryForObject("SELECT COUNT(*) FROM pv_standard_telemetry WHERE asset_id=?",Integer.class,target()));
        HttpHeaders admin=login("admin","admin123");
        try
        {
            long metric=jdbc.queryForObject("SELECT metric_id FROM pv_metric WHERE metric_code='PV_ACTIVE_POWER_W'",Long.class);
            JsonNode values=get("/api/v1/energy/telemetry?assetId="+target()+"&metricId="+metric+"&start=2024-03-15T16:00:00Z&end=2024-03-16T16:00:00Z",admin);
            assertEquals(200,values.path("code").asInt());assertEquals(288,values.path("total").asInt());JsonNode first=values.path("rows").get(0);assertEquals(first.path("start"),first.path("end"));assertEquals("POINT",first.path("timeSemantics").asText());assertEquals("VALID",first.path("quality").asText());
        }
        finally{logout(admin);}
    }
    @Test void unknownSignalIsRetainedInRawAndMissingTargetIsRejectedBeforeQueueing() throws Exception
    {
        asset(CODE,"pv_generation_station");byte[] bytes=new ObjectMapper().writeValueAsBytes(List.of(Map.of("id",999,"label","未知信号","unit","V","records",List.of(Map.of("time","2024-03-16 00:01:02","value","2")))));
        assertEquals(400,assertThrows(ServiceException.class,()->imports.submit(new MockMultipartFile("file","x.json","application/json",bytes),"INVERTER_JSON",new ImportContext(area,null,"inverter-5m-v1",null),1)).getCode());
        var task=upload(bytes,"unknown.json");worker.runOne();var e=execution(task.executionId());assertEquals(TaskState.PARTIAL,tasks.require(task.taskId()).state());assertEquals(1,count(e,"raw_inserted"));assertEquals(1,count(e,"failed_count"));assertEquals(0,count(e,"standard_inserted"));
        assertEquals("UNMAPPED_LABEL",((Map<?,?>)tasks.errors(task.taskId(),null,1,20).rows().get(0)).get("errorCode"));
    }
}
