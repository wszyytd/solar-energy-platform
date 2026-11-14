package com.ruoyi.energy.importing.service;

import java.math.*;
import com.ruoyi.energy.util.NumericBounds;
import java.time.*;
import java.time.temporal.ChronoUnit;
import java.util.*;
import javax.sql.DataSource;
import com.ruoyi.energy.importing.dto.ParsedSample;
import com.ruoyi.energy.asset.domain.MetricDefinition;
import com.ruoyi.energy.telemetry.service.TelemetryNormalizationService;
import com.ruoyi.energy.task.TaskExecutionService;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

@Service
public class TelemetryWriteService
{
    private final JdbcTemplate jdbc;
    private final TransactionTemplate transaction;
    private final TelemetryNormalizationService normalizer;
    public TelemetryWriteService(DataSource source,PlatformTransactionManager manager,TelemetryNormalizationService normalizer) {jdbc=new JdbcTemplate(source);transaction=new TransactionTemplate(manager);this.normalizer=normalizer;}
    public record WriteCounts(long parsed,long inserted,long duplicates,long conflicts,long failed,long standardInserted) {}

    public WriteCounts writeBatch(long executionId,List<ParsedSample> samples)
    {
        if(samples.size()>250)throw new IllegalArgumentException("Batch limit 250");
        return transaction.execute(status->{
            var task=running(executionId);long inserted=0,duplicates=0,conflicts=0,failed=0,standard=0;
            Map<String,Long> assets=new HashMap<>();Map<String,MetricDefinition> metrics=new HashMap<>();
            for(ParsedSample sample:samples)
            {
                if(Thread.currentThread().isInterrupted())throw new IllegalStateException("Import interrupted");
                String invalid=validate(sample);
                if(invalid!=null){error(executionId,sample.sourceRowKey(),"INVALID_SAMPLE",invalid);failed++;continue;}
                Long asset=assets.computeIfAbsent(sample.assetCode(),code->id("SELECT asset_id FROM pv_asset WHERE asset_code=? AND service_area_id=?",code,task.get("service_area_id")));
                MetricDefinition metric=metrics.computeIfAbsent(sample.metricCode(),this::metric);
                if(asset==null || metric==null || task.get("target_asset_id")!=null && asset.longValue()!=((Number)task.get("target_asset_id")).longValue())
                {error(executionId,sample.sourceRowKey(),"UNKNOWN_TARGET","资产或指标未登记，或不属于本次目标");failed++;continue;}
                Instant start=sample.start().truncatedTo(ChronoUnit.MICROS),end=sample.end().truncatedTo(ChronoUnit.MICROS);
                BigDecimal original=sample.value().setScale(8,RoundingMode.HALF_UP);
                var normalized=sample.verified() || sample.issueCode()!=null?normalizer.normalize(sample,metric):null;
                boolean accepted=normalized!=null && normalized.accepted();
                BigDecimal value=accepted?normalized.value():original;String unit=accepted?normalized.unit():sample.unit();
                String identity=asset+"\n"+metric.getMetricId()+"\n"+sample.timeSemantics()+"\n"+start+"\n"+end;
                if(normalized!=null && !accepted)identity+="\nRAW_ONLY\n"+task.get("source_hash")+"\n"+sample.sourceRowKey();
                String key=TaskExecutionService.sha256(identity);boolean fresh=true;
                try{jdbc.update("INSERT INTO pv_raw_key(key_hash,raw_value,original_unit) VALUES(?,?,?)",key,value,unit);}
                catch(DuplicateKeyException existing){fresh=false;}
                long raw;
                if(!fresh)
                {
                    var current=jdbc.queryForMap("SELECT raw_id,raw_value,original_unit FROM pv_raw_key WHERE key_hash=? FOR UPDATE",key);
                    if(value.compareTo((BigDecimal)current.get("raw_value"))!=0 || !unit.equals(current.get("original_unit")))
                    {conflicts++;error(executionId,sample.sourceRowKey(),"VALUE_CONFLICT","同一业务时间键已有不同数值或单位；未覆盖原记录");continue;}
                    raw=((Number)current.get("raw_id")).longValue();duplicates++;
                }
                else
                {
                    // Only this explicit source rule corrects the old JSON parser's invented interval end.
                    var legacy=accepted && "INVERTER_JSON".equals(task.get("format_code"))?jdbc.queryForList("SELECT r.raw_id,r.raw_value,r.original_unit FROM pv_raw_telemetry r JOIN pv_source_batch b ON r.batch_id=b.batch_id WHERE r.asset_id=? AND r.metric_id=? AND r.original_start=? AND r.time_semantics='UNVERIFIED' AND b.source_type='LEGACY_SQLITE/json_point_series' AND b.legacy_source_hash IS NOT NULL AND b.source_filename=? ORDER BY r.raw_id",asset,metric.getMetricId(),LocalDateTime.ofInstant(start,ZoneOffset.UTC),task.get("original_filename")):List.<Map<String,Object>>of();
                    if(legacy.stream().anyMatch(row->value.compareTo((BigDecimal)row.get("raw_value"))!=0 || !unit.equals(row.get("original_unit"))))
                    {jdbc.update("DELETE FROM pv_raw_key WHERE key_hash=? AND raw_id IS NULL",key);conflicts++;error(executionId,sample.sourceRowKey(),"LEGACY_VALUE_CONFLICT","历史JSON来源同一时刻数值或单位冲突；未覆盖");continue;}
                    if(!legacy.isEmpty()){raw=((Number)legacy.get(0).get("raw_id")).longValue();duplicates++;}
                    else
                    {
                        raw=TaskExecutionService.insert(jdbc,"INSERT INTO pv_raw_telemetry(asset_id,metric_id,batch_id,source_system,source_row_key,original_start,original_end,raw_value,original_unit,time_semantics,source_quality,source_granularity_minutes) VALUES(?,?,?,'UPLOAD',?,?,?,?,?,?,'RAW',?)",asset,metric.getMetricId(),task.get("batch_id"),sample.sourceRowKey(),LocalDateTime.ofInstant(start,ZoneOffset.UTC),LocalDateTime.ofInstant(end,ZoneOffset.UTC),original,sample.unit(),sample.timeSemantics(),sample.granularityMinutes());
                        inserted++;
                    }
                    jdbc.update("UPDATE pv_raw_key SET raw_id=? WHERE key_hash=?",raw,key);
                }
                if(normalized!=null && !accepted){error(executionId,sample.sourceRowKey(),normalized.reasonCode(),normalized.reason());failed++;}
                if(accepted)
                {
                    try
                    {
                        jdbc.update("INSERT INTO pv_standard_telemetry(raw_id,asset_id,metric_id,interval_start,interval_end,time_semantics,granularity_minutes,value_num,unit_name,quality,normalization_version,normalization_execution_id) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)",raw,asset,metric.getMetricId(),LocalDateTime.ofInstant(start,ZoneOffset.UTC),LocalDateTime.ofInstant(end,ZoneOffset.UTC),sample.timeSemantics(),sample.granularityMinutes(),value,unit,normalized.quality(),TelemetryNormalizationService.VERSION+":"+task.get("mapping_version"),executionId);standard++;
                    }
                    catch(DuplicateKeyException existing)
                    {
                        var rows=jdbc.queryForList("SELECT value_num,unit_name FROM pv_standard_telemetry WHERE asset_id=? AND metric_id=? AND time_semantics=? AND interval_start=? AND interval_end=?",asset,metric.getMetricId(),sample.timeSemantics(),LocalDateTime.ofInstant(start,ZoneOffset.UTC),LocalDateTime.ofInstant(end,ZoneOffset.UTC));
                        if(rows.isEmpty() || value.compareTo((BigDecimal)rows.get(0).get("value_num"))!=0 || !unit.equals(rows.get(0).get("unit_name")))
                        {conflicts++;error(executionId,sample.sourceRowKey(),"STANDARD_CONFLICT","已有标准值不同；未覆盖");}
                    }
                }
            }
            jdbc.update("UPDATE pv_task_execution SET parsed_count=parsed_count+?,raw_inserted=raw_inserted+?,standard_inserted=standard_inserted+?,duplicate_count=duplicate_count+?,conflict_count=conflict_count+?,failed_count=failed_count+? WHERE execution_id=?",samples.size(),inserted,standard,duplicates,conflicts,failed,executionId);
            return new WriteCounts(samples.size(),inserted,duplicates,conflicts,failed,standard);
        });
    }

