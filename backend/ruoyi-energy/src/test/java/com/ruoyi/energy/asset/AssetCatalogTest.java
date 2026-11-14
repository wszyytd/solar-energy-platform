package com.ruoyi.energy.asset;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.*;
import com.ruoyi.common.exception.ServiceException;
import com.ruoyi.energy.asset.domain.Asset;
import com.ruoyi.energy.asset.domain.ServiceArea;
import com.ruoyi.energy.asset.dto.AssetRequest;
import com.ruoyi.energy.asset.mapper.AssetMapper;
import com.ruoyi.energy.asset.service.AssetCatalogService;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.dao.DuplicateKeyException;

class AssetCatalogTest
{
    private AssetMapper mapper;
    private AssetCatalogService service;
    @BeforeEach void setup() {mapper=mock(AssetMapper.class);service=new AssetCatalogService(mapper);}

    @Test void unknownServiceAreaIsReportedBeforeAnAssetIsCreated()
    {
        ServiceException error=assertThrows(ServiceException.class,()->service.create(new AssetRequest(71L,"PV01","Station","PV_STATION",null)));
        assertEquals(404,error.getCode());
    }

    @Test void databaseUniqueConflictIsTranslatedInsteadOfOverwritingAnAsset()
    {
        when(mapper.findArea(71L)).thenReturn(new ServiceArea());
        when(mapper.insert(any())).thenThrow(new DuplicateKeyException("duplicate code"));
        ServiceException error=assertThrows(ServiceException.class,()->service.create(new AssetRequest(71L,"PV01","Station","PV_STATION",null)));
        assertEquals(409,error.getCode());
    }

    @Test void createdAssetHasNormalizedNamesAndDefaultActiveStatus()
    {
        when(mapper.findArea(71L)).thenReturn(new ServiceArea());
        when(mapper.insert(any())).thenAnswer(invocation->{Asset asset=invocation.getArgument(0);asset.setAssetId(42L);return 1;});
        Asset result=service.create(new AssetRequest(71L," PV01 "," Station ","PV_STATION",null));
        assertEquals(42L,result.getAssetId());
        assertEquals("PV01",result.getAssetCode());
        assertEquals("Station",result.getAssetName());
        assertEquals("ACTIVE",result.getStatus());
    }

    @Test void updatingAMissingAssetDoesNotCreateIt()
    {
        ServiceException error=assertThrows(ServiceException.class,()->service.update(999L,new AssetRequest(71L,"PV01","Station","PV_STATION","INACTIVE")));
        assertEquals(404,error.getCode());
    }
}
