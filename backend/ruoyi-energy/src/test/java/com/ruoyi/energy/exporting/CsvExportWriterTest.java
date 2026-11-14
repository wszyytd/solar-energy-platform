package com.ruoyi.energy.exporting;
import static org.junit.jupiter.api.Assertions.*;
import java.io.*;
import java.math.BigDecimal;
import java.util.*;
import com.ruoyi.energy.exporting.service.CsvExportWriter;
import org.junit.jupiter.api.Test;

class CsvExportWriterTest
{
    @Test void escapesChineseQuotesCommasAndLineBreaks() throws Exception
    {
        StringWriter out=new StringWriter();
        new CsvExportWriter().row(out,List.of("站点,一","带\"引号","第一行\n第二行"));
        assertEquals("\"站点,一\",\"带\"\"引号\",\"第一行\n第二行\"\r\n",out.toString());
    }
    @Test void neutralizesFormulaTextEvenAfterWhitespaceOrInvisiblePrefix() throws Exception
    {
        StringWriter out=new StringWriter();
        new CsvExportWriter().row(out,List.of("=1+1"," +cmd","\uFEFF@SUM(A1)","\tdata","\u200B-2","safe"));
        assertEquals("\"'=1+1\",\"' +cmd\",\"'\uFEFF@SUM(A1)\",\"'\tdata\",\"'\u200B-2\",\"safe\"\r\n",out.toString());
    }
    @Test void missingValuesStayEmptyAndNegativeNumbersStayNumeric() throws Exception
    {
        StringWriter out=new StringWriter();
        new CsvExportWriter().row(out,Arrays.asList(null,new BigDecimal("-1.25"),new BigDecimal("0"),"-text"));
        assertEquals(",-1.25,0,\"'-text\"\r\n",out.toString());
        StringWriter header=new StringWriter();new CsvExportWriter().header(header);
        assertTrue(header.toString().startsWith("\uFEFF\"asset_code\",\"metric_code\""));
        assertTrue(header.toString().contains("\"source_row_key\""));
    }
}
