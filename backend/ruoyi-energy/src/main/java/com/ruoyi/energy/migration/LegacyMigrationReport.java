package com.ruoyi.energy.migration;
import java.util.*;
public record LegacyMigrationReport(
    String status, boolean dryRun, String sourceHash, String sourceTimezone,
    int sourceAreas,int sourceAssets,int sourceMetrics,int sourceBatches,long sourceRows,
    long plannedNewRows,long insertedRows,long duplicateRows,long conflictRows,
    Map<String,Map<Long,Long>> idMapping,List<Long> conflictSourceIds,String archivePath) { }
