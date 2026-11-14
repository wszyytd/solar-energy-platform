CREATE TABLE IF NOT EXISTS pv_export_task (
 task_id BIGINT PRIMARY KEY AUTO_INCREMENT,
 asset_id BIGINT NOT NULL,
 metric_id BIGINT NOT NULL,
 asset_code VARCHAR(64) NOT NULL,
 metric_code VARCHAR(64) NOT NULL,
 start_utc DATETIME(6) NOT NULL,
 end_utc DATETIME(6) NOT NULL,
 data_layer VARCHAR(16) NOT NULL,
 source_watermark BIGINT NOT NULL,
 expected_rows BIGINT NOT NULL,
 state VARCHAR(16) NOT NULL,
 current_execution_id BIGINT,
 created_by BIGINT NOT NULL,
 created_at TIMESTAMP(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
 updated_at TIMESTAMP(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
 CONSTRAINT fk_pv_export_asset FOREIGN KEY(asset_id) REFERENCES pv_asset(asset_id),
 CONSTRAINT fk_pv_export_metric FOREIGN KEY(metric_id) REFERENCES pv_metric(metric_id),
 CONSTRAINT ck_pv_export_layer CHECK(data_layer IN ('raw','standard')),
 CONSTRAINT ck_pv_export_state CHECK(state IN ('QUEUED','RUNNING','SUCCESS','FAILED','INTERRUPTED')),
 KEY idx_pv_export_queue(state,task_id),
 KEY idx_pv_export_owner(created_by,task_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
CREATE TABLE IF NOT EXISTS pv_export_execution (
 execution_id BIGINT PRIMARY KEY AUTO_INCREMENT,
 task_id BIGINT NOT NULL,
 state VARCHAR(16) NOT NULL,
 requested_by BIGINT NOT NULL,
 file_key CHAR(36),
 row_count BIGINT NOT NULL DEFAULT 0,
 file_bytes BIGINT,
 file_sha256 CHAR(64),
 error_code VARCHAR(64),
 error_summary VARCHAR(512),
 started_at DATETIME(6),
 finished_at DATETIME(6),
 created_at TIMESTAMP(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
 CONSTRAINT fk_pv_export_execution FOREIGN KEY(task_id) REFERENCES pv_export_task(task_id),
 CONSTRAINT ck_pv_export_execution_state CHECK(state IN ('QUEUED','RUNNING','SUCCESS','FAILED','INTERRUPTED')),
 KEY idx_pv_export_execution(task_id,execution_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
INSERT INTO sys_menu(menu_name,parent_id,order_num,path,menu_type,visible,status,perms,create_by,create_time,remark)
 SELECT '能源导出申请',0,9,'','F','1','0','energy:export:add','energy-migration',NOW(),'申请与显式重试自己的导出'
 WHERE NOT EXISTS(SELECT 1 FROM sys_menu WHERE perms='energy:export:add');
INSERT INTO sys_menu(menu_name,parent_id,order_num,path,menu_type,visible,status,perms,create_by,create_time,remark)
 SELECT '能源导出查询',0,10,'','F','1','0','energy:export:list','energy-migration',NOW(),'仅创建者或超级管理员查询'
 WHERE NOT EXISTS(SELECT 1 FROM sys_menu WHERE perms='energy:export:list');
INSERT INTO sys_menu(menu_name,parent_id,order_num,path,menu_type,visible,status,perms,create_by,create_time,remark)
 SELECT '能源导出下载',0,11,'','F','1','0','energy:export:download','energy-migration',NOW(),'鉴权后下载完整CSV'
 WHERE NOT EXISTS(SELECT 1 FROM sys_menu WHERE perms='energy:export:download');
INSERT INTO sys_role_menu(role_id,menu_id)
 SELECT r.role_id,m.menu_id FROM sys_role r CROSS JOIN sys_menu m
 WHERE r.role_key='energy_viewer' AND m.perms IN ('energy:export:add','energy:export:list','energy:export:download')
 AND NOT EXISTS(SELECT 1 FROM sys_role_menu rm WHERE rm.role_id=r.role_id AND rm.menu_id=m.menu_id);
