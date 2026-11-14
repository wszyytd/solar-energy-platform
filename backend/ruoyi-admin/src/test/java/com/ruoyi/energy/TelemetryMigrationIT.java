package com.ruoyi.energy;

import static org.junit.jupiter.api.Assertions.*;
import java.util.*;
import java.nio.file.*;
import java.sql.*;
import java.net.*;
import java.nio.charset.StandardCharsets;
import java.math.BigDecimal;
import com.ruoyi.energy.migration.*;
import com.fasterxml.jackson.databind.JsonNode;
import org.junit.jupiter.api.*;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.http.*;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.jdbc.core.JdbcTemplate;

class TelemetryMigrationIT extends EnergyIntegrationSupport
{
    @TempDir Path directory;
    @LocalServerPort int port;
    private Path source;
    private String code,hash,origin,viewer;
    private long viewerId;
    private JdbcTemplate jdbc;
    private LegacyTelemetryMigrator migrator;

    @BeforeEach void legacyFixture() throws Exception
    {
        jdbc=new JdbcTemplate(dataSource);source=directory.resolve("legacy.sqlite");code="legacy-it-"+UUID.randomUUID();
        try(Connection c=DriverManager.getConnection("jdbc:sqlite:"+source);Statement s=c.createStatement())
        {
            s.execute("CREATE TABLE service_area(service_area_id INTEGER,area_code TEXT,area_name TEXT,location_name TEXT)");
            s.execute("CREATE TABLE asset(asset_id INTEGER,service_area_id INTEGER,asset_code TEXT,asset_name TEXT,asset_type TEXT,status_name TEXT)");
            s.execute("CREATE TABLE metric_definition(metric_id INTEGER,metric_code TEXT,metric_name TEXT,unit_name TEXT)");
            s.execute("CREATE TABLE data_batch(batch_id INTEGER,source_file TEXT,source_type TEXT,imported_at TEXT)");
            s.execute("CREATE TABLE telemetry_value(telemetry_value_id INTEGER,asset_id INTEGER,metric_id INTEGER,batch_id INTEGER,interval_start TEXT,interval_end TEXT,value_num REAL,source_row_key TEXT,quality_flag TEXT,granularity_minutes INTEGER)");
            try(PreparedStatement p=c.prepareStatement("INSERT INTO service_area VALUES(71007,?,'Legacy area','Nanjing')")){p.setString(1,code);p.executeUpdate();}
            try(PreparedStatement p=c.prepareStatement("INSERT INTO asset VALUES(91009,71007,?,'Legacy station','pv_generation_station','ACTIVE')")){p.setString(1,code);p.executeUpdate();}
            s.execute("INSERT INTO metric_definition VALUES(42,'PV_ACTIVE_POWER_W','PV power','W')");
            s.execute("INSERT INTO data_batch VALUES(84,'fixture.xlsx','xlsx_station_hourly','2026-04-19 18:02:26')");
            s.execute("INSERT INTO telemetry_value VALUES(1,91009,42,84,'2024-03-16 00:00:00','2024-03-16 01:00:00',12.34,'r1','RAW',60)");
            s.execute("INSERT INTO telemetry_value VALUES(2,91009,42,84,'2024-03-16 01:00:00','2024-03-16 02:00:00',56.78,'r2','RAW',60)");
        }
        hash=LegacySourceReader.fingerprint(source);origin=LegacySourceReader.origin(hash);
        migrator=new LegacyTelemetryMigrator(dataSource,directory.resolve("archive"));
    }

    @AfterEach void removeOwnedMigrationFixture()
    {
        jdbc.update("DELETE FROM pv_legacy_id_map WHERE source_hash=?",hash);
        jdbc.update("DELETE FROM pv_raw_telemetry WHERE source_system=?",origin);
        jdbc.update("DELETE FROM pv_source_batch WHERE source_system=?",origin);
        jdbc.update("DELETE FROM pv_asset WHERE asset_code=?",code);
        jdbc.update("DELETE FROM pv_service_area WHERE area_code=?",code);
        if(viewer!=null)
        {
            jdbc.update("DELETE FROM sys_user_role WHERE user_id=?",viewerId);
            jdbc.update("DELETE FROM sys_user WHERE user_id=? AND user_name=?",viewerId,viewer);
            jdbc.update("DELETE FROM sys_logininfor WHERE user_name=?",viewer);
        }
    }

