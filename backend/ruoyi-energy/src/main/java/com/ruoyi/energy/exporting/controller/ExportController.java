package com.ruoyi.energy.exporting.controller;

import java.util.Map;
import com.ruoyi.common.annotation.Log;
import com.ruoyi.common.core.controller.BaseController;
import com.ruoyi.common.core.domain.AjaxResult;
import com.ruoyi.common.enums.BusinessType;
import com.ruoyi.common.utils.SecurityUtils;
import com.ruoyi.energy.exporting.service.ExportTaskService;
import com.ruoyi.energy.telemetry.dto.TelemetryQuery;
import org.springframework.core.io.*;
import org.springframework.http.*;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/v1/energy/exports")
public class ExportController extends BaseController
{
    private final ExportTaskService tasks;
    public ExportController(ExportTaskService tasks){this.tasks=tasks;}
    @PostMapping
    @PreAuthorize("@ss.hasPermi('energy:export:add')")
    @Log(title="能源数据导出申请",businessType=BusinessType.EXPORT)
    public AjaxResult submit(@RequestBody TelemetryQuery query){return AjaxResult.success(tasks.submit(query,getUserId()));}
    @GetMapping("/{id}")
    @PreAuthorize("@ss.hasPermi('energy:export:list')")
    public AjaxResult detail(@PathVariable long id)
    {long user=getUserId();boolean admin=SecurityUtils.isAdmin(user);return AjaxResult.success(Map.of("task",tasks.requireOwned(id,user,admin),"executions",tasks.executions(id,user,admin)));}
    @PostMapping("/{id}/retry")
    @PreAuthorize("@ss.hasPermi('energy:export:add')")
    @Log(title="能源数据导出重试",businessType=BusinessType.EXPORT)
    public AjaxResult retry(@PathVariable long id){long user=getUserId();return AjaxResult.success(tasks.retry(id,user,SecurityUtils.isAdmin(user)));}
    @GetMapping("/{id}/download")
    @PreAuthorize("@ss.hasPermi('energy:export:download')")
    public ResponseEntity<Resource> download(@PathVariable long id)
    {
        long user=getUserId();var file=tasks.download(id,user,SecurityUtils.isAdmin(user));
        return ResponseEntity.ok().contentType(MediaType.parseMediaType("text/csv;charset=UTF-8")).contentLength(file.bytes())
            .header(HttpHeaders.CONTENT_DISPOSITION,ContentDisposition.attachment().filename(file.filename()).build().toString())
            .header(HttpHeaders.CACHE_CONTROL,"no-store").body(new FileSystemResource(file.path()));
    }
}
