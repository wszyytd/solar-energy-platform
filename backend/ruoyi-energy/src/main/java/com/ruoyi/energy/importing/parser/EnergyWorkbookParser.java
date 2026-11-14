package com.ruoyi.energy.importing.parser;
import java.io.InputStream;
import java.util.*;
import com.ruoyi.energy.importing.dto.*;
import com.ruoyi.energy.importing.mapping.*;
import org.apache.poi.ss.usermodel.*;
import org.apache.poi.ss.util.CellReference;
import org.springframework.stereotype.Component;
@Component
public class EnergyWorkbookParser implements TelemetryParser
{
    public String format(){return "ENERGY_WORKBOOK";}
    public String extension(){return "xlsx";}
    public boolean supports(String version){return EnergyWorkbookMapping.VERSION.equals(version);}
    public void parse(InputStream input,ImportContext context,SampleConsumer sink) throws Exception
    {
        if(!supports(context.mappingVersion()) || context.sourceUnit()!=null && !context.sourceUnit().equals("kWh"))throw new IllegalArgumentException("Unsupported energy mapping or unit");
        try(var book=WorkbookInput.open(input))
        {
            Map<Sheet,List<EnergyWorkbookMapping.Column>> mappings=new LinkedHashMap<>();
            for(Sheet sheet:book)
            {
                if(sheet.getLastRowNum()>20000)throw new IllegalArgumentException("Energy row limit");
                mappings.put(sheet,EnergyWorkbookMapping.header(sheet.getRow(0)));
            }
            for(var entry:mappings.entrySet())
            {
                Sheet sheet=entry.getKey();var columns=entry.getValue();
                sink.relation("ENERGY_TOTAL",columns.stream().map(EnergyWorkbookMapping.Column::assetCode).filter(a->!a.equals("ENERGY_TOTAL")).toList());
                for(int r=1;r<=sheet.getLastRowNum();r++)
                {
                    Row row=sheet.getRow(r);if(row==null)continue;String date=PvWorkbookMapping.text(row.getCell(0));
                    if(date.equals("合计") || date.equals("总计") || date.isBlank() && row.getPhysicalNumberOfCells()<=1)continue;
                    EnergyWorkbookMapping.Bounds bounds;
                    try{bounds=EnergyWorkbookMapping.bounds(row,book.isDate1904());}
                    catch(RuntimeException invalid){sink.error(sheet.getSheetName()+"!A"+(r+1),"BAD_INTERVAL","日期或小时区间不合法，支持跨午夜的一小时间隔");continue;}
                    for(var column:columns)
                    {
                        String position=sheet.getSheetName()+"!"+CellReference.convertNumToColString(column.index())+(r+1);java.math.BigDecimal value;
                        try{value=PvWorkbookMapping.number(row.getCell(column.index()));}
                        catch(RuntimeException invalid){sink.error(position,"BAD_VALUE","区间电量无法解析");continue;}
                        if(value==null){sink.error(position,"MISSING_VALUE","缺失电量未补零，来源合计不用于补值");continue;}
                        if(value.signum()<0){sink.error(position,"NEGATIVE_ENERGY","负消费电量需要单独来源规则，未当作正向用电量");continue;}
                        sink.sample(new ParsedSample(column.assetCode(),"ENERGY_CONSUMPTION_KWH",position,bounds.start(),bounds.end(),value,"kWh","INTERVAL",60,true));
                    }
                }
            }
        }
    }
}