    @Test void dryRunReadsWithoutCreatingTargetRowsOrArchives() throws Exception
    {
        LegacyMigrationReport report=migrator.migrate(source,true);
        assertEquals(2,report.sourceRows());assertEquals(2,report.plannedNewRows());assertEquals(0,report.insertedRows());
        assertEquals(0,jdbc.queryForObject("SELECT COUNT(*) FROM pv_raw_telemetry WHERE source_system=?",Integer.class,origin));
        assertFalse(Files.exists(directory.resolve("archive")));
        assertEquals(hash,LegacySourceReader.fingerprint(source));
    }

    @Test void migrationMapsOldIdsAndIsIdempotentWithoutChangingTheSource() throws Exception
    {
        LegacyMigrationReport first=migrator.migrate(source,false);
        assertEquals("SUCCESS",first.status());assertEquals(2,first.insertedRows());
        long asset=first.idMapping().get("assets").get(91009L);assertTrue(asset>0);assertNotEquals(91009,asset);
        assertEquals(code,jdbc.queryForObject("SELECT asset_code FROM pv_asset WHERE asset_id=?",String.class,asset));
        assertEquals(4,jdbc.queryForObject("SELECT COUNT(*) FROM pv_legacy_id_map WHERE source_hash=?",Integer.class,hash));
        LegacyMigrationReport repeated=migrator.migrate(source,false);
        assertEquals(0,repeated.insertedRows());assertEquals(2,repeated.duplicateRows());
        assertEquals(2,jdbc.queryForObject("SELECT COUNT(*) FROM pv_raw_telemetry WHERE source_system=?",Integer.class,origin));
        assertEquals(hash,LegacySourceReader.fingerprint(source));
        assertEquals(hash,LegacySourceReader.fingerprint(directory.resolve("archive").resolve(first.archivePath())));
    }

    @Test void aConflictingExistingRawValueIsReportedAndNeverOverwritten() throws Exception
    {
        migrator.migrate(source,false);
        jdbc.update("UPDATE pv_raw_telemetry SET raw_value=999 WHERE source_system=? AND legacy_id=1",origin);
        LegacyMigrationReport report=migrator.migrate(source,false);
        assertEquals("CONFLICT",report.status());assertEquals(1,report.conflictRows());assertEquals(0,report.insertedRows());
        assertEquals(0,new BigDecimal("999").compareTo(jdbc.queryForObject("SELECT raw_value FROM pv_raw_telemetry WHERE source_system=? AND legacy_id=1",BigDecimal.class,origin)));
    }

    private JsonNode query(HttpHeaders headers,String layer,String start,String end,int pageSize)
    {
        long asset=jdbc.queryForObject("SELECT asset_id FROM pv_asset WHERE asset_code=?",Long.class,code);
        long metric=jdbc.queryForObject("SELECT metric_id FROM pv_metric WHERE metric_code='PV_ACTIVE_POWER_W'",Long.class);
        String path="http://127.0.0.1:"+port+"/api/v1/energy/telemetry?assetId="+asset+"&metricId="+metric+"&layer="+URLEncoder.encode(layer,StandardCharsets.UTF_8)+"&start="+URLEncoder.encode(start,StandardCharsets.UTF_8)+"&end="+URLEncoder.encode(end,StandardCharsets.UTF_8)+"&pageSize="+pageSize;
        return http.exchange(URI.create(path),HttpMethod.GET,new HttpEntity<>(headers),JsonNode.class).getBody();
    }

