package com.ruoyi.energy.migration;

import java.math.*;
import java.nio.file.*;
import java.sql.*;
import java.time.LocalDateTime;
import java.util.*;
import javax.sql.DataSource;
import org.springframework.jdbc.core.*;
import org.springframework.jdbc.datasource.SingleConnectionDataSource;
import org.springframework.jdbc.support.GeneratedKeyHolder;

/** One atomic baseline migration; all raw facts retain a content-addressed source. */
public final class LegacyTelemetryMigrator
{
    private final DataSource target;
    private final Path archive;
    public LegacyTelemetryMigrator(DataSource target,Path archive) {this.target=target;this.archive=archive;}

    public LegacyMigrationReport migrate(Path source,boolean dryRun) throws Exception
    {
        String hash=LegacySourceReader.fingerprint(source),origin=LegacySourceReader.origin(hash);
        String archivePath=hash+"/source.sqlite";
        try(Connection input=LegacySourceReader.openReadOnly(source);Connection output=target.getConnection())
        {
            output.setAutoCommit(false);
            JdbcTemplate src=new JdbcTemplate(new SingleConnectionDataSource(input,true));
            JdbcTemplate dst=new JdbcTemplate(new SingleConnectionDataSource(output,true));
            try
            {
                List<Map<String,Object>> areas=src.queryForList("SELECT * FROM service_area ORDER BY service_area_id");
                List<Map<String,Object>> assets=src.queryForList("SELECT * FROM asset ORDER BY asset_id");
                List<Map<String,Object>> metrics=src.queryForList("SELECT * FROM metric_definition ORDER BY metric_id");
                List<Map<String,Object>> batches=src.queryForList("SELECT * FROM data_batch ORDER BY batch_id");
                long sourceCount=src.queryForObject("SELECT COUNT(*) FROM telemetry_value",Long.class);
                if(!dryRun) archiveSource(source,hash);
                Map<Long,Long> areaIds=new LinkedHashMap<>(),assetIds=new LinkedHashMap<>(),metricIds=new LinkedHashMap<>(),batchIds=new LinkedHashMap<>();
                Map<Long,String> units=new HashMap<>();
                for(var row:areas)
                {
                    long old=id(row,"service_area_id");
                    Long existing=oneId(dst,"SELECT service_area_id FROM pv_service_area WHERE area_code=?",row.get("area_code"));
                    long mapped=existing!=null?existing:dryRun?-old:insert(dst,"INSERT INTO pv_service_area(area_code,area_name,location_name) VALUES(?,?,?)",row.get("area_code"),row.get("area_name"),row.get("location_name"));
                    areaIds.put(old,mapped);mapping(dst,dryRun,hash,"AREA",old,mapped);
                }
                for(var row:assets)
                {
                    long old=id(row,"asset_id"),area=required(areaIds,id(row,"service_area_id"));
                    List<Map<String,Object>> found=dst.queryForList("SELECT asset_id,service_area_id,asset_type FROM pv_asset WHERE asset_code=?",row.get("asset_code"));
                    long mapped;
                    if(!found.isEmpty())
                    {
                        var current=found.get(0);
                        if(id(current,"service_area_id")!=area || !Objects.toString(current.get("asset_type")).equalsIgnoreCase(Objects.toString(row.get("asset_type"))))throw new IllegalStateException("Legacy asset code conflicts with an existing asset");
                        mapped=id(current,"asset_id");
                    }
                    else mapped=dryRun?-old:insert(dst,"INSERT INTO pv_asset(service_area_id,asset_code,asset_name,asset_type,status) VALUES(?,?,?,?,?)",area,row.get("asset_code"),row.get("asset_name"),row.get("asset_type"),row.get("status_name"));
                    assetIds.put(old,mapped);mapping(dst,dryRun,hash,"ASSET",old,mapped);
                }
                for(var row:metrics)
                {
                    long old=id(row,"metric_id");String code=Objects.toString(row.get("metric_code")),unit=Objects.toString(row.get("unit_name"));
                    if(!Set.of("PV_ACTIVE_POWER_W","ENERGY_CONSUMPTION_KWH","FORECAST_POWER_W").contains(code))throw new IllegalStateException("Unknown legacy metric requires an explicit mapping");
                    Long existing=oneId(dst,"SELECT metric_id FROM pv_metric WHERE metric_code=?",code);
                    boolean energy=code.equals("ENERGY_CONSUMPTION_KWH");
                    long mapped=existing!=null?existing:dryRun?-old:insert(dst,"INSERT INTO pv_metric(metric_code,metric_name,unit_name,time_semantics,aggregation_rule) VALUES(?,?,?,?,?)",code,row.get("metric_name"),unit,energy?"INTERVAL":"POINT",energy?"SUM":"NONE");
                    metricIds.put(old,mapped);units.put(old,unit);mapping(dst,dryRun,hash,"METRIC",old,mapped);
                }
                for(var row:batches)
                {
                    long old=id(row,"batch_id");
                    Long existing=oneId(dst,"SELECT batch_id FROM pv_source_batch WHERE source_system=? AND legacy_batch_id=?",origin,old);
                    long mapped=existing!=null?existing:dryRun?-old:insert(dst,"INSERT INTO pv_source_batch(source_system,legacy_batch_id,source_filename,source_type,mapping_version,imported_at,status,source_timezone,legacy_source_hash,source_archive_path) VALUES(?,?,?,?,?,?,?,?,?,?)",origin,old,row.get("source_file"),"LEGACY_SQLITE/"+row.get("source_type"),"legacy-shanghai-v1",LegacySourceReader.utc(Objects.toString(row.get("imported_at"))),"MIGRATED","Asia/Shanghai",hash,archivePath);
                    if(existing!=null && !hash.equals(dst.queryForObject("SELECT legacy_source_hash FROM pv_source_batch WHERE batch_id=?",String.class,mapped)))throw new IllegalStateException("Legacy source identity conflicts with an existing batch");
                    batchIds.put(old,mapped);mapping(dst,dryRun,hash,"BATCH",old,mapped);
                }
                Map<Long,Raw> previous=new HashMap<>();
                dst.query("SELECT legacy_id,asset_id,metric_id,batch_id,original_start,original_end,raw_value,original_unit,source_row_key,source_quality,source_granularity_minutes FROM pv_raw_telemetry WHERE source_system=?",(RowCallbackHandler)rs->previous.put(rs.getLong(1),Raw.target(rs)),origin);
                long[] counts=new long[4];List<Long> conflicts=new ArrayList<>();
                String sql="INSERT INTO pv_raw_telemetry(asset_id,metric_id,batch_id,source_system,legacy_id,source_row_key,original_start,original_end,raw_value,original_unit,time_semantics,source_quality,source_granularity_minutes) VALUES(?,?,?,?,?,?,?,?,?,?,'UNVERIFIED',?,?)";
                try(PreparedStatement write=output.prepareStatement(sql))
                {
                    src.query("SELECT * FROM telemetry_value ORDER BY telemetry_value_id",(RowCallbackHandler)rs->{
                        long old=rs.getLong("telemetry_value_id");
                        Raw raw=new Raw(old,required(assetIds,rs.getLong("asset_id")),required(metricIds,rs.getLong("metric_id")),required(batchIds,rs.getLong("batch_id")),LegacySourceReader.utc(rs.getString("interval_start")),LegacySourceReader.utc(rs.getString("interval_end")),decimal(rs.getBigDecimal("value_num")),units.get(rs.getLong("metric_id")),rs.getString("source_row_key"),rs.getString("quality_flag"),rs.getInt("granularity_minutes"));
                        Raw current=previous.get(old);
                        if(current!=null)
                        {
                            if(raw.same(current))counts[1]++;else {counts[2]++;if(conflicts.size()<20)conflicts.add(old);}
                            return;
                        }
                        counts[0]++;
                        if(!dryRun)
                        {
                            Object[] values={raw.asset,raw.metric,raw.batch,origin,old,raw.row,raw.start,raw.end,raw.value,raw.unit,raw.quality,raw.granularity};
                            bind(write,values);write.addBatch();counts[3]++;
                            if(counts[3]%500==0)write.executeBatch();
                        }
                    });
                    if(!dryRun && counts[3]%500!=0)write.executeBatch();
                }
                if(!hash.equals(LegacySourceReader.fingerprint(source)))throw new IllegalStateException("Legacy file changed while reading; migration rolled back");
                Map<String,Map<Long,Long>> ids=Map.of("areas",areaIds,"assets",assetIds,"metrics",metricIds,"batches",batchIds);
                if(dryRun)
                {
                    Map<String,Map<Long,Long>> existingIds=new HashMap<>();
                    ids.forEach((type,values)->{Map<Long,Long> found=new LinkedHashMap<>();values.forEach((old,mapped)->{if(mapped>0)found.put(old,mapped);});existingIds.put(type,found);});
                    ids=existingIds;
                }
                if(dryRun || counts[2]>0)output.rollback();
                else
                {
                    for(long batch:batchIds.values())dst.update("UPDATE pv_source_batch SET raw_count=(SELECT COUNT(*) FROM pv_raw_telemetry WHERE batch_id=?) WHERE batch_id=?",batch,batch);
                    output.commit();
                }
                return new LegacyMigrationReport(counts[2]>0?"CONFLICT":dryRun?"READY":"SUCCESS",dryRun,hash,"Asia/Shanghai",areas.size(),assets.size(),metrics.size(),batches.size(),sourceCount,counts[0],dryRun||counts[2]>0?0:counts[3],counts[1],counts[2],counts[2]>0?Map.of():ids,conflicts,dryRun?null:archivePath);
            }
            catch(Exception error) {output.rollback();throw error;}
        }
    }

