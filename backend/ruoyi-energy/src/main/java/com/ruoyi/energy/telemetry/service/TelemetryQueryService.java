package com.ruoyi.energy.telemetry.service;
import java.time.*;
import java.util.*;
import com.ruoyi.common.exception.ServiceException;
import com.ruoyi.energy.asset.service.AssetCatalogService;
import com.ruoyi.energy.telemetry.domain.TelemetryValue;
import com.ruoyi.energy.telemetry.dto.*;
import com.ruoyi.energy.telemetry.mapper.TelemetryMapper;
import org.springframework.stereotype.Service;

@Service
public class TelemetryQueryService
{
    private final TelemetryMapper mapper;
    private final AssetCatalogService catalog;
    public TelemetryQueryService(TelemetryMapper mapper,AssetCatalogService catalog){this.mapper=mapper;this.catalog=catalog;}
    /** Resource lookups happen before the controller starts PageHelper. */
    public BoundTelemetryQuery validate(TelemetryQuery query)
    {
        if(query.getAssetId()==null || query.getAssetId()<1 || query.getMetricId()==null || query.getMetricId()<1)throw new ServiceException("必须提供有效资产与指标编号",400);
        String layer=query.getLayer();
        if(!"raw".equals(layer) && !"standard".equals(layer))throw new ServiceException("数据层只能为raw或standard",400);
        LocalDateTime start,end;
        try
        {
            start=LocalDateTime.ofInstant(OffsetDateTime.parse(query.getStart()).toInstant(),ZoneOffset.UTC);
            end=LocalDateTime.ofInstant(OffsetDateTime.parse(query.getEnd()).toInstant(),ZoneOffset.UTC);
        }
        catch(Exception error){throw new ServiceException("时间必须使用带时区的ISO格式",400);}
        if(!start.isBefore(end))throw new ServiceException("必须满足start < end",400);
        catalog.requireAsset(query.getAssetId());
        if(mapper.metricExists(query.getMetricId())!=1)throw new ServiceException("指标不存在",404);
        return new BoundTelemetryQuery(query.getAssetId(),query.getMetricId(),start,end,layer);
    }
    public List<TelemetryValue> list(BoundTelemetryQuery query){return mapper.list(query);}
}
