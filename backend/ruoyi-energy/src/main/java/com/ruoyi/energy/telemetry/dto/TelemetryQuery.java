package com.ruoyi.energy.telemetry.dto;
public class TelemetryQuery
{
    private Long assetId;
    private Long metricId;
    private String start;
    private String end;
    private String layer="standard";
    public Long getAssetId(){return assetId;}
    public void setAssetId(Long value){assetId=value;}
    public Long getMetricId(){return metricId;}
    public void setMetricId(Long value){metricId=value;}
    public String getStart(){return start;}
    public void setStart(String value){start=value;}
    public String getEnd(){return end;}
    public void setEnd(String value){end=value;}
    public String getLayer(){return layer;}
    public void setLayer(String value){layer=value;}
}
