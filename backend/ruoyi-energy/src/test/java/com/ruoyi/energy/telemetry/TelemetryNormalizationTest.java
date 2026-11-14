package com.ruoyi.energy.telemetry;

import static org.junit.jupiter.api.Assertions.*;
import java.math.BigDecimal;
import java.time.Instant;
import com.ruoyi.energy.asset.domain.MetricDefinition;
import com.ruoyi.energy.importing.dto.ParsedSample;
import com.ruoyi.energy.telemetry.service.TelemetryNormalizationService;
import org.junit.jupiter.api.Test;

class TelemetryNormalizationTest
{
    TelemetryNormalizationService service=new TelemetryNormalizationService();
    private MetricDefinition metric(String code,String unit,String semantics)
    {MetricDefinition metric=new MetricDefinition();metric.setMetricCode(code);metric.setUnitName(unit);metric.setTimeSemantics(semantics);return metric;}
    private ParsedSample sample(String code,String unit,String semantics,boolean verified,String value)
    {
        Instant start=Instant.parse("2024-03-15T16:01:02Z");return new ParsedSample("A",code,"r1",start,semantics.equals("POINT")?start:start.plusSeconds(3600),new BigDecimal(value),unit,semantics,semantics.equals("POINT")?5:60,verified);
    }
    @Test void convertsKwToWButDoesNotConvertKwhIntoPower()
    {
        var metric=metric("PV_ACTIVE_POWER_W","W","POINT");var result=service.normalize(sample("PV_ACTIVE_POWER_W","kW","POINT",true,"1.25"),metric);
        assertTrue(result.accepted());assertEquals(0,new BigDecimal("1250").compareTo(result.value()));assertEquals("W",result.unit());assertEquals("DERIVED",result.quality());
        assertFalse(service.normalize(sample("PV_ACTIVE_POWER_W","kWh","POINT",true,"1.25"),metric).accepted());
    }
    @Test void hourlyEnergyRemainsAnIntervalKwhValue()
    {
        var result=service.normalize(sample("ENERGY_CONSUMPTION_KWH","kWh","INTERVAL",true,"1.25"),metric("ENERGY_CONSUMPTION_KWH","kWh","INTERVAL"));
        assertTrue(result.accepted());assertEquals(0,new BigDecimal("1.25").compareTo(result.value()));assertEquals("VALID",result.quality());assertEquals("INTERVAL",result.timeSemantics());assertTrue(result.end().isAfter(result.start()));
    }
    @Test void unverifiedWrongTimeAndNegativeMeasurementsNeverBecomeStandard()
    {
        var metric=metric("PV_ACTIVE_POWER_W","W","POINT");
        assertFalse(service.normalize(sample("PV_ACTIVE_POWER_W","W","POINT",false,"1"),metric).accepted());
        assertFalse(service.normalize(sample("PV_ACTIVE_POWER_W","W","INTERVAL",true,"1"),metric).accepted());
        assertFalse(service.normalize(sample("PV_ACTIVE_POWER_W","W","POINT",true,"-1"),metric).accepted());
    }
}
