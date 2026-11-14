package com.ruoyi.energy.importing.service;

import javax.sql.DataSource;
import com.ruoyi.common.exception.ServiceException;
import com.ruoyi.energy.importing.dto.ImportContext;
import com.ruoyi.energy.importing.parser.ParserRegistry;
import com.ruoyi.energy.task.TaskExecutionService;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.web.multipart.MultipartFile;

@Service
public class ImportTaskService
{
    private final ImportFileStore files;
    private final ParserRegistry registry;
    private final TaskExecutionService tasks;
    private final JdbcTemplate jdbc;
    public ImportTaskService(ImportFileStore files,ParserRegistry registry,TaskExecutionService tasks,DataSource source)
    {this.files=files;this.registry=registry;this.tasks=tasks;jdbc=new JdbcTemplate(source);}
    public TaskExecutionService.Submission submit(MultipartFile file,String format,ImportContext context,long user)
    {
        var parser=registry.require(format,context.mappingVersion());
        try{parser.validateContext(context);}
        catch(IllegalArgumentException invalid){throw new ServiceException("导入目标或来源参数不合法",400);}
        if(context.serviceAreaId()<1 || jdbc.queryForObject("SELECT COUNT(*) FROM pv_service_area WHERE service_area_id=?",Integer.class,context.serviceAreaId())!=1)throw new ServiceException("服务区不存在",404);
        if(context.assetId()!=null && jdbc.queryForObject("SELECT COUNT(*) FROM pv_asset WHERE asset_id=? AND service_area_id=?",Integer.class,context.assetId(),context.serviceAreaId())!=1)throw new ServiceException("目标资产不属于该服务区",400);
        if(context.sourceUnit()!=null && !java.util.Set.of("W","kW","kWh","Hz","V","A").contains(context.sourceUnit()))throw new ServiceException("来源单位不支持",400);
        var stored=files.save(file,parser.extension());
        try
        {
            var submitted=tasks.submit(stored,format,context,user);
            if(submitted.duplicate())files.discard(stored);
            return submitted;
        }
        catch(RuntimeException error){files.discard(stored);throw error;}
    }
}
