package com.ruoyi.energy.importing;

import static org.junit.jupiter.api.Assertions.*;
import java.io.*;
import java.time.*;
import java.time.format.DateTimeFormatter;
import java.util.*;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.ruoyi.energy.importing.dto.*;
import com.ruoyi.energy.importing.parser.*;
import org.junit.jupiter.api.Test;

class InverterJsonParserTest
{
    static class Sink implements TelemetryParser.SampleConsumer
    {
        List<ParsedSample> samples=new ArrayList<>();List<String> errors=new ArrayList<>();
        public void sample(ParsedSample sample){samples.add(sample);}
        public void error(String row,String code,String message){errors.add(row+":"+code);}
    }
    private Sink parse(Object payload,ImportContext context) throws Exception
    {
        Sink sink=new Sink();new InverterJsonParser().parse(new ByteArrayInputStream(new ObjectMapper().writeValueAsBytes(payload)),context,sink);return sink;
    }
    private ImportContext context() {return new ImportContext(1,2L,"inverter-5m-v1",null,"STATION_A");}
    @Test void allEightSeriesProduce288PointsEachWithoutInventedIntervals() throws Exception
    {
        String[] labels={"输出总功率","频率","交流电压L1","交流电压L2","交流电压L3","交流电流L1","交流电流L2","交流电流L3"};
        String[] units={"W","Hz","V","V","V","A","A","A"};int[] ids={39,59,61,62,63,64,65,66};
        List<Object> series=new ArrayList<>();
        for(int s=0;s<8;s++)
        {
            List<Object> records=new ArrayList<>();for(int i=0;i<288;i++)records.add(Map.of("time",LocalDateTime.of(2024,3,16,0,1,2).plusMinutes(5L*i).format(DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm:ss")),"value","1.25"));
            series.add(Map.of("id",ids[s],"label",labels[s],"unit",units[s],"records",records));
        }
        Sink sink=parse(series,context());assertEquals(2304,sink.samples.size());assertTrue(sink.errors.isEmpty());
        assertEquals(8,sink.samples.stream().map(ParsedSample::metricCode).distinct().count());
        assertTrue(sink.samples.stream().allMatch(s->s.start().equals(s.end()) && s.timeSemantics().equals("POINT") && s.granularityMinutes()==5 && s.verified()));
        assertEquals(Instant.parse("2024-03-15T16:01:02Z"),sink.samples.get(0).start());
        assertEquals("PV_ACTIVE_POWER_W",sink.samples.get(0).metricCode());assertEquals("GRID_FREQUENCY_HZ",sink.samples.get(288).metricCode());
    }
    @Test void unknownLabelsRemainRawWithAnExplicitIssue() throws Exception
    {
        Sink sink=parse(List.of(Map.of("id",999,"label","未知信号","unit","V","records",List.of(Map.of("time","2024-03-16 00:01:02","value","2")))),context());
        assertEquals(1,sink.samples.size());assertEquals("INVERTER_UNMAPPED",sink.samples.get(0).metricCode());
        assertEquals("UNMAPPED_LABEL",sink.samples.get(0).issueCode());assertFalse(sink.samples.get(0).verified());
    }
    @Test void invalidNumbersAndTimesAreReportedAndIrregularPointsRemainTraceable() throws Exception
    {
        var records=List.of(Map.of("time","2024-03-16 00:01:02","value","NaN"),Map.of("time","broken","value","2"),Map.of("time","2024-03-16 00:16:02","value","3"));
        Sink sink=parse(List.of(Map.of("id",39,"label","输出总功率","unit","W","records",records)),context());
        assertEquals(2,sink.errors.size());assertEquals(1,sink.samples.size());assertNull(sink.samples.get(0).issueCode());assertEquals(0,sink.samples.get(0).granularityMinutes());assertTrue(sink.samples.get(0).verified());
    }
    @Test void requiresAnExplicitAssetAndMappingInsteadOfGuessingFromFilename()
    {
        assertThrows(IllegalArgumentException.class,()->parse(List.of(),new ImportContext(1,null,"inverter-5m-v1",null)));
        assertFalse(new InverterJsonParser().supports("unknown"));
    }
}
