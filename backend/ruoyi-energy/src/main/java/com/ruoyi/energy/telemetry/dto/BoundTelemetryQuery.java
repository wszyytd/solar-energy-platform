package com.ruoyi.energy.telemetry.dto;
import java.time.LocalDateTime;
public record BoundTelemetryQuery(long assetId,long metricId,LocalDateTime startUtc,LocalDateTime endUtc,String layer) { }
