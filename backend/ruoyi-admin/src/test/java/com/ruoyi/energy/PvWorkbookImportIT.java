package com.ruoyi.energy;

import static org.junit.jupiter.api.Assertions.*;
import java.math.*;
import java.nio.charset.StandardCharsets;
import java.nio.file.*;
import java.security.*;
import java.sql.*;
import java.util.*;
import com.ruoyi.energy.migration.LegacySourceReader;
import com.ruoyi.energy.task.TaskState;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.RowCallbackHandler;

class PvWorkbookImportIT extends SourceImportSupport
{
    @Test void bothRealWorkbooksMatchSourceValuesAndReportTheir1200OverlappingRows() throws Exception
    {
        Map<String,Long> expectedDays=new TreeMap<>();List<String> files=new ArrayList<>();MessageDigest expected=MessageDigest.getInstance("SHA-256"),actual=MessageDigest.getInstance("SHA-256");
        try(Connection source=LegacySourceReader.openReadOnly(sourceRoot.resolve("database/pv_microgrid_demo.sqlite"));Statement sql=source.createStatement())
        {
            try(ResultSet r=sql.executeQuery("SELECT DISTINCT a.asset_code,a.asset_type FROM asset a JOIN telemetry_value t ON a.asset_id=t.asset_id JOIN data_batch b ON t.batch_id=b.batch_id WHERE b.source_type='xlsx_station_hourly' ORDER BY a.asset_code")){while(r.next())asset(r.getString(1),r.getString(2));}
            try(ResultSet r=sql.executeQuery("SELECT source_file FROM data_batch WHERE source_type='xlsx_station_hourly' ORDER BY source_file")){while(r.next())files.add(r.getString(1));}
            try(ResultSet r=sql.executeQuery("SELECT a.asset_code,substr(t.interval_start,1,10),COUNT(*) FROM telemetry_value t JOIN asset a ON a.asset_id=t.asset_id JOIN data_batch b ON t.batch_id=b.batch_id WHERE b.source_type='xlsx_station_hourly' GROUP BY a.asset_code,substr(t.interval_start,1,10)")){while(r.next())expectedDays.put(r.getString(1)+"/"+r.getString(2),r.getLong(3));}
            try(ResultSet r=sql.executeQuery("SELECT a.asset_code,t.interval_start,t.value_num FROM telemetry_value t JOIN asset a ON a.asset_id=t.asset_id JOIN data_batch b ON t.batch_id=b.batch_id WHERE b.source_type='xlsx_station_hourly' ORDER BY a.asset_code,t.interval_start"))
            {while(r.next())digest(expected,r.getString(1),LegacySourceReader.utc(r.getString(2)).toString(),r.getBigDecimal(3));}
        }
        assertEquals(2,files.size());long[][] counts={{64056,64056,0},{10800,9600,1200}};
        for(int index=0;index<files.size();index++)
        {
            String filename=files.get(index);String before=LegacySourceReader.fingerprint(sourceRoot.resolve(filename));
            var task=submit(filename,"PV_WORKBOOK","pv-hourly-v1");assertTrue(worker.runOne());var e=execution(task.executionId());
            assertEquals(TaskState.SUCCESS,tasks.require(task.taskId()).state(),filename);
            assertEquals(counts[index][0],count(e,"parsed_count"));assertEquals(counts[index][1],count(e,"raw_inserted"));assertEquals(counts[index][2],count(e,"duplicate_count"));
            assertEquals(0,count(e,"conflict_count"));assertEquals(0,count(e,"failed_count"));assertEquals(0,count(e,"standard_inserted"));
            var repeated=submit(filename,"PV_WORKBOOK","pv-hourly-v1");assertTrue(repeated.duplicate());assertEquals(task.taskId(),repeated.taskId());
            assertEquals(before,LegacySourceReader.fingerprint(sourceRoot.resolve(filename)));
        }
        Map<String,Long> actualDays=new TreeMap<>();
        jdbc.query("SELECT a.asset_code,DATE(DATE_ADD(t.original_start,INTERVAL 8 HOUR)) AS day,COUNT(*) AS n FROM pv_raw_telemetry t JOIN pv_asset a ON a.asset_id=t.asset_id WHERE a.service_area_id=? GROUP BY a.asset_code,DATE(DATE_ADD(t.original_start,INTERVAL 8 HOUR))",(RowCallbackHandler)r->actualDays.put(r.getString(1)+"/"+r.getString(2),r.getLong(3)),area);
        assertEquals(expectedDays,actualDays);
        jdbc.query("SELECT a.asset_code,t.original_start,t.raw_value FROM pv_raw_telemetry t JOIN pv_asset a ON a.asset_id=t.asset_id WHERE a.service_area_id=? ORDER BY a.asset_code,t.original_start",(RowCallbackHandler)r->digest(actual,r.getString(1),r.getObject(2,java.time.LocalDateTime.class).toString(),r.getBigDecimal(3)),area);
        assertArrayEquals(expected.digest(),actual.digest(),"Every stored PV value/time must match the preserved source projection");
        assertEquals(73656,jdbc.queryForObject("SELECT COUNT(*) FROM pv_raw_telemetry t JOIN pv_asset a ON t.asset_id=a.asset_id WHERE a.service_area_id=?",Long.class,area));
        assertEquals(0,jdbc.queryForObject("SELECT COUNT(*) FROM pv_raw_telemetry t JOIN pv_asset a ON t.asset_id=a.asset_id WHERE a.service_area_id=? AND (t.time_semantics<>'UNVERIFIED' OR t.original_unit<>'UNSPECIFIED')",Long.class,area));
    }
    private static void digest(MessageDigest digest,String asset,String time,BigDecimal value)
    {digest.update((asset+"\t"+time+"\t"+value.setScale(8,RoundingMode.HALF_UP).toPlainString()+"\n").getBytes(StandardCharsets.UTF_8));}
}
