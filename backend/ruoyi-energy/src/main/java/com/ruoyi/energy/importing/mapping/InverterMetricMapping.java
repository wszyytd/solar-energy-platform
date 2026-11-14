package com.ruoyi.energy.importing.mapping;

import java.util.*;

public final class InverterMetricMapping
{
    private InverterMetricMapping() {}
    public record Signal(int id,String label,String metric,String unit) {}
    private static final List<Signal> SIGNALS=List.of(
        new Signal(39,"输出总功率","PV_ACTIVE_POWER_W","W"),new Signal(59,"频率","GRID_FREQUENCY_HZ","Hz"),
        new Signal(61,"交流电压L1","AC_VOLTAGE_L1_V","V"),new Signal(62,"交流电压L2","AC_VOLTAGE_L2_V","V"),new Signal(63,"交流电压L3","AC_VOLTAGE_L3_V","V"),
        new Signal(64,"交流电流L1","AC_CURRENT_L1_A","A"),new Signal(65,"交流电流L2","AC_CURRENT_L2_A","A"),new Signal(66,"交流电流L3","AC_CURRENT_L3_A","A"));
    public static Optional<Signal> find(int id,String label) {return SIGNALS.stream().filter(s->s.id()==id && s.label().equals(label)).findFirst();}
}
