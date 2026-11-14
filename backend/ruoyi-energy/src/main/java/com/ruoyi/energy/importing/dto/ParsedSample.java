package com.ruoyi.energy.importing.dto;

import java.math.BigDecimal;
import java.time.Instant;

public record ParsedSample(String assetCode,String metricCode,String sourceRowKey,Instant start,Instant end,
                           BigDecimal value,String unit,String timeSemantics,int granularityMinutes,boolean verified,
                           String issueCode,String issueMessage)
{
    public ParsedSample(String assetCode,String metricCode,String sourceRowKey,Instant start,Instant end,BigDecimal value,String unit,String timeSemantics,int granularityMinutes,boolean verified)
    {this(assetCode,metricCode,sourceRowKey,start,end,value,unit,timeSemantics,granularityMinutes,verified,null,null);}
}
