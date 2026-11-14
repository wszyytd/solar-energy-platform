package com.ruoyi.energy.importing;

import static org.junit.jupiter.api.Assertions.*;
import java.io.*;
import java.time.*;
import java.util.*;
import com.ruoyi.energy.importing.dto.*;
import com.ruoyi.energy.importing.parser.*;
import org.apache.poi.ss.usermodel.*;
import org.apache.poi.xssf.usermodel.XSSFWorkbook;
import org.junit.jupiter.api.Test;

class EnergyWorkbookParserTest
{
    static class Sink implements TelemetryParser.SampleConsumer
    {
        List<ParsedSample> samples=new ArrayList<>();List<String> errors=new ArrayList<>();Map<String,List<String>> relations=new HashMap<>();
        public void sample(ParsedSample sample){samples.add(sample);}
        public void error(String row,String code,String message){errors.add(row+":"+code);}
        public void relation(String parent,List<String> members){relations.put(parent,members);}
    }
    private Sheet sheet(XSSFWorkbook book)
    {
        Sheet sheet=book.createSheet("data_sheet");Row head=sheet.createRow(0);String[] headers={"日期","小时","M1(kWh)","M2(kWh)","M3(kWh)","合计"};
        for(int c=0;c<headers.length;c++)head.createCell(c).setCellValue(headers[c]);
        Row row=sheet.createRow(1);row.createCell(0).setCellValue("2025.12.31");row.createCell(1).setCellValue("23:00-24:00");
        row.createCell(2).setCellValue(1.1);row.createCell(3).setCellValue(2.2);row.createCell(4).setCellValue(3.3);row.createCell(5).setCellValue(6.6);
        sheet.createRow(2).createCell(0).setCellValue("合计");return sheet;
    }
    private Sink parse(XSSFWorkbook book) throws Exception
    {
        ByteArrayOutputStream bytes=new ByteArrayOutputStream();book.write(bytes);Sink sink=new Sink();
        new EnergyWorkbookParser().parse(new ByteArrayInputStream(bytes.toByteArray()),new ImportContext(1,null,"energy-hourly-v1",null),sink);return sink;
    }
    @Test void keepsHourlyKwhAndAnExplicitTotalMembershipAcrossMidnightAndYearBoundary() throws Exception
    {
        try(XSSFWorkbook book=new XSSFWorkbook())
        {
            sheet(book);Sink sink=parse(book);assertEquals(4,sink.samples.size());assertTrue(sink.errors.isEmpty());
            assertEquals(List.of("M1","M2","M3"),sink.relations.get("ENERGY_TOTAL"));
            ParsedSample first=sink.samples.get(0);assertEquals("M1",first.assetCode());assertEquals("ENERGY_CONSUMPTION_KWH",first.metricCode());
            assertEquals("kWh",first.unit());assertEquals("INTERVAL",first.timeSemantics());assertTrue(first.verified());assertEquals(60,first.granularityMinutes());
            assertEquals(Instant.parse("2025-12-31T15:00:00Z"),first.start());assertEquals(Instant.parse("2025-12-31T16:00:00Z"),first.end());
            assertTrue(first.sourceRowKey().contains("C2"));assertEquals("ENERGY_TOTAL",sink.samples.get(3).assetCode());
        }
    }
    @Test void missingAndNegativeConsumptionAreLocatedWithoutZeroFill() throws Exception
    {
        try(XSSFWorkbook book=new XSSFWorkbook())
        {
            Sheet sheet=sheet(book);sheet.getRow(1).getCell(2).setBlank();sheet.getRow(1).getCell(3).setCellValue(-1);
            Sink sink=parse(book);assertEquals(2,sink.samples.size());assertEquals(2,sink.errors.size());
            assertTrue(sink.errors.stream().anyMatch(e->e.contains("C2:MISSING_VALUE")));assertTrue(sink.errors.stream().anyMatch(e->e.contains("D2:NEGATIVE_ENERGY")));
        }
    }
    @Test void rejectsWrongUnitsAndNonHourlyIntervals() throws Exception
    {
        try(XSSFWorkbook book=new XSSFWorkbook())
        {
            sheet(book).getRow(0).getCell(2).setCellValue("M1(kW)");assertThrows(IllegalArgumentException.class,()->parse(book));
        }
        try(XSSFWorkbook book=new XSSFWorkbook())
        {
            sheet(book).getRow(1).getCell(1).setCellValue("22:00-24:00");Sink sink=parse(book);assertTrue(sink.samples.isEmpty());assertEquals(1,sink.errors.size());assertTrue(sink.errors.get(0).contains("BAD_INTERVAL"));
        }
    }
}
