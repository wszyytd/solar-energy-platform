package com.ruoyi.energy.migration;

import java.nio.file.*;
import java.util.*;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.springframework.jdbc.datasource.DriverManagerDataSource;

/** Standalone operator main: no web server, Quartz startup or user-supplied HTTP path. */
public final class LegacyMigrationCli
{
    private LegacyMigrationCli() { }
    public static void main(String[] args) throws Exception
    {
        Map<String,String> options=new HashMap<>();
        for(int i=0;i<args.length;i++)
        {
            if(args[i].equals("--apply")){options.put("apply","true");continue;}
            if(i+1>=args.length || !args[i].startsWith("--"))throw new IllegalArgumentException("Expected --source, --archive, --report and optional --apply");
            options.put(args[i].substring(2),args[++i]);
        }
        String url=required("ENERGY_DB_URL");
        if(!url.matches("jdbc:mysql://(localhost|127\\.0\\.0\\.1):[0-9]+/[A-Za-z0-9_-]+(\\?.*)?"))throw new IllegalArgumentException("Migration CLI accepts only a local MySQL schema");
        DriverManagerDataSource dataSource=new DriverManagerDataSource(url,required("ENERGY_DB_USERNAME"),required("ENERGY_DB_PASSWORD"));
        LegacyMigrationReport report=new LegacyTelemetryMigrator(dataSource,Path.of(Objects.requireNonNull(options.get("archive")))).migrate(Path.of(Objects.requireNonNull(options.get("source"))),!options.containsKey("apply"));
        ObjectMapper json=new ObjectMapper();
        Path reportFile=Path.of(Objects.requireNonNull(options.get("report")));Files.createDirectories(reportFile.toAbsolutePath().getParent());
        Files.writeString(reportFile,json.writerWithDefaultPrettyPrinter().writeValueAsString(report),StandardOpenOption.CREATE_NEW);
        System.out.println(json.writeValueAsString(Map.of("status",report.status(),"dryRun",report.dryRun(),"sourceRows",report.sourceRows(),"plannedNewRows",report.plannedNewRows(),"insertedRows",report.insertedRows(),"duplicates",report.duplicateRows(),"conflicts",report.conflictRows(),"report",reportFile.toAbsolutePath().toString())));
        if(report.conflictRows()>0)System.exit(2);
    }
    private static String required(String key)
    {String value=System.getenv(key);if(value==null || value.isBlank())throw new IllegalArgumentException("Missing environment variable: "+key);return value;}
}
