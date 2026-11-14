package com.ruoyi.energy.importing.parser;

import java.io.InputStream;
import java.math.BigDecimal;
import java.time.*;
import java.util.*;
import com.fasterxml.jackson.core.*;
import com.ruoyi.energy.importing.dto.*;
import com.ruoyi.energy.importing.mapping.InverterMetricMapping;
import org.springframework.stereotype.Component;

@Component
public class InverterJsonParser implements TelemetryParser
{
    private record Record(String time,String value,int index) {}
    public String format(){return "INVERTER_JSON";}
    public String extension(){return "json";}
    public boolean supports(String mapping){return "inverter-5m-v1".equals(mapping);}
    public void validateContext(ImportContext context)
    {
        if(context.assetId()==null || context.assetId()<1)throw new IllegalArgumentException("JSON import requires an explicit target asset");
        if(context.sourceUnit()!=null)throw new IllegalArgumentException("JSON units come from each series");
    }
    public void parse(InputStream input,ImportContext context,SampleConsumer sink) throws Exception
    {
        validateContext(context);
        if(!supports(context.mappingVersion()) || context.assetCode()==null || context.assetCode().isBlank())throw new IllegalArgumentException("Resolved target asset and supported mapping required");
        JsonFactory factory=JsonFactory.builder().enable(StreamReadFeature.STRICT_DUPLICATE_DETECTION).streamReadConstraints(StreamReadConstraints.builder().maxNestingDepth(16).maxStringLength(1024).maxNumberLength(128).build()).build();
        try(JsonParser parser=factory.createParser(input))
        {
            if(parser.nextToken()!=JsonToken.START_ARRAY)throw new IllegalArgumentException("Series array required");
            int seriesIndex=0,total=0;
            while(parser.nextToken()!=JsonToken.END_ARRAY)
            {
                if(parser.currentToken()!=JsonToken.START_OBJECT || ++seriesIndex>64)throw new IllegalArgumentException("Series object/limit required");
                int id=-1,fields=0;String label="",unit="";List<Record> records=new ArrayList<>();
                while(parser.nextToken()!=JsonToken.END_OBJECT)
                {
                    if(parser.currentToken()!=JsonToken.FIELD_NAME || ++fields>32)throw new IllegalArgumentException("Invalid series fields");
                    String field=parser.currentName();JsonToken token=parser.nextToken();
                    switch(field)
                    {
                        case "id" -> {id=token==JsonToken.VALUE_NUMBER_INT?parser.getIntValue():-1;parser.skipChildren();}
                        case "label" -> {label=token==JsonToken.VALUE_STRING?parser.getText().strip():"";parser.skipChildren();}
                        case "unit" -> {unit=token==JsonToken.VALUE_STRING?parser.getText().strip():"";parser.skipChildren();}
                        case "records" ->
                        {
                            if(token!=JsonToken.START_ARRAY)throw new IllegalArgumentException("Records array required");
                            while(parser.nextToken()!=JsonToken.END_ARRAY)
                            {
                                if(++total>250000 || parser.currentToken()!=JsonToken.START_OBJECT)throw new IllegalArgumentException("Record object/limit required");
                                String time=null,value=null;int recordFields=0;
                                while(parser.nextToken()!=JsonToken.END_OBJECT)
                                {
                                    if(parser.currentToken()!=JsonToken.FIELD_NAME || ++recordFields>32)throw new IllegalArgumentException("Invalid record fields");
                                    String name=parser.currentName();JsonToken type=parser.nextToken();
                                    if(name.equals("time") && type==JsonToken.VALUE_STRING)time=parser.getText();
                                    if(name.equals("value") && (type==JsonToken.VALUE_STRING || type==JsonToken.VALUE_NUMBER_FLOAT || type==JsonToken.VALUE_NUMBER_INT))value=parser.getText();
                                    parser.skipChildren();
                                }
                                records.add(new Record(time,value,records.size()+1));
                            }
                        }
                        default -> parser.skipChildren();
                    }
                }
                if(label.length()>256 || unit.length()>32)throw new IllegalArgumentException("Series metadata limit");
                var signal=InverterMetricMapping.find(id,label);String metric=signal.map(InverterMetricMapping.Signal::metric).orElse("INVERTER_UNMAPPED");
                if(records.isEmpty()){sink.error("series["+seriesIndex+"]","EMPTY_SERIES","序列没有记录");continue;}
                Instant previous=null;
                for(Record row:records)
                {
                    String position="series["+seriesIndex+"]/"+id+"/records["+row.index()+"]";Instant time;
                    try {time=parseTime(row.time());}
                    catch(RuntimeException invalid){sink.error(position,"BAD_TIME","时刻无法解析，未填充或改写");continue;}
                    boolean regular=previous==null || Duration.between(previous,time).equals(Duration.ofMinutes(5));previous=time;
                    BigDecimal value;
                    try {value=new BigDecimal(Objects.requireNonNull(row.value()).strip());}
                    catch(RuntimeException invalid){sink.error(position,"BAD_VALUE","数值为空或不是有限十进制数");continue;}
                    String issue=signal.isEmpty()?"UNMAPPED_LABEL":null;
                    String reason=signal.isEmpty()?"未知标签或信号编号："+label:null;
                    sink.sample(new ParsedSample(context.assetCode(),metric,position,time,time,value,unit.isBlank()?"UNSPECIFIED":unit,"POINT",regular?5:0,issue==null,issue,reason));
                }
            }
            if(parser.nextToken()!=null)throw new IllegalArgumentException("Multiple JSON roots");
        }
    }
    private Instant parseTime(String text)
    {
        if(text==null)throw new IllegalArgumentException("Missing timestamp");String value=text.strip().replace(' ','T');
        if(value.endsWith("Z") || value.matches(".*[+-]\\d{2}:\\d{2}$"))return OffsetDateTime.parse(value).toInstant();
        return LocalDateTime.parse(value).atZone(ZoneId.of("Asia/Shanghai")).toInstant();
    }
}