    @Test void rawQueriesRespectUtcHalfOpenRangesAndPagination() throws Exception
    {
        migrator.migrate(source,false);HttpHeaders admin=login("admin","admin123");
        try
        {
            JsonNode raw=query(admin,"raw","2024-03-15T16:00:00Z","2024-03-15T17:00:00Z",20);
            assertEquals(200,raw.path("code").asInt());assertEquals(1,raw.path("total").asInt());
            JsonNode row=raw.path("rows").get(0);
            assertEquals("2024-03-15T16:00:00Z",row.path("start").asText());
            assertEquals(0,new BigDecimal("12.34").compareTo(row.path("value").decimalValue()));
            assertEquals("RAW",row.path("quality").asText());assertEquals("UNVERIFIED",row.path("timeSemantics").asText());
            assertEquals("W",row.path("unit").asText());assertEquals("r1",row.path("sourceRowKey").asText());
            assertEquals(1,query(admin,"raw","2024-03-16T00:00:00+08:00","2024-03-16T01:00:00+08:00",20).path("total").asInt());
            JsonNode paged=query(admin,"raw","2024-03-15T16:00:00Z","2024-03-15T18:00:00Z",1);
            assertEquals(2,paged.path("total").asInt());assertEquals(1,paged.path("rows").size());
            assertEquals(0,query(admin,"standard","2024-03-15T16:00:00Z","2024-03-15T18:00:00Z",20).path("total").asInt());
            assertEquals(0,query(admin,"raw","2030-03-15T16:00:00Z","2030-03-15T18:00:00Z",20).path("total").asInt());
            assertEquals(400,query(admin,"raw","2024-03-15T16:00:00Z","2024-03-15T18:00:00Z",101).path("code").asInt());
            assertEquals(400,query(admin,"raw","2024-03-15T16:00:00Z","2024-03-15T16:00:00Z",20).path("code").asInt());
            assertEquals(400,query(admin,"raw;DROP TABLE","2024-03-15T16:00:00Z","2024-03-15T18:00:00Z",20).path("code").asInt());
            assertEquals(400,query(admin,"raw","2024-03-15T16:00:00","2024-03-15T18:00:00Z",20).path("code").asInt());
        }
        finally{logout(admin);}
    }

    @Test void viewerHasReadAccessToMigratedRawHistory() throws Exception
    {
        migrator.migrate(source,false);viewer="tv_"+UUID.randomUUID().toString().substring(0,8);String password="Tv!"+UUID.randomUUID().toString().substring(0,16);
        jdbc.update("INSERT INTO sys_user(dept_id,user_name,nick_name,password,status,del_flag,create_by,create_time) VALUES(100,?,?,?,'0','0','energy-it',NOW())",viewer,viewer,new BCryptPasswordEncoder().encode(password));
        viewerId=jdbc.queryForObject("SELECT user_id FROM sys_user WHERE user_name=?",Long.class,viewer);
        jdbc.update("INSERT INTO sys_user_role(user_id,role_id) SELECT ?,role_id FROM sys_role WHERE role_key='energy_viewer'",viewerId);
        HttpHeaders headers=login(viewer,password);
        try{JsonNode response=query(headers,"raw","2024-03-15T16:00:00Z","2024-03-15T18:00:00Z",20);assertEquals(200,response.path("code").asInt());assertEquals(2,response.path("total").asInt());}
        finally{logout(headers);}
    }

    @Test void telemetryHasAnAuthenticatedBoundedQueryEndpoint()
    {
        JdbcTemplate jdbc=new JdbcTemplate(dataSource);
        String code="telemetry-"+UUID.randomUUID();
        jdbc.update("INSERT INTO pv_service_area(area_code,area_name) VALUES(?,?)",code,"Telemetry test");
        long area=jdbc.queryForObject("SELECT service_area_id FROM pv_service_area WHERE area_code=?",Long.class,code);
        jdbc.update("INSERT INTO pv_asset(service_area_id,asset_code,asset_name,asset_type) VALUES(?,?,?,'pv_generation_station')",area,code,"Telemetry test");
        long asset=jdbc.queryForObject("SELECT asset_id FROM pv_asset WHERE asset_code=?",Long.class,code);
        long metric=jdbc.queryForObject("SELECT metric_id FROM pv_metric WHERE metric_code='PV_ACTIVE_POWER_W'",Long.class);
        HttpHeaders admin=login("admin","admin123");
        try
        {
            JsonNode response=get("/api/v1/energy/telemetry?assetId="+asset+"&metricId="+metric+"&start=2024-03-15T16:00:00Z&end=2024-03-15T17:00:00Z",admin);
            assertEquals(200,response.path("code").asInt());
            assertEquals(0,response.path("total").asLong());
        }
        finally
        {
            logout(admin);
            jdbc.update("DELETE FROM pv_asset WHERE asset_id=? AND asset_code=?",asset,code);
            jdbc.update("DELETE FROM pv_service_area WHERE service_area_id=? AND area_code=?",area,code);
        }
    }
}
