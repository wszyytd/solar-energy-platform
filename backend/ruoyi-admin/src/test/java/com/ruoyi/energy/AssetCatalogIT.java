package com.ruoyi.energy;

import static org.junit.jupiter.api.Assertions.*;
import java.util.*;
import java.util.concurrent.*;
import com.fasterxml.jackson.databind.JsonNode;
import org.junit.jupiter.api.*;
import org.springframework.http.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;

@TestInstance(TestInstance.Lifecycle.PER_CLASS)
class AssetCatalogIT extends EnergyIntegrationSupport
{
    private JdbcTemplate jdbc;
    private final String prefix="catalog-"+UUID.randomUUID();
    private final String viewer="ev_"+UUID.randomUUID().toString().substring(0,8);
    private final String viewerPassword="Ev!"+UUID.randomUUID().toString().substring(0,16);
    private long areaId;
    private long viewerId;

    @BeforeAll void prepareOwnedFixtures()
    {
        jdbc=new JdbcTemplate(dataSource);
        jdbc.update("INSERT INTO pv_service_area(area_code,area_name) VALUES(?,?)",prefix,"Catalog integration test");
        areaId=jdbc.queryForObject("SELECT service_area_id FROM pv_service_area WHERE area_code=?",Long.class,prefix);
        jdbc.update("INSERT INTO sys_user(dept_id,user_name,nick_name,password,status,del_flag,create_by,create_time) VALUES(100,?,?,?,'0','0','energy-it',NOW())",viewer,viewer,new BCryptPasswordEncoder().encode(viewerPassword));
        viewerId=jdbc.queryForObject("SELECT user_id FROM sys_user WHERE user_name=?",Long.class,viewer);
        jdbc.update("INSERT INTO sys_user_role(user_id,role_id) SELECT ?,role_id FROM sys_role WHERE role_key='energy_viewer'",viewerId);
    }

    @AfterAll void removeOnlyOwnedFixtures()
    {
        if(jdbc==null)return;
        jdbc.update("DELETE FROM sys_user_role WHERE user_id=?",viewerId);
        jdbc.update("DELETE FROM sys_user WHERE user_id=? AND user_name=?",viewerId,viewer);
        jdbc.update("DELETE FROM pv_asset WHERE asset_code LIKE ?",prefix+"%");
        jdbc.update("DELETE FROM pv_service_area WHERE service_area_id=? AND area_code=?",areaId,prefix);
        jdbc.update("DELETE FROM sys_logininfor WHERE user_name=?",viewer);
    }

    private Map<String,Object> body(String code,long targetArea)
    {
        return Map.of("serviceAreaId",targetArea,"assetCode",code,"assetName","Station","assetType","pv_generation_station");
    }

    private JsonNode write(HttpMethod method,String path,Map<String,Object> body,HttpHeaders headers)
    {
        return http.exchange("/api/v1/energy"+path,method,new HttpEntity<>(body,headers),JsonNode.class).getBody();
    }

    @Test
    void projectCatalogEndpointsExistAndRequireAuthentication()
    {
        HttpHeaders admin=login("admin","admin123");
        try
        {
            for(String path:new String[]{"/service-areas","/assets","/metrics"})
            {
                assertEquals(401,http.getForObject("/api/v1/energy"+path,com.fasterxml.jackson.databind.JsonNode.class).path("code").asInt());
                assertEquals(200,get("/api/v1/energy"+path,admin).path("code").asInt(),path);
            }
        }
        finally {logout(admin);}
    }

    @Test void administratorCanCreateUpdateAndFilterAnAsset()
    {
        HttpHeaders admin=login("admin","admin123");
        try
        {
            String code=prefix+"-flow";
            JsonNode created=write(HttpMethod.POST,"/assets",body(code,areaId),admin);
            assertEquals(200,created.path("code").asInt());
            long id=created.path("data").path("assetId").asLong();assertTrue(id>0);
            Map<String,Object> update=new HashMap<>(body(code,areaId));update.put("assetName","Updated station");update.put("status","INACTIVE");
            assertEquals(200,write(HttpMethod.PUT,"/assets/"+id,update,admin).path("code").asInt());
            JsonNode rows=get("/api/v1/energy/assets?assetCode="+code,admin);
            assertEquals(1,rows.path("total").asInt());
            assertEquals("Updated station",rows.path("rows").get(0).path("assetName").asText());
            assertEquals("INACTIVE",rows.path("rows").get(0).path("status").asText());
            assertEquals(400,get("/api/v1/energy/assets?pageSize=101",admin).path("code").asInt());
        }
        finally {logout(admin);}
    }

    @Test void concurrentDuplicateCreationProducesOneFactAndOneConflict() throws Exception
    {
        HttpHeaders admin=login("admin","admin123");
        ExecutorService executor=Executors.newFixedThreadPool(2);
        String code=prefix+"-race";
        try
        {
            Callable<Integer> request=()->write(HttpMethod.POST,"/assets",body(code,areaId),admin).path("code").asInt();
            List<Future<Integer>> results=executor.invokeAll(List.of(request,request));
            assertEquals(Set.of(200,409),Set.of(results.get(0).get(),results.get(1).get()));
            assertEquals(1,jdbc.queryForObject("SELECT COUNT(*) FROM pv_asset WHERE asset_code=?",Integer.class,code));
        }
        finally {executor.shutdownNow();logout(admin);}
    }

    @Test void invalidRelationsMissingAssetsAndInvalidBodiesAreRejected()
    {
        HttpHeaders admin=login("admin","admin123");
        try
        {
            assertEquals(404,write(HttpMethod.POST,"/assets",body(prefix+"-no-area",Long.MAX_VALUE),admin).path("code").asInt());
            assertEquals(404,write(HttpMethod.PUT,"/assets/"+Long.MAX_VALUE,body(prefix+"-no-asset",areaId),admin).path("code").asInt());
            assertEquals(400,write(HttpMethod.POST,"/assets",body(" ",areaId),admin).path("code").asInt());
        }
        finally {logout(admin);}
    }

    @Test void viewerCanReadButCannotWriteOrManageSystemUsers()
    {
        HttpHeaders viewerHeaders=login(viewer,viewerPassword);
        try
        {
            for(String path:new String[]{"/service-areas","/assets","/metrics"})
                assertEquals(200,get("/api/v1/energy"+path,viewerHeaders).path("code").asInt());
            assertEquals(403,write(HttpMethod.POST,"/assets",body(prefix+"-viewer",areaId),viewerHeaders).path("code").asInt());
            assertEquals(403,write(HttpMethod.PUT,"/assets/1",body(prefix+"-viewer",areaId),viewerHeaders).path("code").asInt());
            assertEquals(403,get("/system/user/list",viewerHeaders).path("code").asInt());
            assertEquals(0,jdbc.queryForObject("SELECT COUNT(*) FROM pv_asset WHERE asset_code=?",Integer.class,prefix+"-viewer"));
        }
        finally {logout(viewerHeaders);}
    }
}
