package com.ruoyi.energy.asset.controller;

import com.github.pagehelper.PageHelper;
import com.ruoyi.common.annotation.Log;
import com.ruoyi.common.core.controller.BaseController;
import com.ruoyi.common.core.domain.AjaxResult;
import com.ruoyi.common.core.page.TableDataInfo;
import com.ruoyi.common.enums.BusinessType;
import com.ruoyi.common.exception.ServiceException;
import com.ruoyi.energy.asset.dto.*;
import com.ruoyi.energy.asset.service.AssetCatalogService;
import jakarta.validation.Valid;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/v1/energy")
public class AssetController extends BaseController
{
    private final AssetCatalogService service;
    public AssetController(AssetCatalogService service) {this.service=service;}

    @GetMapping("/service-areas")
    @PreAuthorize("@ss.hasPermi('energy:area:list')")
    public AjaxResult areas() {return AjaxResult.success(service.areas());}

    @GetMapping("/metrics")
    @PreAuthorize("@ss.hasPermi('energy:metric:list')")
    public AjaxResult metrics() {return AjaxResult.success(service.metrics());}

    @GetMapping("/assets")
    @PreAuthorize("@ss.hasPermi('energy:asset:list')")
    public TableDataInfo list(AssetQuery query,@RequestParam(defaultValue="1") int pageNum,@RequestParam(defaultValue="20") int pageSize)
    {
        if(pageNum<1 || pageSize<1 || pageSize>100)throw new ServiceException("分页参数不合法，pageSize最大100",400);
        PageHelper.startPage(pageNum,pageSize);
        return getDataTable(service.list(query));
    }

    @GetMapping("/assets/{id}/members")
    @PreAuthorize("@ss.hasPermi('energy:asset:list')")
    public AjaxResult members(@PathVariable long id) {return AjaxResult.success(service.members(id));}

    @PostMapping("/assets")
    @PreAuthorize("@ss.hasPermi('energy:asset:add')")
    @Log(title="能源资产",businessType=BusinessType.INSERT)
    public AjaxResult create(@Valid @RequestBody AssetRequest request) {return AjaxResult.success(service.create(request));}

    @PutMapping("/assets/{id}")
    @PreAuthorize("@ss.hasPermi('energy:asset:edit')")
    @Log(title="能源资产",businessType=BusinessType.UPDATE)
    public AjaxResult update(@PathVariable long id,@Valid @RequestBody AssetRequest request)
    {
        if(id<1)throw new ServiceException("资产编号不合法",400);
        return AjaxResult.success(service.update(id,request));
    }
}
