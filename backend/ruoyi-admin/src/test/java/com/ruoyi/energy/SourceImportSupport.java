package com.ruoyi.energy;

import static org.junit.jupiter.api.Assertions.*;
import java.nio.file.*;
import java.util.*;
import com.ruoyi.energy.importing.dto.ImportContext;
import com.ruoyi.energy.importing.service.ImportTaskService;
import com.ruoyi.energy.task.*;
import org.junit.jupiter.api.*;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.test.context.*;

/** Real files are read from the operator's local source directory; never committed as test data. */
abstract class SourceImportSupport extends EnergyIntegrationSupport
{
    @Autowired ImportTaskService imports;
    @Autowired TaskExecutionService tasks;
    @Autowired PersistentTaskWorker worker;
    JdbcTemplate jdbc;
    long area;
    Path sourceRoot;
    List<Long> extraBatches=new ArrayList<>();
    private static final Path archive;
    static {try{archive=Files.createTempDirectory("energy-source-it-");}catch(Exception e){throw new ExceptionInInitializerError(e);}}
    @DynamicPropertySource static void sourceArchive(DynamicPropertyRegistry properties) {properties.add("energy.import.archive",()->archive.toString());}
    @BeforeEach void sourceFixture() throws Exception
    {
        String configured=System.getenv("ENERGY_IT_SOURCE_DIR");assertNotNull(configured,"ENERGY_IT_SOURCE_DIR is required for real source acceptance");
        sourceRoot=Path.of(configured).toRealPath();jdbc=new JdbcTemplate(dataSource);String code="source-it-"+UUID.randomUUID();
        jdbc.update("INSERT INTO pv_service_area(area_code,area_name) VALUES(?,?)",code,code);
        area=jdbc.queryForObject("SELECT service_area_id FROM pv_service_area WHERE area_code=?",Long.class,code);
    }
    void asset(String code,String type)
    {
        assertEquals(0,jdbc.queryForObject("SELECT COUNT(*) FROM pv_asset WHERE asset_code=?",Integer.class,code),"Existing test asset must be inspected, never overwritten");
        jdbc.update("INSERT INTO pv_asset(service_area_id,asset_code,asset_name,asset_type) VALUES(?,?,?,?)",area,code,code,type);
    }
    TaskExecutionService.Submission submit(String filename,String format,String mapping) throws Exception
    {
        Path source=sourceRoot.resolve(filename).toRealPath();assertTrue(source.startsWith(sourceRoot));
        return imports.submit(new MockMultipartFile("file",filename,"application/octet-stream",Files.readAllBytes(source)),format,new ImportContext(area,null,mapping,null),1);
    }
    Map<String,Object> execution(long id) {return jdbc.queryForMap("SELECT * FROM pv_task_execution WHERE execution_id=?",id);}
    long count(Map<String,Object> e,String field) {return ((Number)e.get(field)).longValue();}
    @AfterEach void removeOwnedSourceFixture() throws Exception
    {
        if(area==0)return;
        var batches=jdbc.queryForList("SELECT batch_id FROM pv_import_task WHERE service_area_id=?",Long.class,area);
        var paths=jdbc.queryForList("SELECT archive_path FROM pv_import_task WHERE service_area_id=?",String.class,area);
        jdbc.update("DELETE r FROM pv_asset_relation r JOIN pv_asset a ON r.parent_asset_id=a.asset_id WHERE a.service_area_id=?",area);
        jdbc.update("DELETE k FROM pv_raw_key k JOIN pv_raw_telemetry r ON k.raw_id=r.raw_id JOIN pv_asset a ON r.asset_id=a.asset_id WHERE a.service_area_id=?",area);
        jdbc.update("DELETE s FROM pv_standard_telemetry s JOIN pv_asset a ON s.asset_id=a.asset_id WHERE a.service_area_id=?",area);
        jdbc.update("DELETE r FROM pv_raw_telemetry r JOIN pv_asset a ON r.asset_id=a.asset_id WHERE a.service_area_id=?",area);
        jdbc.update("DELETE e FROM pv_import_error e JOIN pv_task_execution x ON e.execution_id=x.execution_id JOIN pv_import_task t ON x.task_id=t.task_id WHERE t.service_area_id=?",area);
        jdbc.update("DELETE e FROM pv_task_execution e JOIN pv_import_task t ON e.task_id=t.task_id WHERE t.service_area_id=?",area);
        jdbc.update("DELETE FROM pv_import_task WHERE service_area_id=?",area);
        batches.addAll(extraBatches);
        for(Long batch:batches)jdbc.update("DELETE FROM pv_source_batch WHERE batch_id=?",batch);
        for(String path:paths)Files.deleteIfExists(archive.resolve(path));
        jdbc.update("DELETE FROM pv_asset WHERE service_area_id=?",area);jdbc.update("DELETE FROM pv_service_area WHERE service_area_id=?",area);
    }
}
