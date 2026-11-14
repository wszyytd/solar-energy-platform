package com.ruoyi.energy.importing;

import static org.junit.jupiter.api.Assertions.*;
import java.nio.file.*;
import java.util.*;
import com.ruoyi.common.exception.ServiceException;
import com.ruoyi.energy.importing.parser.ParserRegistry;
import com.ruoyi.energy.importing.service.ImportFileStore;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.mock.web.MockMultipartFile;

class ImportWorkflowTest
{
    @TempDir Path directory;
    @Test void validatesSizeContentAndExtensionBeforeRetainingAnArchive() throws Exception
    {
        ImportFileStore files=new ImportFileStore(directory.toString());
        for(var file:List.of(new MockMultipartFile("file","x.json","application/json",new byte[0]),new MockMultipartFile("file","x.json","application/json","invalid".getBytes()),new MockMultipartFile("file","x.xlsx","application/json","{}".getBytes()),new MockMultipartFile("file","x.json","application/json",new byte[(int)ImportFileStore.MAX_BYTES+1])))
            assertThrows(ServiceException.class,()->files.save(file,"json"));
        try(var paths=Files.list(directory)){assertEquals(0,paths.count());}
        var saved=files.save(new MockMultipartFile("file","../../original.json","application/json","{\"ok\":true}".getBytes()),"json");
        assertEquals("original.json",saved.originalName());assertTrue(saved.relativePath().matches("[a-f0-9-]+\\.bin"));
        try(var input=files.open(saved.relativePath(),saved.hash())){assertEquals("{\"ok\":true}",new String(input.readAllBytes()));}
        assertThrows(IllegalArgumentException.class,()->files.open("../escape",saved.hash()));files.discard(saved);
    }
    @Test void noBusinessFormatIsClaimedBeforeARealParserIsRegistered()
    {
        ParserRegistry registry=new ParserRegistry(List.of());assertTrue(registry.formats().isEmpty());
        assertEquals(400,assertThrows(ServiceException.class,()->registry.require("PV_WORKBOOK","v1")).getCode());
    }
}
