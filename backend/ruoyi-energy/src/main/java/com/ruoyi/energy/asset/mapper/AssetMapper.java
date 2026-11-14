package com.ruoyi.energy.asset.mapper;
import java.util.List;
import com.ruoyi.energy.asset.domain.*;
import com.ruoyi.energy.asset.dto.AssetQuery;
public interface AssetMapper
{
    List<ServiceArea> listAreas();
    ServiceArea findArea(long id);
    List<MetricDefinition> listMetrics();
    List<Asset> listAssets(AssetQuery query);
    Asset findAsset(long id);
    Asset findAssetForUpdate(long id);
    List<Asset> listMembers(long id);
    List<Long> lockRelations(long id);
    int insert(Asset asset);
    int update(Asset asset);
}
