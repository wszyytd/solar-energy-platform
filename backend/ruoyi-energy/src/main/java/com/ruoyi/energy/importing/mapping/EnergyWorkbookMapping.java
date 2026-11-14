package com.ruoyi.energy.importing.mapping;

import java.time.*;
import java.time.format.*;
import java.util.*;
import java.util.regex.*;
import org.apache.poi.ss.usermodel.*;

public final class EnergyWorkbookMapping
{
    private EnergyWorkbookMapping() {}
    public static final String VERSION="energy-hourly-v1";
    public record Column(int index,String assetCode) {}
    public record Bounds(Instant start,Instant end) {}
    public static List<Column> header(Row row)
    {
        if(row==null || !PvWorkbookMapping.text(row.getCell(0)).equals("日期") || !PvWorkbookMapping.text(row.getCell(1)).equals("小时") || row.getLastCellNum()>103)throw new IllegalArgumentException("Energy date/hour headers required");
        List<Column> columns=new ArrayList<>();Set<String> names=new HashSet<>();boolean total=false;
        for(int c=2;c<row.getLastCellNum();c++)
        {
            String text=PvWorkbookMapping.text(row.getCell(c));String asset;
            if(text.equals("合计")){asset="ENERGY_TOTAL";total=true;}
            else
            {
                Matcher match=Pattern.compile("^(.+)\\(kWh\\)$").matcher(text);
                if(!match.matches())throw new IllegalArgumentException("Explicit kWh meter header required");asset=match.group(1).strip();
                if(asset.equals("ENERGY_TOTAL"))throw new IllegalArgumentException("Reserved total asset code");
            }
            if(asset.isBlank() || asset.length()>128 || !names.add(asset))throw new IllegalArgumentException("Invalid or duplicate energy meter");
            columns.add(new Column(c,asset));
        }
        if(!total || columns.size()<2)throw new IllegalArgumentException("Total plus at least one meter required");
        return columns;
    }
    public static Bounds bounds(Row row,boolean epoch1904)
    {
        LocalDate day=PvWorkbookMapping.type(row.getCell(0))==CellType.NUMERIC?PvWorkbookMapping.day(row.getCell(0),epoch1904):LocalDate.parse(PvWorkbookMapping.text(row.getCell(0)),DateTimeFormatter.ofPattern("uuuu.MM.dd").withResolverStyle(ResolverStyle.STRICT));
        String label=PvWorkbookMapping.text(row.getCell(1));
        if(!label.matches("\\d{2}:\\d{2}-\\d{2}:\\d{2}"))throw new IllegalArgumentException("Hourly interval required");
        String[] parts=label.split("-");LocalDateTime start=day.atTime(LocalTime.parse(parts[0]));LocalDateTime end;
        if(parts[1].equals("24:00"))end=day.plusDays(1).atStartOfDay();
        else {end=day.atTime(LocalTime.parse(parts[1]));if(parts[1].equals("00:00") && start.getHour()==23)end=end.plusDays(1);}
        if(!Duration.between(start,end).equals(Duration.ofHours(1)))throw new IllegalArgumentException("Only explicitly hourly energy supported");
        return new Bounds(start.atZone(PvWorkbookMapping.SOURCE_ZONE).toInstant(),end.atZone(PvWorkbookMapping.SOURCE_ZONE).toInstant());
    }
}
