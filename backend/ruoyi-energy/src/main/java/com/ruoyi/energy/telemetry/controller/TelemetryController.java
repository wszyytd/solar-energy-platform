package com.ruoyi.energy.telemetry.controller;
import com.github.pagehelper.PageHelper;
import com.ruoyi.common.core.controller.BaseController;
import com.ruoyi.common.core.domain.AjaxResult;
import com.ruoyi.common.core.page.TableDataInfo;
import com.ruoyi.common.exception.ServiceException;
import com.ruoyi.energy.telemetry.dto.*;
import com.ruoyi.energy.telemetry.service.TelemetryQueryService;
import com.ruoyi.energy.telemetry.service.TelemetryAnalyticsService;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.*;
@RestController
@RequestMapping("/api/v1/energy/telemetry")
public class TelemetryController extends BaseController
{
    private final TelemetryQueryService service;
    private final TelemetryAnalyticsService analytics;
    public TelemetryController(TelemetryQueryService service,TelemetryAnalyticsService analytics){this.service=service;this.analytics=analytics;}
    @GetMapping("/latest")
    @PreAuthorize("@ss.hasPermi('energy:telemetry:list')")
    public AjaxResult latest(@RequestParam(required=false) Long assetId,@RequestParam(required=false) Long metricId,@RequestParam(defaultValue="standard") String layer) {return AjaxResult.success(analytics.latest(assetId,metricId,layer));}
    @GetMapping("/trend")
    @PreAuthorize("@ss.hasPermi('energy:telemetry:list')")
    public AjaxResult trend(TrendQuery query) {return AjaxResult.success(analytics.trend(query));}
    @GetMapping
    @PreAuthorize("@ss.hasPermi('energy:telemetry:list')")
    public TableDataInfo list(TelemetryQuery input,@RequestParam(defaultValue="1") int pageNum,@RequestParam(defaultValue="20") int pageSize)
    {
        if(pageNum<1 || pageSize<1 || pageSize>100)throw new ServiceException("分页参数不合法，pageSize最大100",400);
        BoundTelemetryQuery query=service.validate(input);
        PageHelper.startPage(pageNum,pageSize);
        return getDataTable(service.list(query));
    }
}
