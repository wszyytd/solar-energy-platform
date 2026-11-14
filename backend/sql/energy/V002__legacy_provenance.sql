-- Retriable additive columns: a failed MySQL DDL does not roll back earlier DDL.
SET @ddl=(SELECT IF(COUNT(*)=0,'ALTER TABLE pv_source_batch ADD COLUMN source_timezone VARCHAR(64) NOT NULL DEFAULT ''Asia/Shanghai''','SELECT 1') FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='pv_source_batch' AND COLUMN_NAME='source_timezone');
PREPARE energy_ddl FROM @ddl; EXECUTE energy_ddl; DEALLOCATE PREPARE energy_ddl;
SET @ddl=(SELECT IF(COUNT(*)=0,'ALTER TABLE pv_source_batch ADD COLUMN legacy_source_hash CHAR(64) NULL','SELECT 1') FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='pv_source_batch' AND COLUMN_NAME='legacy_source_hash');
PREPARE energy_ddl FROM @ddl; EXECUTE energy_ddl; DEALLOCATE PREPARE energy_ddl;
SET @ddl=(SELECT IF(COUNT(*)=0,'ALTER TABLE pv_source_batch ADD COLUMN source_archive_path VARCHAR(512) NULL','SELECT 1') FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='pv_source_batch' AND COLUMN_NAME='source_archive_path');
PREPARE energy_ddl FROM @ddl; EXECUTE energy_ddl; DEALLOCATE PREPARE energy_ddl;
SET @ddl=(SELECT IF(COUNT(*)=0,'ALTER TABLE pv_raw_telemetry ADD COLUMN source_granularity_minutes INT NOT NULL DEFAULT 0','SELECT 1') FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='pv_raw_telemetry' AND COLUMN_NAME='source_granularity_minutes');
PREPARE energy_ddl FROM @ddl; EXECUTE energy_ddl; DEALLOCATE PREPARE energy_ddl;
CREATE TABLE IF NOT EXISTS pv_legacy_id_map (
 source_hash CHAR(64) NOT NULL,
 object_type VARCHAR(16) NOT NULL,
 source_id BIGINT NOT NULL,
 target_id BIGINT NOT NULL,
 PRIMARY KEY(source_hash,object_type,source_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
INSERT INTO sys_menu(menu_name,parent_id,order_num,path,menu_type,visible,status,perms,create_by,create_time,remark)
 SELECT '能源历史数据查询',0,6,'','F','1','0','energy:telemetry:list','energy-migration',NOW(),'后端历史数据查询权限'
 WHERE NOT EXISTS(SELECT 1 FROM sys_menu WHERE perms='energy:telemetry:list');
INSERT INTO sys_role_menu(role_id,menu_id)
 SELECT r.role_id,m.menu_id FROM sys_role r CROSS JOIN sys_menu m
 WHERE r.role_key='energy_viewer' AND m.perms='energy:telemetry:list'
 AND NOT EXISTS(SELECT 1 FROM sys_role_menu rm WHERE rm.role_id=r.role_id AND rm.menu_id=m.menu_id);
