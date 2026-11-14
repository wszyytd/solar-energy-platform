package com.ruoyi.energy.telemetry.dto;

import java.math.BigDecimal;

public record TelemetryStatistics(long sampleCount,String unit,String timeSemantics,String aggregationRule,
                                  BigDecimal sum,BigDecimal min,BigDecimal max,BigDecimal coverage,
                                  Double coveredSeconds,double requestedSeconds,Long maxGapSeconds,String missingNote) {}
