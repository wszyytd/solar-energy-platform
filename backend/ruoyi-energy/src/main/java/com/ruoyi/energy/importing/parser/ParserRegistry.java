package com.ruoyi.energy.importing.parser;

import java.util.*;
import com.ruoyi.common.exception.ServiceException;
import org.springframework.stereotype.Component;

@Component
public class ParserRegistry
{
    private final Map<String,TelemetryParser> parsers=new LinkedHashMap<>();
    public ParserRegistry(List<TelemetryParser> implementations)
    {
        for(var parser:implementations)if(parsers.putIfAbsent(parser.format(),parser)!=null)throw new IllegalStateException("Duplicate import format");
    }
    public TelemetryParser require(String format,String mapping)
    {
        var parser=parsers.get(format);
        if(parser==null || !parser.supports(mapping))throw new ServiceException("导入格式或映射版本暂不支持",400);
        return parser;
    }
    public Set<String> formats() {return Collections.unmodifiableSet(parsers.keySet());}
}
