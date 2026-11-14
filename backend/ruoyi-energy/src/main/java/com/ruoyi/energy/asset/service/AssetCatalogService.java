package com.ruoyi.energy.asset.service;

import java.util.List;
import com.ruoyi.common.exception.ServiceException;
import com.ruoyi.energy.asset.domain.*;
import com.ruoyi.energy.asset.dto.*;
import com.ruoyi.energy.asset.mapper.AssetMapper;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class AssetCatalogService
{
    private final AssetMapper mapper;
    public AssetCatalogService(AssetMapper mapper) {this.mapper=mapper;}
    public List<ServiceArea> areas() {return mapper.listAreas();}
    public List<MetricDefinition> metrics() {return mapper.listMetrics();}
    public List<Asset> list(AssetQuery query) {return mapper.listAssets(query);}

    public List<Asset> members(long id) {requireAsset(id);return mapper.listMembers(id);}

    public Asset requireAsset(long id)
    {
        Asset asset=mapper.findAsset(id);
        if(asset==null)throw new ServiceException("资产不存在",404);
        return asset;
    }

    @Transactional
    public Asset create(AssetRequest request)
    {
        Asset asset=from(request);
        try {mapper.insert(asset);}
        catch(DuplicateKeyException error) {throw new ServiceException("资产编码已存在",409);}
        return asset;
    }

    @Transactional
    public Asset update(long id,AssetRequest request)
    {
        Asset current=mapper.findAssetForUpdate(id);
        if(current==null)throw new ServiceException("资产不存在",404);
        if((!java.util.Objects.equals(current.getServiceAreaId(),request.serviceAreaId()) || !current.getAssetType().equals(request.assetType())) && !mapper.lockRelations(id).isEmpty())throw new ServiceException("聚合关系中的资产不能直接改变服务区或类型",409);
        Asset asset=from(request);asset.setAssetId(id);
        try {if(mapper.update(asset)!=1)throw new ServiceException("资产不存在",404);}
        catch(DuplicateKeyException error) {throw new ServiceException("资产编码已存在",409);}
        return asset;
    }

    private Asset from(AssetRequest request)
    {
        if(mapper.findArea(request.serviceAreaId())==null)throw new ServiceException("服务区不存在",404);
        Asset asset=new Asset();asset.setServiceAreaId(request.serviceAreaId());
        asset.setAssetCode(request.assetCode().strip());asset.setAssetName(request.assetName().strip());
        asset.setAssetType(request.assetType());
        asset.setStatus(request.status()==null?"ACTIVE":request.status());
        return asset;
    }
}
