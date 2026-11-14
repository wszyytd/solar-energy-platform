package com.ruoyi.energy.asset.domain;

public class MetricDefinition
{
    private Long metricId;
    private String metricCode;
    private String metricName;
    private String unitName;
    private String timeSemantics;
    private String aggregationRule;
    public Long getMetricId() { return metricId; }
    public void setMetricId(Long metricId) { this.metricId = metricId; }
    public String getMetricCode() { return metricCode; }
    public void setMetricCode(String metricCode) { this.metricCode = metricCode; }
    public String getMetricName() { return metricName; }
    public void setMetricName(String metricName) { this.metricName = metricName; }
    public String getUnitName() { return unitName; }
    public void setUnitName(String unitName) { this.unitName = unitName; }
    public String getTimeSemantics() { return timeSemantics; }
    public void setTimeSemantics(String timeSemantics) { this.timeSemantics = timeSemantics; }
    public String getAggregationRule() { return aggregationRule; }
    public void setAggregationRule(String aggregationRule) { this.aggregationRule = aggregationRule; }
}
