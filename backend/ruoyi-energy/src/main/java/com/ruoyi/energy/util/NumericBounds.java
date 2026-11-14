package com.ruoyi.energy.util;
import java.math.BigDecimal;
/** Cheap representation limits must precede rescaling, multiplication and decimal rendering. */
public final class NumericBounds
{
    private NumericBounds() {}
    public static boolean safe(BigDecimal value)
    {return value!=null && value.precision()<=64 && Math.abs((long)value.scale())<=128;}
    public static BigDecimal parseText(String text)
    {
        if(text.length()>128)throw new IllegalArgumentException("Numeric text limit exceeded");
        BigDecimal value=new BigDecimal(text.replace(",",""));
        if(!safe(value))throw new IllegalArgumentException("Numeric representation limit exceeded");
        return value;
    }
}
