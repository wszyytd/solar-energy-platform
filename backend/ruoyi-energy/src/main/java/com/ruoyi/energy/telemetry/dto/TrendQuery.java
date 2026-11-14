package com.ruoyi.energy.telemetry.dto;

public class TrendQuery extends TelemetryQuery
{
    private String aggregation="none";
    public String getAggregation(){return aggregation;}
    public void setAggregation(String aggregation){this.aggregation=aggregation;}
}
