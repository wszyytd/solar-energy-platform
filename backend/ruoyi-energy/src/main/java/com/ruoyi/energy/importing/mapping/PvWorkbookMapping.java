package com.ruoyi.energy.importing.mapping;

import java.math.BigDecimal;
import com.ruoyi.energy.util.NumericBounds;
import java.time.*;
import java.util.*;
import org.apache.poi.ss.usermodel.*;
import org.apache.poi.xssf.usermodel.XSSFCell;

/** Hour labels establish coverage, but the supplied files establish neither power unit nor averaging semantics. */
public final class PvWorkbookMapping
{
    private PvWorkbookMapping() {}
    public static final String VERSION="pv-hourly-v1";
    public static final ZoneId SOURCE_ZONE=ZoneId.of("Asia/Shanghai");
    public static CellType type(Cell cell) {return cell==null?CellType.BLANK:cell.getCellType()==CellType.FORMULA?cell.getCachedFormulaResultType():cell.getCellType();}
    public static String text(Cell cell)
    {
        return switch(type(cell))
        {
            case STRING -> cell.getStringCellValue().strip();
            case NUMERIC -> cell instanceof XSSFCell x?x.getRawValue():Double.toString(cell.getNumericCellValue());
            case BLANK -> "";
            default -> "#INVALID";
        };
    }
    public static BigDecimal number(Cell cell)
    {
        String value=text(cell);if(value.isBlank() || Set.of("-","--","null","NULL","None").contains(value))return null;
        return NumericBounds.parseText(value);
    }
    public static LocalDate day(Cell cell,boolean date1904)
    {
        if(type(cell)==CellType.NUMERIC)
        {
            double serial=cell.getNumericCellValue();
            if(!Double.isFinite(serial) || serial<1 || serial!=Math.floor(serial))throw new IllegalArgumentException("Day serial required");
            return DateUtil.getLocalDateTime(serial,date1904).toLocalDate();
        }
        return LocalDate.parse(text(cell));
    }
    public static void header(Row row)
    {
        if(row==null || !text(row.getCell(0)).equalsIgnoreCase("date"))throw new IllegalArgumentException("PV date header required");
        for(int hour=0;hour<24;hour++)
        {
            Cell cell=row.getCell(hour+1);boolean valid;
            if(type(cell)==CellType.NUMERIC)valid=Math.abs(cell.getNumericCellValue()*24-hour)<1e-8;
            else valid=text(cell).equals(String.format(Locale.ROOT,"%02d:00",hour));
            if(!valid)throw new IllegalArgumentException("PV 24 ordered hour headers required");
        }
        for(int c=25;c<row.getLastCellNum();c++)if(!text(row.getCell(c)).isBlank() && !Set.of("total","合计").contains(text(row.getCell(c)).toLowerCase(Locale.ROOT)))throw new IllegalArgumentException("Unexpected PV column");
    }
}
