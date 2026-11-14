package com.ruoyi.energy.telemetry.service;

import java.time.*;
import java.util.*;
import com.ruoyi.common.exception.ServiceException;
import com.ruoyi.energy.asset.domain.MetricDefinition;
import com.ruoyi.energy.asset.service.AssetCatalogService;
import com.ruoyi.energy.telemetry.domain.TelemetryValue;
import com.ruoyi.energy.telemetry.dto.*;
import com.ruoyi.energy.telemetry.mapper.TelemetryMapper;
import org.springframework.stereotype.Service;

@Service
public class TelemetryAnalyticsService
{
    private final TelemetryQueryService queries;
    private final TelemetryMapper mapper;
    private final AssetCatalogService catalog;
    private final TelemetryAggregationService aggregation;
    public TelemetryAnalyticsService(TelemetryQueryService queries,TelemetryMapper mapper,AssetCatalogService catalog,TelemetryAggregationService aggregation)
    {this.queries=queries;this.mapper=mapper;this.catalog=catalog;this.aggregation=aggregation;}
    public record Latest(TelemetryValue value,Instant queriedAt,String freshness,boolean historical,Long ageSeconds) {}
    public Latest latest(Long asset,Long metric,String layer)
    {
        standard(layer);MetricDefinition definition=resource(asset,metric);TelemetryValue value=mapper.latest(asset,metric,definition.getTimeSemantics());Instant now=Instant.now();
        if(value==null)return new Latest(null,now,"NO_DATA",false,null);
        long age=Duration.between(value.getStart(),now).getSeconds();String freshness=age<0?"FUTURE":age>900?"HISTORICAL":"RECENT";
        return new Latest(value,now,freshness,freshness.equals("HISTORICAL"),age);
    }
    public TelemetryAggregationService.TrendResult trend(TrendQuery input)
    {
        if(!Set.of("none","hour","day").contains(Objects.toString(input.getAggregation(),"")))throw new ServiceException("aggregation仅支持none、hour、day",400);
        standard(input.getLayer());BoundTelemetryQuery query=queries.validate(input);MetricDefinition metric=mapper.metric(query.metricId());
        if(!input.getAggregation().equals("none") && (!metric.getTimeSemantics().equals("INTERVAL") || !metric.getAggregationRule().equals("SUM")))throw new ServiceException("该指标没有可用的区间求和规则",400);
        return aggregation.trend(mapper.window(query,metric.getTimeSemantics(),input.getAggregation().equals("none")?10001:100001),metric,query.startUtc().toInstant(ZoneOffset.UTC),query.endUtc().toInstant(ZoneOffset.UTC),input.getAggregation());
    }
    public TelemetryStatistics statistics(TelemetryQuery input)
    {
        standard(input.getLayer());BoundTelemetryQuery query=queries.validate(input);MetricDefinition metric=mapper.metric(query.metricId());
        return aggregation.statistics(mapper.window(query,metric.getTimeSemantics(),100001),metric,query.startUtc().toInstant(ZoneOffset.UTC),query.endUtc().toInstant(ZoneOffset.UTC));
    }
    private void standard(String layer) {if(!"standard".equals(layer))throw new ServiceException("趋势、最新值及统计只接受standard层；RAW请使用分页历史查询",400);}
    private MetricDefinition resource(Long asset,Long metric)
    {
        if(asset==null || asset<1 || metric==null || metric<1)throw new ServiceException("必须提供资产和指标编号",400);
        catalog.requireAsset(asset);MetricDefinition definition=mapper.metric(metric);if(definition==null)throw new ServiceException("指标不存在",404);return definition;
    }
}