    private MetricDefinition metric(String code)
    {
        var rows=jdbc.query("SELECT metric_id,metric_code,unit_name,time_semantics FROM pv_metric WHERE metric_code=?",(r,index)->{MetricDefinition metric=new MetricDefinition();metric.setMetricId(r.getLong(1));metric.setMetricCode(r.getString(2));metric.setUnitName(r.getString(3));metric.setTimeSemantics(r.getString(4));return metric;},code);
        return rows.isEmpty()?null:rows.get(0);
    }

    public void saveAggregation(long executionId,String parentCode,List<String> childCodes)
    {
        transaction.executeWithoutResult(status->{
            var task=running(executionId);
            if(childCodes.isEmpty() || childCodes.size()>100 || new HashSet<>(childCodes).size()!=childCodes.size())throw new IllegalArgumentException("Invalid meter membership");
            // Discover identities, then acquire every asset row in global id order.
            // Locking reads below validate current metadata even if this transaction already has an older read view.
            List<String> codes=new ArrayList<>();codes.add(parentCode);codes.addAll(childCodes);
            Map<String,Long> identities=new HashMap<>();SortedMap<Long,String> order=new TreeMap<>();
            for(String code:codes)
            {
                Long asset=id("SELECT asset_id FROM pv_asset WHERE asset_code=?",code);
                if(asset==null || order.putIfAbsent(asset,code)!=null)throw new IllegalArgumentException("Meter identity missing or repeated");
                identities.put(code,asset);
            }
            for(var entry:order.entrySet())
            {
                var current=jdbc.queryForList("SELECT service_area_id,asset_type FROM pv_asset WHERE asset_id=? AND asset_code=? FOR UPDATE",entry.getKey(),entry.getValue());
                String type=entry.getValue().equals(parentCode)?"aggregate_meter":"energy_meter";
                if(current.isEmpty() || ((Number)current.get(0).get("service_area_id")).longValue()!=((Number)task.get("service_area_id")).longValue() || !type.equals(current.get(0).get("asset_type")))throw new IllegalArgumentException("Meter metadata changed or does not match import target");
            }
            Long parent=identities.get(parentCode);Set<Long> children=new HashSet<>();
            for(String code:childCodes)children.add(identities.get(code));
            Set<Long> existing=new HashSet<>(jdbc.queryForList("SELECT child_asset_id FROM pv_asset_relation WHERE parent_asset_id=? AND relation_kind='METER_SUM' FOR UPDATE",Long.class,parent));
            if(!existing.isEmpty() && !existing.equals(children))throw new IllegalArgumentException("Existing meter membership differs; no overwrite");
            for(Long child:children)
            {
                try{jdbc.update("INSERT INTO pv_asset_relation(parent_asset_id,child_asset_id,relation_kind,source_batch_id) VALUES(?,?,'METER_SUM',?)",parent,child,task.get("batch_id"));}
                catch(DuplicateKeyException duplicate){} // Existing identical membership retains its first source.
            }
        });
    }

