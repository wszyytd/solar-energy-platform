package com.ruoyi.energy.importing.controller;

import java.util.*;
import com.ruoyi.common.annotation.Log;
import com.ruoyi.common.core.controller.BaseController;
import com.ruoyi.common.core.domain.AjaxResult;
import com.ruoyi.common.core.page.TableDataInfo;
import com.ruoyi.common.enums.BusinessType;
import com.ruoyi.energy.importing.dto.ImportContext;
import com.ruoyi.energy.importing.parser.ParserRegistry;
import com.ruoyi.energy.importing.service.ImportTaskService;
import com.ruoyi.energy.task.TaskExecutionService;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.multipart.MultipartFile;

@RestController
@RequestMapping("/api/v1/energy/imports")
public class ImportController extends BaseController
{
    private final ImportTaskService imports;
    private final TaskExecutionService tasks;
    private final ParserRegistry registry;
    public ImportController(ImportTaskService imports,TaskExecutionService tasks,ParserRegistry registry) {this.imports=imports;this.tasks=tasks;this.registry=registry;}
    @PostMapping
    @PreAuthorize("@ss.hasPermi('energy:import:add')")
    @Log(title="能源文件导入",businessType=BusinessType.IMPORT,isSaveRequestData=false)
    public AjaxResult upload(@RequestPart MultipartFile file,@RequestParam String format,@RequestParam long serviceAreaId,
                             @RequestParam(required=false) Long assetId,@RequestParam String mappingVersion,@RequestParam(required=false) String sourceUnit)
    {return AjaxResult.success(imports.submit(file,format,new ImportContext(serviceAreaId,assetId,mappingVersion,sourceUnit),getUserId()));}
    @GetMapping("/formats")
    @PreAuthorize("@ss.hasPermi('energy:import:list')")
    public AjaxResult formats() {return AjaxResult.success(registry.formats());}
    @GetMapping
    @PreAuthorize("@ss.hasPermi('energy:import:list')")
    public TableDataInfo list(@RequestParam(defaultValue="1") int pageNum,@RequestParam(defaultValue="20") int pageSize) {return table(tasks.list(pageNum,pageSize));}
    @GetMapping("/{id}")
    @PreAuthorize("@ss.hasPermi('energy:import:list')")
    public AjaxResult detail(@PathVariable long id) {return AjaxResult.success(Map.of("task",tasks.require(id),"executions",tasks.executions(id)));}
    @GetMapping("/{id}/errors")
    @PreAuthorize("@ss.hasPermi('energy:import:list')")
    public TableDataInfo errors(@PathVariable long id,@RequestParam(required=false) Long executionId,@RequestParam(defaultValue="1") int pageNum,@RequestParam(defaultValue="20") int pageSize)
    {return table(tasks.errors(id,executionId,pageNum,pageSize));}
    @PostMapping("/{id}/retry")
    @PreAuthorize("@ss.hasPermi('energy:import:add')")
    @Log(title="能源导入重试",businessType=BusinessType.UPDATE)
    public AjaxResult retry(@PathVariable long id) {return AjaxResult.success(tasks.retry(id,getUserId()));}
    private TableDataInfo table(TaskExecutionService.Page page) {TableDataInfo result=new TableDataInfo(page.rows(),page.total());result.setCode(200);result.setMsg("查询成功");return result;}
}
