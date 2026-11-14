package com.ruoyi.energy.telemetry;

import static org.junit.jupiter.api.Assertions.*;
import java.math.BigDecimal;
import java.time.*;
import java.util.*;
import com.ruoyi.common.exception.ServiceException;
import com.ruoyi.energy.asset.domain.MetricDefinition;
import com.ruoyi.energy.telemetry.domain.TelemetryValue;
import com.ruoyi.energy.telemetry.service.TelemetryAggregationService;
import org.junit.jupiter.api.Test;

class TelemetryAggregationTest
{
    TelemetryAggregationService service=new TelemetryAggregationService();
    Instant origin=Instant.parse("2024-03-15T16:00:00Z");
    private MetricDefinition metric(boolean energy)
    {
        MetricDefinition m=new MetricDefinition();m.setMetricCode(energy?"ENERGY_CONSUMPTION_KWH":"PV_ACTIVE_POWER_W");m.setUnitName(energy?"kWh":"W");m.setTimeSemantics(energy?"INTERVAL":"POINT");m.setAggregationRule(energy?"SUM":"NONE");return m;
    }
    private TelemetryValue row(Instant start,Instant end,String value,boolean energy)
    {
        TelemetryValue row=new TelemetryValue();row.setStartUtc(LocalDateTime.ofInstant(start,ZoneOffset.UTC));row.setEndUtc(LocalDateTime.ofInstant(end,ZoneOffset.UTC));row.setValue(new BigDecimal(value));row.setUnit(energy?"kWh":"W");row.setTimeSemantics(energy?"INTERVAL":"POINT");row.setQuality("VALID");return row;
    }
    @Test void intervalCoverageAndSumPreserveGapsWithoutZeroFill()
    {
        var rows=List.of(row(origin,origin.plusSeconds(3600),"2",true),row(origin.plusSeconds(7200),origin.plusSeconds(10800),"3",true));
        var result=service.statistics(rows,metric(true),origin,origin.plusSeconds(14400));assertNotNull(result);
        assertEquals(2,result.sampleCount());assertEquals(0,new BigDecimal("5").compareTo(result.sum()));assertEquals(0,new BigDecimal("0.5").compareTo(result.coverage()));assertEquals(7200d,result.coveredSeconds());assertEquals(14400d,result.requestedSeconds());
        var trend=service.trend(rows,metric(true),origin,origin.plusSeconds(14400),"none");assertNotNull(trend);assertEquals(2,trend.points().size());
    }
    @Test void pointsHaveNoInventedSumCoverageOrHourlyAverage()
    {
        var rows=List.of(row(origin,origin,"10",false),row(origin.plusSeconds(378),origin.plusSeconds(378),"20",false));
        var result=service.statistics(rows,metric(false),origin,origin.plusSeconds(3600));assertNotNull(result);assertNull(result.sum());assertNull(result.coverage());assertEquals(378,result.maxGapSeconds());
        assertEquals(400,assertThrows(ServiceException.class,()->service.trend(rows,metric(false),origin,origin.plusSeconds(3600),"hour")).getCode());
    }
    @Test void dayGroupingUsesShanghaiMidnight()
    {
        Instant start=origin.plusSeconds(23*3600);var rows=List.of(row(start,start.plusSeconds(3600),"2",true),row(start.plusSeconds(3600),start.plusSeconds(7200),"3",true));
        var result=service.trend(rows,metric(true),start,start.plusSeconds(7200),"day");assertNotNull(result);assertEquals(2,result.points().size());assertEquals("Asia/Shanghai",result.timezone());
    }
    @Test void partialOrOverlappingEnergyIntervalsAreRejectedRatherThanProratedOrDoubleCounted()
    {
        var one=List.of(row(origin,origin.plusSeconds(3600),"2",true));
        assertEquals(400,assertThrows(ServiceException.class,()->service.statistics(one,metric(true),origin.plusSeconds(1800),origin.plusSeconds(3600))).getCode());
        var overlap=List.of(row(origin,origin.plusSeconds(7200),"2",true),row(origin.plusSeconds(3600),origin.plusSeconds(10800),"3",true));
        assertEquals(400,assertThrows(ServiceException.class,()->service.statistics(overlap,metric(true),origin,origin.plusSeconds(10800))).getCode());
    }
    @Test void largeCurvesRequireAggregationAndEmptyWindowsStayEmpty()
    {
        List<TelemetryValue> rows=new ArrayList<>();for(int h=0;h<10001;h++)rows.add(row(origin.plusSeconds(h*3600L),origin.plusSeconds((h+1)*3600L),"1",true));Instant end=origin.plusSeconds(10001*3600L);
        assertEquals(400,assertThrows(ServiceException.class,()->service.trend(rows,metric(true),origin,end,"none")).getCode());
        var grouped=service.trend(rows,metric(true),origin,end,"day");assertNotNull(grouped);assertTrue(grouped.points().size()<10000);
        var empty=service.statistics(List.of(),metric(true),origin,end);assertNotNull(empty);assertEquals(0,empty.sampleCount());assertNull(empty.sum());assertEquals(0,empty.coverage().signum());
    }
}
