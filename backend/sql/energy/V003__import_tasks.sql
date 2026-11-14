CREATE TABLE IF NOT EXISTS pv_import_task (
 task_id BIGINT PRIMARY KEY AUTO_INCREMENT,
 request_key CHAR(64) NOT NULL UNIQUE,
 source_hash CHAR(64) NOT NULL,
 original_filename VARCHAR(255) NOT NULL,
 archive_path VARCHAR(512) NOT NULL,
 file_bytes BIGINT NOT NULL,
 format_code VARCHAR(64) NOT NULL,
 mapping_version VARCHAR(64) NOT NULL,
 service_area_id BIGINT NOT NULL,
 target_asset_id BIGINT,
 source_unit VARCHAR(32),
 batch_id BIGINT NOT NULL,
 state VARCHAR(16) NOT NULL,
 current_execution_id BIGINT,
 created_by BIGINT NOT NULL,
 created_at TIMESTAMP(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
 updated_at TIMESTAMP(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
 CONSTRAINT fk_pv_import_area FOREIGN KEY(service_area_id) REFERENCES pv_service_area(service_area_id),
 CONSTRAINT fk_pv_import_asset FOREIGN KEY(target_asset_id) REFERENCES pv_asset(asset_id),
 CONSTRAINT fk_pv_import_batch FOREIGN KEY(batch_id) REFERENCES pv_source_batch(batch_id),
 CONSTRAINT ck_pv_import_state CHECK(state IN ('QUEUED','RUNNING','SUCCESS','PARTIAL','FAILED','INTERRUPTED')),
 KEY idx_pv_import_queue(state,task_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
CREATE TABLE IF NOT EXISTS pv_task_execution (
 execution_id BIGINT PRIMARY KEY AUTO_INCREMENT,
 task_id BIGINT NOT NULL,
 state VARCHAR(16) NOT NULL,
 requested_by BIGINT NOT NULL,
 started_at DATETIME(6),
 finished_at DATETIME(6),
 parsed_count BIGINT NOT NULL DEFAULT 0,
 raw_inserted BIGINT NOT NULL DEFAULT 0,
 standard_inserted BIGINT NOT NULL DEFAULT 0,
 duplicate_count BIGINT NOT NULL DEFAULT 0,
 conflict_count BIGINT NOT NULL DEFAULT 0,
 failed_count BIGINT NOT NULL DEFAULT 0,
 error_summary VARCHAR(512),
 created_at TIMESTAMP(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
 CONSTRAINT fk_pv_execution_import FOREIGN KEY(task_id) REFERENCES pv_import_task(task_id),
 CONSTRAINT ck_pv_execution_state CHECK(state IN ('QUEUED','RUNNING','SUCCESS','PARTIAL','FAILED','INTERRUPTED')),
 KEY idx_pv_execution_task(task_id,execution_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
CREATE TABLE IF NOT EXISTS pv_import_error (
 error_id BIGINT PRIMARY KEY AUTO_INCREMENT,
 execution_id BIGINT NOT NULL,
 source_row_key VARCHAR(512) NOT NULL,
 error_code VARCHAR(64) NOT NULL,
 message VARCHAR(512) NOT NULL,
 CONSTRAINT fk_pv_error_execution FOREIGN KEY(execution_id) REFERENCES pv_task_execution(execution_id),
 KEY idx_pv_error_page(execution_id,error_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
CREATE TABLE IF NOT EXISTS pv_raw_key (
 key_hash CHAR(64) PRIMARY KEY,
 raw_id BIGINT,
 raw_value DECIMAL(24,8) NOT NULL,
 original_unit VARCHAR(32) NOT NULL,
 CONSTRAINT fk_pv_raw_key FOREIGN KEY(raw_id) REFERENCES pv_raw_telemetry(raw_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
CREATE TABLE IF NOT EXISTS pv_task_gate (
 gate_id INT PRIMARY KEY
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
INSERT IGNORE INTO pv_task_gate(gate_id) VALUES(1);

INSERT INTO sys_menu(menu_name,parent_id,order_num,path,menu_type,visible,status,perms,create_by,create_time,remark)
 SELECT '能源导入任务查询',0,7,'','F','1','0','energy:import:list','energy-migration',NOW(),'导入状态、执行记录和错误明细'
 WHERE NOT EXISTS(SELECT 1 FROM sys_menu WHERE perms='energy:import:list');
INSERT INTO sys_menu(menu_name,parent_id,order_num,path,menu_type,visible,status,perms,create_by,create_time,remark)
 SELECT '能源文件导入',0,8,'','F','1','0','energy:import:add','energy-migration',NOW(),'上传及显式重试'
 WHERE NOT EXISTS(SELECT 1 FROM sys_menu WHERE perms='energy:import:add');
INSERT INTO sys_role_menu(role_id,menu_id)
 SELECT r.role_id,m.menu_id FROM sys_role r CROSS JOIN sys_menu m
 WHERE r.role_key='energy_viewer' AND m.perms='energy:import:list'
 AND NOT EXISTS(SELECT 1 FROM sys_role_menu rm WHERE rm.role_id=r.role_id AND rm.menu_id=m.menu_id);
