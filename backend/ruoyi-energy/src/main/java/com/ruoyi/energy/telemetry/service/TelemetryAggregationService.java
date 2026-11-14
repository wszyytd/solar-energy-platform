package com.ruoyi.energy.telemetry.service;

import java.math.*;
import java.time.*;
import java.time.temporal.ChronoUnit;
import java.util.*;
import com.ruoyi.common.exception.ServiceException;
import com.ruoyi.energy.asset.domain.MetricDefinition;
import com.ruoyi.energy.telemetry.domain.TelemetryValue;
import com.ruoyi.energy.telemetry.dto.TelemetryStatistics;
import org.springframework.stereotype.Service;

@Service
public class TelemetryAggregationService
{
    private static final ZoneId ZONE=ZoneId.of("Asia/Shanghai");
    public record TrendPoint(Instant start,Instant end,BigDecimal value,String unit,String timeSemantics,int sourceCount,Long recordId,String quality,BigDecimal coverage,Double coveredSeconds) {}
    public record TrendResult(List<TrendPoint> points,TelemetryStatistics statistics,String aggregation,String timezone) {}
    public TelemetryStatistics statistics(List<TelemetryValue> rows,MetricDefinition metric,Instant start,Instant end)
    {
        List<TelemetryValue> ordered=checked(rows,metric,start,end);boolean interval="INTERVAL".equals(metric.getTimeSemantics());
        BigDecimal min=null,max=null,sum=null,covered=BigDecimal.ZERO;Instant cursor=start;Long gap=null;
        for(TelemetryValue row:ordered)
        {
            min=min==null?row.getValue():min.min(row.getValue());max=max==null?row.getValue():max.max(row.getValue());
            if(interval)
            {
                covered=covered.add(seconds(row.getStart(),row.getEnd()));long missing=Math.max(0,Duration.between(cursor,row.getStart()).getSeconds());gap=gap==null?missing:Math.max(gap,missing);cursor=row.getEnd();
                if("SUM".equals(metric.getAggregationRule()))sum=sum==null?row.getValue():sum.add(row.getValue());
            }
            else
            {
                if(!cursor.equals(start) || row!=ordered.get(0)){long delta=Duration.between(cursor,row.getStart()).getSeconds();gap=gap==null?delta:Math.max(gap,delta);}cursor=row.getStart();
            }
        }
        BigDecimal requested=seconds(start,end),coverage=interval?covered.divide(requested,8,RoundingMode.HALF_UP):null;
        if(interval){long tail=Math.max(0,Duration.between(cursor,end).getSeconds());gap=gap==null?tail:Math.max(gap,tail);}
        String missing=ordered.isEmpty()?"该范围无标准数据；未补零":!interval?"POINT采样不定义时间覆盖率；保留实际时刻，不插值":coverage.compareTo(BigDecimal.ONE)<0?"存在未覆盖区间；未补零":"完整覆盖查询范围";
        return new TelemetryStatistics(ordered.size(),metric.getUnitName(),metric.getTimeSemantics(),metric.getAggregationRule(),sum,min,max,coverage,interval?covered.doubleValue():null,requested.doubleValue(),gap,missing);
    }
    public TrendResult trend(List<TelemetryValue> rows,MetricDefinition metric,Instant start,Instant end,String aggregation)
    {
        if(!Set.of("none","hour","day").contains(Objects.toString(aggregation,"")))throw new ServiceException("aggregation仅支持none、hour、day",400);
        if(!aggregation.equals("none") && (!metric.getTimeSemantics().equals("INTERVAL") || !metric.getAggregationRule().equals("SUM")))throw new ServiceException("该指标没有可用的区间求和规则，不能生成小时或日平均功率",400);
        List<TelemetryValue> ordered=checked(rows,metric,start,end);TelemetryStatistics statistics=statistics(ordered,metric,start,end);List<TrendPoint> points=new ArrayList<>();
        if(aggregation.equals("none"))
        {
            if(ordered.size()>10000)throw new ServiceException("趋势超过10000点，请缩小范围或选择支持的聚合",400);
            for(TelemetryValue row:ordered)points.add(new TrendPoint(row.getStart(),row.getEnd(),row.getValue(),row.getUnit(),row.getTimeSemantics(),1,row.getId(),row.getQuality(),row.getTimeSemantics().equals("INTERVAL")?BigDecimal.ONE:null,row.getTimeSemantics().equals("INTERVAL")?seconds(row.getStart(),row.getEnd()).doubleValue():null));
        }
        else
        {
            Map<Instant,List<TelemetryValue>> buckets=new TreeMap<>();
            for(TelemetryValue row:ordered)
            {
                ZonedDateTime local=row.getStart().atZone(ZONE);Instant bucket=aggregation.equals("day")?local.toLocalDate().atStartOfDay(ZONE).toInstant():local.truncatedTo(ChronoUnit.HOURS).toInstant();
                Instant bucketEnd=aggregation.equals("day")?bucket.atZone(ZONE).plusDays(1).toInstant():bucket.plusSeconds(3600);
                if(row.getEnd().isAfter(bucketEnd))throw new ServiceException("来源电量区间跨越聚合边界，不能自动分摊",400);
                buckets.computeIfAbsent(bucket,key->new ArrayList<>()).add(row);
            }
            if(buckets.size()>10000)throw new ServiceException("聚合后仍超过10000点，请缩小范围",400);
            for(var bucket:buckets.entrySet())
            {
                Instant from=bucket.getKey().isBefore(start)?start:bucket.getKey();Instant to=aggregation.equals("day")?bucket.getKey().atZone(ZONE).plusDays(1).toInstant():bucket.getKey().plusSeconds(3600);if(to.isAfter(end))to=end;
                BigDecimal value=bucket.getValue().stream().map(TelemetryValue::getValue).reduce(BigDecimal.ZERO,BigDecimal::add);
                BigDecimal covered=bucket.getValue().stream().map(row->seconds(row.getStart(),row.getEnd())).reduce(BigDecimal.ZERO,BigDecimal::add);
                points.add(new TrendPoint(from,to,value,metric.getUnitName(),"INTERVAL",bucket.getValue().size(),null,"DERIVED",covered.divide(seconds(from,to),8,RoundingMode.HALF_UP),covered.doubleValue()));
            }
        }
        return new TrendResult(points,statistics,aggregation,ZONE.getId());
    }
    private List<TelemetryValue> checked(List<TelemetryValue> rows,MetricDefinition metric,Instant start,Instant end)
    {
        if(!start.isBefore(end))throw new ServiceException("必须满足start < end",400);
        if(rows.size()>100000)throw new ServiceException("超过100000条来源记录，请缩小查询范围",400);
        List<TelemetryValue> ordered=rows.stream().sorted(Comparator.comparing(TelemetryValue::getStart).thenComparing(TelemetryValue::getEnd)).toList();Instant previousEnd=null;
        for(TelemetryValue row:ordered)
        {
            if(!Objects.equals(row.getUnit(),metric.getUnitName()) || !Objects.equals(row.getTimeSemantics(),metric.getTimeSemantics()) || row.getValue()==null)throw new ServiceException("标准层存在单位或时间语义不一致，需检查来源",409);
            if(row.getStart().isBefore(start) || !row.getStart().isBefore(end))throw new ServiceException("查询边界未覆盖完整来源区间",400);
            if(metric.getTimeSemantics().equals("INTERVAL"))
            {
                if(!row.getEnd().isAfter(row.getStart()) || row.getEnd().isAfter(end))throw new ServiceException("电量查询边界需覆盖完整来源区间，不能自动分摊",400);
                if(previousEnd!=null && row.getStart().isBefore(previousEnd))throw new ServiceException("电量区间重叠，不能重复求和",400);previousEnd=row.getEnd();
            }
            else if(!row.getStart().equals(row.getEnd()))throw new ServiceException("POINT起止时刻不一致",409);
        }
        return ordered;
    }
    private BigDecimal seconds(Instant start,Instant end) {Duration duration=Duration.between(start,end);return BigDecimal.valueOf(duration.getSeconds()).add(BigDecimal.valueOf(duration.getNano(),9));}
}
