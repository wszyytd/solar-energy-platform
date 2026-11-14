package com.ruoyi.energy.telemetry;
import static org.junit.jupiter.api.Assertions.*;
import java.math.BigDecimal;
import java.time.Instant;
import com.ruoyi.energy.asset.domain.MetricDefinition;
import com.ruoyi.energy.importing.dto.ParsedSample;
import com.ruoyi.energy.importing.mapping.PvWorkbookMapping;
import com.ruoyi.energy.telemetry.service.TelemetryNormalizationService;
import org.apache.poi.xssf.usermodel.XSSFWorkbook;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
class NumericRepresentationTest
{
    @ParameterizedTest @ValueSource(strings={"1E+1000","1E-1000"})
    void rejectsExtremeScaleBeforeConversionInsteadOfCreatingHugeIntegerOrZero(String value)
    {
        Instant time=Instant.parse("2024-01-01T00:00:00Z");MetricDefinition metric=new MetricDefinition();metric.setMetricCode("PV_ACTIVE_POWER_W");metric.setUnitName("W");metric.setTimeSemantics("POINT");
        var sample=new ParsedSample("A","PV_ACTIVE_POWER_W","test",time,time,new BigDecimal(value),"kW","POINT",5,true);
        var result=new TelemetryNormalizationService().normalize(sample,metric);
        assertFalse(result.accepted());assertEquals("NUMERIC_REPRESENTATION_LIMIT",result.reasonCode());
    }
    @Test void rejectsOversizedWorkbookNumericTextBeforeBigDecimalConstruction() throws Exception
    {
        try(XSSFWorkbook book=new XSSFWorkbook())
        {var cell=book.createSheet().createRow(0).createCell(0);cell.setCellValue("1".repeat(129));assertThrows(IllegalArgumentException.class,()->PvWorkbookMapping.number(cell));}
    }
    @Test void rejectsCompactWorkbookExponentBeforeRescaling() throws Exception
    {
        try(XSSFWorkbook book=new XSSFWorkbook())
        {var cell=book.createSheet().createRow(0).createCell(0);cell.setCellValue("1E+1000");assertThrows(IllegalArgumentException.class,()->PvWorkbookMapping.number(cell));}
    }
}
