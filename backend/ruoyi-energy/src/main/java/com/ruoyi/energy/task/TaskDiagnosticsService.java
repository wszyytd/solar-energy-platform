package com.ruoyi.energy.task;

import java.util.*;
import javax.sql.DataSource;
import com.ruoyi.common.exception.ServiceException;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;

@Service
public class TaskDiagnosticsService
{
    private final JdbcTemplate jdbc;
    private final PersistentTaskWorker worker;
    public TaskDiagnosticsService(DataSource source,PersistentTaskWorker worker)
    {jdbc=new JdbcTemplate(source);jdbc.setQueryTimeout(2);this.worker=worker;}
    public Map<String,Object> snapshot()
    {
        try
        {
            return Map.of("executor",worker.status(),
                "imports",Map.of("capacity",64,"counts",counts("pv_import_task"),"recentExecutions",jdbc.queryForList("SELECT execution_id AS executionId,task_id AS taskId,state,parsed_count AS parsedCount,raw_inserted AS rawInserted,standard_inserted AS standardInserted,duplicate_count AS duplicateCount,conflict_count AS conflictCount,failed_count AS failedCount FROM pv_task_execution ORDER BY execution_id DESC LIMIT 10")),
                "exports",Map.of("capacity",32,"counts",counts("pv_export_task"),"recentExecutions",jdbc.queryForList("SELECT execution_id AS executionId,task_id AS taskId,state,row_count AS rowCount,error_code AS errorCode FROM pv_export_execution ORDER BY execution_id DESC LIMIT 10")));
        }
        catch(RuntimeException unavailable){throw new ServiceException("任务诊断暂不可用，请检查依赖和运行日志",503);}
    }
    private Map<String,Long> counts(String table)
    {
        Map<String,Long> result=new LinkedHashMap<>();
        for(String state:List.of("QUEUED","RUNNING","SUCCESS","PARTIAL","FAILED","INTERRUPTED"))result.put(state,0L);
        // Identifiers are fixed private call sites; no user input participates in SQL text.
        jdbc.query("SELECT state,COUNT(*) AS n FROM "+table+" GROUP BY state",r->{result.put(r.getString("state"),r.getLong("n"));});
        return result;
    }
}
