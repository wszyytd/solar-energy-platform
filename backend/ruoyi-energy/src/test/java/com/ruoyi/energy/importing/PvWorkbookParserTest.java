package com.ruoyi.energy.importing;

import static org.junit.jupiter.api.Assertions.*;
import java.io.*;
import java.math.BigDecimal;
import java.time.*;
import java.util.*;
import com.ruoyi.energy.importing.dto.*;
import com.ruoyi.energy.importing.parser.*;
import org.apache.poi.ss.usermodel.*;
import org.apache.poi.xssf.usermodel.XSSFWorkbook;
import org.junit.jupiter.api.Test;

class PvWorkbookParserTest
{
    static class Sink implements TelemetryParser.SampleConsumer
    {
        List<ParsedSample> samples=new ArrayList<>();List<String> errors=new ArrayList<>();
        public void sample(ParsedSample sample){samples.add(sample);}
        public void error(String row,String code,String message){errors.add(row+":"+code);}
    }
    private Sheet sheet(XSSFWorkbook book,String name,boolean numericHours)
    {
        Sheet sheet=book.createSheet(name);Row head=sheet.createRow(0);head.createCell(0).setCellValue(" date ");
        for(int h=0;h<24;h++){Cell cell=head.createCell(h+1);if(numericHours)cell.setCellValue(h/24d);else cell.setCellValue(String.format(Locale.ROOT,"%02d:00",h));}
        head.createCell(25).setCellValue("total");Row row=sheet.createRow(1);row.createCell(0).setCellValue(DateUtil.getExcelDate(LocalDate.of(2024,3,16)));
        for(int h=0;h<24;h++)row.createCell(h+1).setCellValue(h+0.25);row.createCell(25).setCellValue(99999);
        sheet.createRow(2).createCell(0).setCellValue("合计");return sheet;
    }
    private Sink parse(XSSFWorkbook book,String unit) throws Exception
    {
        ByteArrayOutputStream bytes=new ByteArrayOutputStream();book.write(bytes);Sink sink=new Sink();
        new PvWorkbookParser().parse(new ByteArrayInputStream(bytes.toByteArray()),new ImportContext(1,null,"pv-hourly-v1",unit),sink);return sink;
    }
    @Test void expandsAllSheetsAnd24HoursWithoutImportingTotalsOrInventingPointSemantics() throws Exception
    {
        try(XSSFWorkbook book=new XSSFWorkbook())
        {
            sheet(book,"STATION_A",false);sheet(book,"AGGREGATE",true);Sink sink=parse(book,"kW");
            assertEquals(48,sink.samples.size());assertTrue(sink.errors.isEmpty());
            ParsedSample first=sink.samples.get(0);assertEquals("STATION_A",first.assetCode());
            assertEquals(Instant.parse("2024-03-15T16:00:00Z"),first.start());assertEquals(first.start().plusSeconds(3600),first.end());
            assertEquals(0,new BigDecimal("0.25").compareTo(first.value()));assertEquals("kW",first.unit());
            assertEquals("UNVERIFIED",first.timeSemantics());assertFalse(first.verified());assertEquals(60,first.granularityMinutes());
            assertTrue(first.sourceRowKey().contains("B2"));
        }
    }
    @Test void missingAndMalformedCellsAreLocatedAndUnknownUnitsStayRaw() throws Exception
    {
        try(XSSFWorkbook book=new XSSFWorkbook())
        {
            Sheet sheet=sheet(book,"A",false);sheet.getRow(1).getCell(1).setBlank();sheet.getRow(1).getCell(2).setCellValue("broken");
            Sink sink=parse(book,null);assertEquals(22,sink.samples.size());assertEquals(2,sink.errors.size());
            assertTrue(sink.errors.stream().anyMatch(e->e.contains("B2:MISSING_VALUE")));assertTrue(sink.errors.stream().anyMatch(e->e.contains("C2:BAD_VALUE")));
            assertTrue(sink.samples.stream().allMatch(s->s.unit().equals("UNSPECIFIED") && !s.verified()));
        }
    }
    @Test void wrongHeadersAndMappingVersionsFailBeforeProducingSamples() throws Exception
    {
        try(XSSFWorkbook book=new XSSFWorkbook())
        {
            sheet(book,"A",false).getRow(0).getCell(5).setCellValue("wrong");assertThrows(IllegalArgumentException.class,()->parse(book,null));
        }
        assertFalse(new PvWorkbookParser().supports("unknown"));
    }
    @Test void excel1904DateSystemUsesTheWorkbookEpoch() throws Exception
    {
        try(XSSFWorkbook book=new XSSFWorkbook())
        {
            book.getCTWorkbook().getWorkbookPr().setDate1904(true);Sheet sheet=sheet(book,"A",false);
            sheet.getRow(1).getCell(0).setCellValue(DateUtil.getExcelDate(LocalDate.of(2024,3,16),true));
            assertEquals(Instant.parse("2024-03-15T16:00:00Z"),parse(book,"W").samples.get(0).start());
        }
    }
}
