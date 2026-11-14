package com.ruoyi.energy.importing.parser;

import java.io.InputStream;
import java.time.*;
import java.util.*;
import com.ruoyi.energy.importing.dto.*;
import com.ruoyi.energy.importing.mapping.PvWorkbookMapping;
import org.apache.poi.ss.usermodel.*;
import org.apache.poi.ss.util.CellReference;
import org.springframework.stereotype.Component;

@Component
public class PvWorkbookParser implements TelemetryParser
{
    public String format(){return "PV_WORKBOOK";}
    public String extension(){return "xlsx";}
    public boolean supports(String mapping){return PvWorkbookMapping.VERSION.equals(mapping);}
    public void parse(InputStream input,ImportContext context,SampleConsumer sink) throws Exception
    {
        if(!supports(context.mappingVersion()) || context.sourceUnit()!=null && !Set.of("W","kW").contains(context.sourceUnit()))throw new IllegalArgumentException("Unsupported PV mapping or unit");
        String unit=context.sourceUnit()==null?"UNSPECIFIED":context.sourceUnit();
        try(var book=WorkbookInput.open(input))
        {
            // Validate every sheet before emitting any rows from the file.
            for(Sheet sheet:book)
            {
                if(sheet.getLastRowNum()>20000 || sheet.getSheetName().isBlank() || sheet.getSheetName().length()>128)throw new IllegalArgumentException("PV sheet limits");
                PvWorkbookMapping.header(sheet.getRow(0));
            }
            for(Sheet sheet:book)
            {
                String asset=sheet.getSheetName().strip();
                for(int r=1;r<=sheet.getLastRowNum();r++)
                {
                    Row row=sheet.getRow(r);if(row==null)continue;
                    String date=PvWorkbookMapping.text(row.getCell(0));
                    if(date.isBlank() && row.getPhysicalNumberOfCells()<=1 || Set.of("合计","total").contains(date.toLowerCase(Locale.ROOT)))continue;
                    LocalDate day;
                    try{day=PvWorkbookMapping.day(row.getCell(0),book.isDate1904());}
                    catch(RuntimeException error){sink.error(asset+"!A"+(r+1),"BAD_DATE","日期须为Excel整日序号或ISO日期");continue;}
                    for(int hour=0;hour<24;hour++)
                    {
                        String position=asset+"!"+CellReference.convertNumToColString(hour+1)+(r+1);
                        java.math.BigDecimal value;
                        try{value=PvWorkbookMapping.number(row.getCell(hour+1));}
                        catch(RuntimeException error){sink.error(position,"BAD_VALUE","数值无法解析");continue;}
                        if(value==null){sink.error(position,"MISSING_VALUE","空白或缺失值未补零");continue;}
                        Instant start=day.atTime(hour,0).atZone(PvWorkbookMapping.SOURCE_ZONE).toInstant();
                        sink.sample(new ParsedSample(asset,"PV_ACTIVE_POWER_W",position,start,start.plusSeconds(3600),value,unit,"UNVERIFIED",60,false));
                    }
                }
            }
        }
    }
}