    private void archiveSource(Path source,String hash) throws Exception
    {
        Path path=archive.resolve(hash).resolve("source.sqlite");Files.createDirectories(path.getParent());
        if(!Files.exists(path))Files.copy(source,path);
        if(!hash.equals(LegacySourceReader.fingerprint(path)))throw new IllegalStateException("Archived source hash mismatch; existing archive was not overwritten");
    }
    private static void mapping(JdbcTemplate dst,boolean dry,String hash,String type,long old,long target)
    {
        if(dry)return;
        Long existing=oneId(dst,"SELECT target_id FROM pv_legacy_id_map WHERE source_hash=? AND object_type=? AND source_id=?",hash,type,old);
        if(existing!=null && existing!=target)throw new IllegalStateException("Existing legacy ID mapping changed");
        if(existing==null)dst.update("INSERT INTO pv_legacy_id_map(source_hash,object_type,source_id,target_id) VALUES(?,?,?,?)",hash,type,old,target);
    }
    private static long id(Map<String,Object> row,String name) {return ((Number)row.get(name)).longValue();}
    private static long required(Map<Long,Long> ids,long old)
    {Long value=ids.get(old);if(value==null)throw new IllegalStateException("Missing legacy reference: "+old);return value;}
    private static Long oneId(JdbcTemplate jdbc,String sql,Object...args)
    {List<Long> ids=jdbc.queryForList(sql,Long.class,args);return ids.isEmpty()?null:ids.get(0);}
    private static long insert(JdbcTemplate jdbc,String sql,Object...args)
    {
        GeneratedKeyHolder keys=new GeneratedKeyHolder();jdbc.update(connection->{PreparedStatement statement=connection.prepareStatement(sql,Statement.RETURN_GENERATED_KEYS);bind(statement,args);return statement;},keys);
        return Objects.requireNonNull(keys.getKey()).longValue();
    }
    private static void bind(PreparedStatement statement,Object[] values) throws SQLException
    {for(int i=0;i<values.length;i++)statement.setObject(i+1,values[i]);}
    private static BigDecimal decimal(BigDecimal value)
    {
        if(value==null)throw new IllegalStateException("Null legacy numeric value");
        BigDecimal scaled=value.setScale(8,RoundingMode.HALF_UP);
        if(scaled.precision()-scaled.scale()>16)throw new IllegalStateException("Legacy value exceeds supported decimal range");
        return scaled;
    }
    private record Raw(long id,long asset,long metric,long batch,LocalDateTime start,LocalDateTime end,BigDecimal value,String unit,String row,String quality,int granularity)
    {
        static Raw target(ResultSet rs) throws SQLException
        {return new Raw(rs.getLong(1),rs.getLong(2),rs.getLong(3),rs.getLong(4),rs.getObject(5,LocalDateTime.class),rs.getObject(6,LocalDateTime.class),rs.getBigDecimal(7),rs.getString(8),rs.getString(9),rs.getString(10),rs.getInt(11));}
        boolean same(Raw other)
        {return asset==other.asset && metric==other.metric && batch==other.batch && start.equals(other.start) && end.equals(other.end) && value.compareTo(other.value)==0 && Objects.equals(unit,other.unit) && Objects.equals(row,other.row) && Objects.equals(quality,other.quality) && granularity==other.granularity;}
    }
}
