package com.ruoyi.energy.asset.dto;
import jakarta.validation.constraints.*;
public record AssetRequest(
    @NotNull @Positive Long serviceAreaId,
    @NotBlank @Size(max=128) String assetCode,
    @NotBlank @Size(max=256) String assetName,
    @NotBlank @Pattern(regexp="[A-Za-z][A-Za-z0-9_]{0,63}") String assetType,
    @Pattern(regexp="ACTIVE|INACTIVE") String status) { }
