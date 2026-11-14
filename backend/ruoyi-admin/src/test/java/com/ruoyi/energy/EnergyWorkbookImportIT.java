package com.ruoyi.energy;

import static org.junit.jupiter.api.Assertions.*;
import java.math.*;
import java.nio.charset.StandardCharsets;
import java.nio.file.*;
import java.security.*;
import java.sql.*;
import java.util.*;
import com.fasterxml.jackson.databind.JsonNode;
import com.ruoyi.energy.importing.mapping.PvWorkbookMapping;
import com.ruoyi.energy.migration.LegacySourceReader;
import com.ruoyi.energy.task.TaskState;
import org.apache.poi.ss.usermodel.*;
import org.junit.jupiter.api.Test;
import org.springframework.http.*;
import org.springframework.jdbc.core.RowCallbackHandler;

class EnergyWorkbookImportIT extends SourceImportSupport
{
    @Test void tenRealMonthsKeepKwhMissingCellsAndDistinctAggregateMembership() throws Exception
    {
        List<String> files=new ArrayList<>();Map<String,Long> expectedCounts=new TreeMap<>();MessageDigest expected=MessageDigest.getInstance("SHA-256"),actual=MessageDigest.getInstance("SHA-256");
        try(Connection source=LegacySourceReader.openReadOnly(sourceRoot.resolve("database/pv_microgrid_demo.sqlite"));Statement sql=source.createStatement())
        {
            try(ResultSet r=sql.executeQuery("SELECT DISTINCT a.asset_code,a.asset_type FROM asset a JOIN telemetry_value t ON a.asset_id=t.asset_id JOIN data_batch b ON t.batch_id=b.batch_id WHERE b.source_type='xlsx_energy_hourly' ORDER BY a.asset_code")){while(r.next())asset(r.getString(1),r.getString(2));}
            try(ResultSet r=sql.executeQuery("SELECT source_file FROM data_batch WHERE source_type='xlsx_energy_hourly' ORDER BY source_file")){while(r.next())files.add(r.getString(1));}
            try(ResultSet r=sql.executeQuery("SELECT b.source_file,a.asset_code,COUNT(*) FROM telemetry_value t JOIN asset a ON a.asset_id=t.asset_id JOIN data_batch b ON t.batch_id=b.batch_id WHERE b.source_type='xlsx_energy_hourly' GROUP BY b.source_file,a.asset_code")){while(r.next())expectedCounts.put(r.getString(1)+"/"+r.getString(2),r.getLong(3));}
            try(ResultSet r=sql.executeQuery("SELECT a.asset_code,t.interval_start,t.interval_end,t.value_num FROM telemetry_value t JOIN asset a ON a.asset_id=t.asset_id JOIN data_batch b ON t.batch_id=b.batch_id WHERE b.source_type='xlsx_energy_hourly' ORDER BY a.asset_code,t.interval_start")){while(r.next())digest(expected,r.getString(1),LegacySourceReader.utc(r.getString(2)).toString(),LegacySourceReader.utc(r.getString(3)).toString(),r.getBigDecimal(4));}
        }
        assertEquals(10,files.size());long[] valid={1344,2976,2871,2976,2976,2880,2976,2877,2976,2976};long[] missing={0,0,9,0,0,0,0,3,0,0};
        for(int i=0;i<files.size();i++)
        {
            String file=files.get(i),hash=LegacySourceReader.fingerprint(sourceRoot.resolve(file));var job=submit(file,"ENERGY_WORKBOOK","energy-hourly-v1");
            assertTrue(worker.runOne());var task=tasks.require(job.taskId());var e=execution(job.executionId());
            assertEquals(missing[i]==0?TaskState.SUCCESS:TaskState.PARTIAL,task.state(),file);
            assertEquals(valid[i]+missing[i],count(e,"parsed_count"));assertEquals(valid[i],count(e,"raw_inserted"));assertEquals(missing[i],count(e,"failed_count"));
            assertEquals(0,count(e,"duplicate_count"));assertEquals(0,count(e,"conflict_count"));assertEquals(valid[i],count(e,"standard_inserted"));
            assertEquals(missing[i],tasks.errors(job.taskId(),null,1,100).total());assertTrue(submit(file,"ENERGY_WORKBOOK","energy-hourly-v1").duplicate());
            assertEquals(hash,LegacySourceReader.fingerprint(sourceRoot.resolve(file)));
            verifyDeclaredTotals(file,task.batchId(),i);
        }
        Map<String,Long> actualCounts=new TreeMap<>();
        jdbc.query("SELECT b.source_filename,a.asset_code,COUNT(*) FROM pv_raw_telemetry t JOIN pv_asset a ON a.asset_id=t.asset_id JOIN pv_source_batch b ON t.batch_id=b.batch_id WHERE a.service_area_id=? GROUP BY b.source_filename,a.asset_code",(RowCallbackHandler)r->actualCounts.put(r.getString(1)+"/"+r.getString(2),r.getLong(3)),area);
        assertEquals(expectedCounts,actualCounts);
        jdbc.query("SELECT a.asset_code,t.original_start,t.original_end,t.raw_value FROM pv_raw_telemetry t JOIN pv_asset a ON a.asset_id=t.asset_id WHERE a.service_area_id=? ORDER BY a.asset_code,t.original_start",(RowCallbackHandler)r->digest(actual,r.getString(1),r.getObject(2,java.time.LocalDateTime.class).toString(),r.getObject(3,java.time.LocalDateTime.class).toString(),r.getBigDecimal(4)),area);
        assertArrayEquals(expected.digest(),actual.digest());
        long parent=jdbc.queryForObject("SELECT asset_id FROM pv_asset WHERE service_area_id=? AND asset_code='ENERGY_TOTAL'",Long.class,area);
        assertEquals(3,jdbc.queryForObject("SELECT COUNT(*) FROM pv_asset_relation WHERE parent_asset_id=?",Integer.class,parent));
        HttpHeaders admin=login("admin","admin123");
        try
        {
            JsonNode members=get("/api/v1/energy/assets/"+parent+"/members",admin);assertEquals(200,members.path("code").asInt());assertEquals(3,members.path("data").size());
            assertEquals(404,get("/api/v1/energy/assets/999999999/members",admin).path("code").asInt());
            var same=Map.of("serviceAreaId",area,"assetCode","ENERGY_TOTAL","assetName","Reviewed total","assetType","aggregate_meter","status","ACTIVE");
            assertEquals(200,http.exchange("/api/v1/energy/assets/"+parent,HttpMethod.PUT,new HttpEntity<>(same,admin),JsonNode.class).getBody().path("code").asInt());
            var wrong=Map.of("serviceAreaId",area,"assetCode","ENERGY_TOTAL","assetName","Reviewed total","assetType","energy_meter","status","ACTIVE");
            assertEquals(409,http.exchange("/api/v1/energy/assets/"+parent,HttpMethod.PUT,new HttpEntity<>(wrong,admin),JsonNode.class).getBody().path("code").asInt());
        }
        finally{logout(admin);}
    }
    private void verifyDeclaredTotals(String filename,long batch,int monthIndex) throws Exception
    {
        String[] differences=monthIndex==2?new String[]{"7.31","4.78","30.77","42.86"}:monthIndex==7?new String[]{"0","0","20.98","20.98"}:new String[]{"0","0","0","0"};
        try(var input=Files.newInputStream(sourceRoot.resolve(filename));Workbook book=WorkbookFactory.create(input))
        {
            Sheet sheet=book.getSheetAt(0);Row summary=sheet.getRow(sheet.getLastRowNum());assertEquals("合计",PvWorkbookMapping.text(summary.getCell(0)));
            for(int c=2;c<6;c++)
            {
                String code=c==5?"ENERGY_TOTAL":PvWorkbookMapping.text(sheet.getRow(0).getCell(c)).replace("(kWh)","");
                BigDecimal stored=jdbc.queryForObject("SELECT SUM(t.raw_value) FROM pv_raw_telemetry t JOIN pv_asset a ON a.asset_id=t.asset_id WHERE t.batch_id=? AND a.asset_code=?",BigDecimal.class,batch,code);
                BigDecimal declared=PvWorkbookMapping.number(summary.getCell(c));assertEquals(0,new BigDecimal(differences[c-2]).compareTo(declared.subtract(stored)),filename+"/"+code);
            }
        }
    }
    private static void digest(MessageDigest digest,String asset,String start,String end,BigDecimal value)
    {digest.update((asset+"\t"+start+"\t"+end+"\t"+value.setScale(8,RoundingMode.HALF_UP).toPlainString()+"\n").getBytes(StandardCharsets.UTF_8));}
}
