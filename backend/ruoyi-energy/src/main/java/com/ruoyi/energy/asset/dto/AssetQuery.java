package com.ruoyi.energy.asset.dto;
public class AssetQuery
{
    private Long serviceAreaId;
    private String assetType;
    private String assetCode;
    public Long getServiceAreaId() {return serviceAreaId;}
    public void setServiceAreaId(Long id) {serviceAreaId=id;}
    public String getAssetType() {return assetType;}
    public void setAssetType(String type) {assetType=type;}
    public String getAssetCode() {return assetCode;}
    public void setAssetCode(String code) {assetCode=code;}
}
