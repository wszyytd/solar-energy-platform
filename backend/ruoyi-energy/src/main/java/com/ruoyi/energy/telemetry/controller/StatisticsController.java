package com.ruoyi.energy.telemetry.controller;

import com.ruoyi.common.core.domain.AjaxResult;
import com.ruoyi.energy.telemetry.dto.TelemetryQuery;
import com.ruoyi.energy.telemetry.service.TelemetryAnalyticsService;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/v1/energy/statistics")
public class StatisticsController
{
    private final TelemetryAnalyticsService service;
    public StatisticsController(TelemetryAnalyticsService service){this.service=service;}
    @GetMapping
    @PreAuthorize("@ss.hasPermi('energy:telemetry:list')")
    public AjaxResult statistics(TelemetryQuery query){return AjaxResult.success(service.statistics(query));}
}
