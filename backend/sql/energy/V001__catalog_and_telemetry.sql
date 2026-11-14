-- Incremental energy schema. Never run the upstream full seed scripts against an existing database.
CREATE TABLE IF NOT EXISTS pv_service_area (
 service_area_id BIGINT PRIMARY KEY AUTO_INCREMENT,
 area_code VARCHAR(64) NOT NULL UNIQUE,
 area_name VARCHAR(128) NOT NULL,
 location_name VARCHAR(128),
 created_at TIMESTAMP(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
CREATE TABLE IF NOT EXISTS pv_asset (
 asset_id BIGINT PRIMARY KEY AUTO_INCREMENT,
 service_area_id BIGINT NOT NULL,
 asset_code VARCHAR(128) NOT NULL UNIQUE,
 asset_name VARCHAR(256) NOT NULL,
 asset_type VARCHAR(64) NOT NULL,
 status VARCHAR(16) NOT NULL DEFAULT 'ACTIVE',
 created_at TIMESTAMP(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
 updated_at TIMESTAMP(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
 CONSTRAINT fk_pv_asset_area FOREIGN KEY(service_area_id) REFERENCES pv_service_area(service_area_id),
 CONSTRAINT ck_pv_asset_status CHECK(status IN ('ACTIVE','INACTIVE')),
 KEY idx_pv_asset_area(service_area_id,asset_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
CREATE TABLE IF NOT EXISTS pv_metric (
 metric_id BIGINT PRIMARY KEY AUTO_INCREMENT,
 metric_code VARCHAR(64) NOT NULL UNIQUE,
 metric_name VARCHAR(128) NOT NULL,
 unit_name VARCHAR(32) NOT NULL,
 time_semantics VARCHAR(16) NOT NULL,
 aggregation_rule VARCHAR(32) NOT NULL,
 CONSTRAINT ck_pv_metric_time CHECK(time_semantics IN ('POINT','INTERVAL')),
 CONSTRAINT ck_pv_metric_aggregation CHECK(aggregation_rule IN ('NONE','SUM','TIME_WEIGHTED_MEAN'))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
CREATE TABLE IF NOT EXISTS pv_source_batch (
 batch_id BIGINT PRIMARY KEY AUTO_INCREMENT,
 source_system VARCHAR(32) NOT NULL,
 legacy_batch_id BIGINT,
 source_filename VARCHAR(255) NOT NULL,
 source_type VARCHAR(64) NOT NULL,
 source_hash CHAR(64),
 mapping_version VARCHAR(64) NOT NULL,
 imported_at DATETIME(6) NOT NULL,
 raw_count BIGINT NOT NULL DEFAULT 0,
 status VARCHAR(32) NOT NULL,
 UNIQUE KEY uk_pv_batch_legacy(source_system,legacy_batch_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
CREATE TABLE IF NOT EXISTS pv_raw_telemetry (
 raw_id BIGINT PRIMARY KEY AUTO_INCREMENT,
 asset_id BIGINT NOT NULL,
 metric_id BIGINT NOT NULL,
 batch_id BIGINT NOT NULL,
 source_system VARCHAR(32) NOT NULL,
 legacy_id BIGINT,
 source_row_key VARCHAR(512),
 original_start DATETIME(6) NOT NULL,
 original_end DATETIME(6) NOT NULL,
 raw_value DECIMAL(24,8),
 original_unit VARCHAR(32),
 time_semantics VARCHAR(16) NOT NULL DEFAULT 'UNVERIFIED',
 source_quality VARCHAR(32) NOT NULL DEFAULT 'RAW',
 created_at TIMESTAMP(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
 CONSTRAINT fk_pv_raw_asset FOREIGN KEY(asset_id) REFERENCES pv_asset(asset_id),
 CONSTRAINT fk_pv_raw_metric FOREIGN KEY(metric_id) REFERENCES pv_metric(metric_id),
 CONSTRAINT fk_pv_raw_batch FOREIGN KEY(batch_id) REFERENCES pv_source_batch(batch_id),
 CONSTRAINT ck_pv_raw_time CHECK(time_semantics IN ('UNVERIFIED','POINT','INTERVAL')),
 UNIQUE KEY uk_pv_raw_legacy(source_system,legacy_id),
 KEY idx_pv_raw_series(asset_id,metric_id,original_start,raw_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
CREATE TABLE IF NOT EXISTS pv_standard_telemetry (
 standard_id BIGINT PRIMARY KEY AUTO_INCREMENT,
 raw_id BIGINT NOT NULL,
 asset_id BIGINT NOT NULL,
 metric_id BIGINT NOT NULL,
 interval_start DATETIME(6) NOT NULL,
 interval_end DATETIME(6) NOT NULL,
 time_semantics VARCHAR(16) NOT NULL,
 granularity_minutes INT,
 value_num DECIMAL(24,8) NOT NULL,
 unit_name VARCHAR(32) NOT NULL,
 quality VARCHAR(32) NOT NULL,
 normalization_version VARCHAR(64) NOT NULL,
 created_at TIMESTAMP(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
 CONSTRAINT fk_pv_standard_raw FOREIGN KEY(raw_id) REFERENCES pv_raw_telemetry(raw_id),
 CONSTRAINT fk_pv_standard_asset FOREIGN KEY(asset_id) REFERENCES pv_asset(asset_id),
 CONSTRAINT fk_pv_standard_metric FOREIGN KEY(metric_id) REFERENCES pv_metric(metric_id),
 CONSTRAINT ck_pv_standard_time CHECK((time_semantics='POINT' AND interval_start=interval_end) OR (time_semantics='INTERVAL' AND interval_start<interval_end)),
 CONSTRAINT ck_pv_standard_quality CHECK(quality IN ('VALID','DERIVED')),
 UNIQUE KEY uk_pv_standard_series(asset_id,metric_id,time_semantics,interval_start,interval_end),
 UNIQUE KEY uk_pv_standard_source(raw_id,metric_id),
 KEY idx_pv_standard_time(interval_start)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
CREATE TABLE IF NOT EXISTS pv_schema_version (
 version VARCHAR(16) PRIMARY KEY,
 checksum CHAR(64) NOT NULL,
 description VARCHAR(255) NOT NULL,
 applied_at TIMESTAMP(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

INSERT INTO pv_metric(metric_code,metric_name,unit_name,time_semantics,aggregation_rule)
 SELECT 'PV_ACTIVE_POWER_W','光伏有功功率','W','POINT','NONE'
 WHERE NOT EXISTS(SELECT 1 FROM pv_metric WHERE metric_code='PV_ACTIVE_POWER_W');
INSERT INTO pv_metric(metric_code,metric_name,unit_name,time_semantics,aggregation_rule)
 SELECT 'ENERGY_CONSUMPTION_KWH','区间用电量','kWh','INTERVAL','SUM'
 WHERE NOT EXISTS(SELECT 1 FROM pv_metric WHERE metric_code='ENERGY_CONSUMPTION_KWH');

INSERT INTO sys_role(role_name,role_key,role_sort,data_scope,menu_check_strictly,dept_check_strictly,status,del_flag,create_by,create_time,remark)
 SELECT '能源数据查看者','energy_viewer',30,'1',1,1,'0','0','energy-migration',NOW(),'只读能源业务，不授予系统管理权限'
 WHERE NOT EXISTS(SELECT 1 FROM sys_role WHERE role_key='energy_viewer');
INSERT INTO sys_menu(menu_name,parent_id,order_num,path,menu_type,visible,status,perms,create_by,create_time,remark)
 SELECT '能源服务区查询',0,1,'','F','1','0','energy:area:list','energy-migration',NOW(),'后端功能权限，无前端路由'
 WHERE NOT EXISTS(SELECT 1 FROM sys_menu WHERE perms='energy:area:list');
INSERT INTO sys_menu(menu_name,parent_id,order_num,path,menu_type,visible,status,perms,create_by,create_time,remark)
 SELECT '能源资产查询',0,2,'','F','1','0','energy:asset:list','energy-migration',NOW(),'后端功能权限，无前端路由'
 WHERE NOT EXISTS(SELECT 1 FROM sys_menu WHERE perms='energy:asset:list');
INSERT INTO sys_menu(menu_name,parent_id,order_num,path,menu_type,visible,status,perms,create_by,create_time,remark)
 SELECT '能源指标查询',0,3,'','F','1','0','energy:metric:list','energy-migration',NOW(),'后端功能权限，无前端路由'
 WHERE NOT EXISTS(SELECT 1 FROM sys_menu WHERE perms='energy:metric:list');
INSERT INTO sys_menu(menu_name,parent_id,order_num,path,menu_type,visible,status,perms,create_by,create_time,remark)
 SELECT '能源资产新增',0,4,'','F','1','0','energy:asset:add','energy-migration',NOW(),'后端功能权限，无前端路由'
 WHERE NOT EXISTS(SELECT 1 FROM sys_menu WHERE perms='energy:asset:add');
INSERT INTO sys_menu(menu_name,parent_id,order_num,path,menu_type,visible,status,perms,create_by,create_time,remark)
 SELECT '能源资产修改',0,5,'','F','1','0','energy:asset:edit','energy-migration',NOW(),'后端功能权限，无前端路由'
 WHERE NOT EXISTS(SELECT 1 FROM sys_menu WHERE perms='energy:asset:edit');
INSERT INTO sys_role_menu(role_id,menu_id)
 SELECT r.role_id,m.menu_id FROM sys_role r CROSS JOIN sys_menu m
 WHERE r.role_key='energy_viewer' AND m.perms IN ('energy:area:list','energy:asset:list','energy:metric:list')
 AND NOT EXISTS(SELECT 1 FROM sys_role_menu rm WHERE rm.role_id=r.role_id AND rm.menu_id=m.menu_id);
