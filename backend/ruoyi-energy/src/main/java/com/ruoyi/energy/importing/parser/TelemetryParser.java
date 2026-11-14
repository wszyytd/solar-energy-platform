package com.ruoyi.energy.importing.parser;

import java.io.InputStream;
import com.ruoyi.energy.importing.dto.*;

public interface TelemetryParser
{
    String format();
    String extension();
    boolean supports(String mappingVersion);
    default void validateContext(ImportContext context) {}
    void parse(InputStream input,ImportContext context,SampleConsumer sink) throws Exception;

    interface SampleConsumer
    {
        void sample(ParsedSample sample);
        void error(String sourceRowKey,String code,String message);
        default void relation(String parentAssetCode,java.util.List<String> childAssetCodes) {throw new UnsupportedOperationException("Aggregation sink not configured");}
    }
}
