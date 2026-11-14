package com.ruoyi.energy.telemetry.service;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.Instant;
import java.util.*;
import com.ruoyi.energy.asset.domain.MetricDefinition;
import com.ruoyi.energy.importing.dto.ParsedSample;
import org.springframework.stereotype.Service;
import com.ruoyi.energy.util.NumericBounds;

@Service
public class TelemetryNormalizationService
{
    public static final String VERSION="units-time-v1";
    public record Result(boolean accepted,BigDecimal value,String unit,Instant start,Instant end,String timeSemantics,String quality,String reasonCode,String reason) {}
    public Result normalize(ParsedSample sample,MetricDefinition metric)
    {
        if(sample.issueCode()!=null)return reject(sample.issueCode(),sample.issueMessage());
        if(!sample.verified())return reject("UNVERIFIED_SOURCE","来源单位或时间语义未核实");
        if(metric==null || !Objects.equals(sample.metricCode(),metric.getMetricCode()) || sample.metricCode().equals("INVERTER_UNMAPPED"))return reject("UNMAPPED_METRIC","指标未映射");
        if(!Objects.equals(sample.timeSemantics(),metric.getTimeSemantics()) || sample.start()==null || sample.end()==null || sample.timeSemantics().equals("POINT") && !sample.start().equals(sample.end()) || sample.timeSemantics().equals("INTERVAL") && !sample.end().isAfter(sample.start()))return reject("TIME_SEMANTICS","时间语义与指标不一致");
        if(sample.value()==null || sample.value().signum()<0)return reject("INVALID_VALUE","数值缺失或负值需要单独来源规则");
        if(!NumericBounds.safe(sample.value()))return reject("NUMERIC_REPRESENTATION_LIMIT","数值精度或指数超出处理限制");
        BigDecimal value=sample.value();String quality="VALID",unit=metric.getUnitName();
        if(unit.equals("W") && "kW".equals(sample.unit())){value=value.multiply(new BigDecimal("1000"));quality="DERIVED";}
        else if(!Objects.equals(unit,sample.unit()) || !Set.of("W","kWh","Hz","V","A").contains(unit))return reject("UNIT_MISMATCH","原单位不能转换为指标单位");
        value=value.setScale(8,RoundingMode.HALF_UP);
        if(value.abs().compareTo(new BigDecimal("10000000000000000"))>=0)return reject("OUT_OF_RANGE","换算值超出存储范围");
        return new Result(true,value,unit,sample.start(),sample.end(),sample.timeSemantics(),quality,null,null);
    }
    private Result reject(String code,String reason) {return new Result(false,null,null,null,null,null,null,code,reason);}
}
