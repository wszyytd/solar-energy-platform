package com.ruoyi.energy.telemetry.mapper;
import java.util.List;
import org.apache.ibatis.annotations.Param;
import com.ruoyi.energy.asset.domain.MetricDefinition;
import com.ruoyi.energy.telemetry.domain.TelemetryValue;
import com.ruoyi.energy.telemetry.dto.BoundTelemetryQuery;
public interface TelemetryMapper
{
    int metricExists(long id);
    MetricDefinition metric(long id);
    TelemetryValue latest(@Param("asset") long asset,@Param("metric") long metric,@Param("semantics") String semantics);
    List<TelemetryValue> window(@Param("query") BoundTelemetryQuery query,@Param("semantics") String semantics,@Param("limit") int limit);
    List<TelemetryValue> list(BoundTelemetryQuery query);
}
