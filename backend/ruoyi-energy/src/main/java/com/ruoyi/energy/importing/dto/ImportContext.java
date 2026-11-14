package com.ruoyi.energy.importing.dto;

public record ImportContext(long serviceAreaId,Long assetId,String mappingVersion,String sourceUnit,String assetCode)
{
    public ImportContext(long serviceAreaId,Long assetId,String mappingVersion,String sourceUnit) {this(serviceAreaId,assetId,mappingVersion,sourceUnit,null);}
}