    public void recordError(long executionId,String row,String code,String message)
    {
        transaction.executeWithoutResult(status->{running(executionId);error(executionId,row,code,message);jdbc.update("UPDATE pv_task_execution SET parsed_count=parsed_count+1,failed_count=failed_count+1,error_summary=? WHERE execution_id=?",clip(message,512),executionId);});
    }
    private Map<String,Object> running(long executionId)
    {
        var execution=jdbc.queryForMap("SELECT * FROM pv_task_execution WHERE execution_id=? FOR UPDATE",executionId);
        if(!"RUNNING".equals(execution.get("state")))throw new IllegalStateException("Execution is not running");
        return jdbc.queryForMap("SELECT * FROM pv_import_task WHERE task_id=? AND current_execution_id=? AND state='RUNNING'",execution.get("task_id"),executionId);
    }
    private void error(long execution,String row,String code,String message)
    {jdbc.update("INSERT INTO pv_import_error(execution_id,source_row_key,error_code,message) VALUES(?,?,?,?)",execution,clip(row,512),clip(code,64),clip(message,512));}
    private static String clip(String text,int length) {String value=Objects.toString(text,"");return value.substring(0,Math.min(value.length(),length));}
    private Long id(String sql,Object... values) {var rows=jdbc.queryForList(sql,Long.class,values);return rows.isEmpty()?null:rows.get(0);}
    private String validate(ParsedSample sample)
    {
        if(sample.assetCode()==null || sample.assetCode().length()>128 || sample.metricCode()==null || sample.metricCode().length()>64 || sample.sourceRowKey()==null || sample.sourceRowKey().isBlank() || sample.sourceRowKey().length()>512)return "来源位置或业务代码不合法";
        if(!NumericBounds.safe(sample.value()))return "数值为空，或精度/指数超出处理限制";
        if(sample.value().setScale(8,RoundingMode.HALF_UP).abs().compareTo(new BigDecimal("10000000000000000"))>=0)return "数值为空或超出存储范围";
        if(sample.unit()==null || sample.unit().isBlank() || sample.unit().length()>32)return "原始单位缺失或过长";
        if(sample.start()==null || sample.end()==null || sample.start().isBefore(Instant.parse("1900-01-01T00:00:00Z")) || sample.end().isAfter(Instant.parse("2200-01-01T00:00:00Z")) || sample.end().isBefore(sample.start()))return "时间范围不合法";
        if(!Set.of("POINT","INTERVAL","UNVERIFIED").contains(Objects.toString(sample.timeSemantics(),"")) || sample.timeSemantics().equals("POINT") && !sample.start().equals(sample.end()) || sample.timeSemantics().equals("INTERVAL") && !sample.end().isAfter(sample.start()))return "时间语义不合法";
        if(sample.granularityMinutes()<0 || sample.granularityMinutes()>1440)return "粒度不合法";
        return null;
    }
}
