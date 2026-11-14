package com.ruoyi.energy.health;

import java.util.*;
import javax.sql.DataSource;
import com.ruoyi.energy.task.PersistentTaskWorker;
import org.springframework.data.redis.connection.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;

@Service
public class EnergyReadinessService
{
    private static final Set<String> REQUIRED=Set.of("V001","V002","V003","V004","V005","V006","V007");
    private final JdbcTemplate jdbc;
    private final RedisConnectionFactory redis;
    private final PersistentTaskWorker worker;
    public EnergyReadinessService(DataSource source,RedisConnectionFactory redis,PersistentTaskWorker worker)
    {jdbc=new JdbcTemplate(source);jdbc.setQueryTimeout(2);this.redis=redis;this.worker=worker;}
    public Map<String,Object> check()
    {
        Map<String,String> components=new LinkedHashMap<>();boolean database=false,schema=false,cache=false;
        try{database=Integer.valueOf(1).equals(jdbc.queryForObject("SELECT 1",Integer.class));}catch(RuntimeException unavailable){}
        components.put("mysql",database?"UP":"DOWN");
        if(database)
        {
            try{schema=new HashSet<>(jdbc.queryForList("SELECT version FROM pv_schema_version",String.class)).containsAll(REQUIRED);}catch(RuntimeException unavailable){}
        }
        components.put("schema",schema?"UP":database?"MISSING":"DOWN");
        try(RedisConnection connection=redis.getConnection()){cache="PONG".equals(connection.ping());}catch(RuntimeException unavailable){}
        components.put("redis",cache?"UP":"DOWN");
        String executor=worker.status();components.put("executor",executor);
        boolean data=database && schema && cache,ready=data && executor.equals("UP");
        return Map.of("ready",ready,"status",ready?"READY":"NOT_READY","components",components,"dataQueries",data?"AVAILABLE":"UNAVAILABLE","prediction","NOT_DELIVERED");
    }
}
