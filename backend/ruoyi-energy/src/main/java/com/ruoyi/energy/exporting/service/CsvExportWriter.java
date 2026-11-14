package com.ruoyi.energy.exporting.service;
import java.io.*;
import java.util.List;
public class CsvExportWriter
{
    public void header(Writer out) throws IOException
    {
        out.write('\uFEFF');
        row(out,List.of("asset_code","metric_code","start_utc","end_utc","value","unit","quality","time_semantics",
            "source_batch_id","source_row_key","normalization_version","normalization_execution_id"));
    }
    public void row(Writer out,List<?> cells) throws IOException
    {
        for(int index=0;index<cells.size();index++)
        {
            if(index>0)out.write(',');
            Object value=cells.get(index);
            if(value==null)continue;
            if(value instanceof java.math.BigDecimal decimal){out.write(decimal.toPlainString());continue;}
            if(value instanceof Number){out.write(value.toString());continue;}
            String text=value.toString();
            if(formula(text))text="'"+text;
            out.write('"');out.write(text.replace("\"","\"\""));out.write('"');
        }
        out.write("\r\n");
    }
    private boolean formula(String text)
    {
        for(int offset=0;offset<text.length();)
        {
            int c=text.codePointAt(offset);offset+=Character.charCount(c);
            if(c=='\t' || c=='\r' || c=='\n')return true;
            if(Character.isWhitespace(c) || Character.isSpaceChar(c) || Character.getType(c)==Character.FORMAT)continue;
            return c=='=' || c=='+' || c=='-' || c=='@';
        }
        return false;
    }
}
