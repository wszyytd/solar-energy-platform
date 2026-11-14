package com.ruoyi.energy.importing.parser;

import java.io.*;
import java.util.zip.*;
import com.ruoyi.energy.importing.service.ImportFileStore;
import org.apache.poi.util.XMLHelper;
import org.apache.poi.xssf.usermodel.XSSFWorkbook;
import org.xml.sax.*;
import org.xml.sax.helpers.DefaultHandler;

/** Validate worksheet size before POI allocates its workbook object graph. */
final class WorkbookInput
{
    private WorkbookInput() {}
    static XSSFWorkbook open(InputStream source) throws Exception
    {
        byte[] bytes=source.readNBytes((int)ImportFileStore.MAX_BYTES+1);
        if(bytes.length==0 || bytes.length>ImportFileStore.MAX_BYTES)throw new IllegalArgumentException("Workbook size limit");
        long[] expanded={0};int[] cells={0},strings={0};int entries=0,sheets=0;boolean types=false,book=false;
        try(ZipInputStream zip=new ZipInputStream(new ByteArrayInputStream(bytes)))
        {
            ZipEntry entry;
            while((entry=zip.getNextEntry())!=null)
            {
                if(++entries>2048)throw new IllegalArgumentException("Workbook entry limit");
                String name=entry.getName();types|=name.equals("[Content_Types].xml");book|=name.equals("xl/workbook.xml");
                InputStream limited=new FilterInputStream(zip)
                {
                    private void count(int n) throws IOException {if(n>0 && (expanded[0]+=n)>128L*1024*1024)throw new IOException("Workbook expansion limit");}
                    @Override public int read() throws IOException {int n=in.read();if(n>=0)count(1);return n;}
                    @Override public int read(byte[] b,int off,int len) throws IOException {int n=in.read(b,off,len);count(n);return n;}
                    @Override public void close() {}
                };
                boolean worksheet=name.startsWith("xl/worksheets/") && name.endsWith(".xml");
                if(worksheet && ++sheets>32)throw new IllegalArgumentException("Workbook sheet limit");
                if(worksheet || name.equals("xl/sharedStrings.xml"))
                {
                    XMLReader parser=XMLHelper.newXMLReader();parser.setFeature("http://apache.org/xml/features/disallow-doctype-decl",true);
                    parser.setContentHandler(new DefaultHandler()
                    {
                        int rows;
                        @Override public void startElement(String uri,String local,String qName,Attributes attributes) throws SAXException
                        {
                            if(local.equals("row") && ++rows>20000 || local.equals("c") && ++cells[0]>250000 || local.equals("si") && ++strings[0]>250000)throw new SAXException("Workbook row/cell/string limit");
                        }
                    });
                    parser.parse(new InputSource(limited));
                }
                byte[] block=new byte[8192];while(limited.read(block)!=-1){}
            }
        }
        if(!types || !book || sheets==0)throw new IllegalArgumentException("XLSX workbook required");
        return new XSSFWorkbook(new ByteArrayInputStream(bytes));
    }
}
