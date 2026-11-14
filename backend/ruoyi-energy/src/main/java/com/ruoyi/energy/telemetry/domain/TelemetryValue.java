package com.ruoyi.energy.telemetry.domain;
import java.math.BigDecimal;
import java.time.*;
import com.fasterxml.jackson.annotation.JsonIgnore;
public class TelemetryValue
{
    private Long id,assetId,metricId,batchId;
    private LocalDateTime startUtc,endUtc;
    private Long normalizationExecutionId;
    private String normalizationVersion;
    private Integer granularityMinutes;
    public Long getNormalizationExecutionId(){return normalizationExecutionId;} public void setNormalizationExecutionId(Long v){normalizationExecutionId=v;}
    public String getNormalizationVersion(){return normalizationVersion;} public void setNormalizationVersion(String v){normalizationVersion=v;}
    public Integer getGranularityMinutes(){return granularityMinutes;} public void setGranularityMinutes(Integer v){granularityMinutes=v;}
    private BigDecimal value;
    private String unit,quality,timeSemantics,sourceRowKey,layer;
    public Long getId(){return id;} public void setId(Long v){id=v;}
    public Long getAssetId(){return assetId;} public void setAssetId(Long v){assetId=v;}
    public Long getMetricId(){return metricId;} public void setMetricId(Long v){metricId=v;}
    public Long getBatchId(){return batchId;} public void setBatchId(Long v){batchId=v;}
    @JsonIgnore public LocalDateTime getStartUtc(){return startUtc;} public void setStartUtc(LocalDateTime v){startUtc=v;}
    @JsonIgnore public LocalDateTime getEndUtc(){return endUtc;} public void setEndUtc(LocalDateTime v){endUtc=v;}
    public Instant getStart(){return startUtc.toInstant(ZoneOffset.UTC);}
    public Instant getEnd(){return endUtc.toInstant(ZoneOffset.UTC);}
    public BigDecimal getValue(){return value;} public void setValue(BigDecimal v){value=v;}
    public String getUnit(){return unit;} public void setUnit(String v){unit=v;}
    public String getQuality(){return quality;} public void setQuality(String v){quality=v;}
    public String getTimeSemantics(){return timeSemantics;} public void setTimeSemantics(String v){timeSemantics=v;}
    public String getSourceRowKey(){return sourceRowKey;} public void setSourceRowKey(String v){sourceRowKey=v;}
    public String getLayer(){return layer;} public void setLayer(String v){layer=v;}
}
