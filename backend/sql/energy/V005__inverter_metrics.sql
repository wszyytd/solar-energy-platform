INSERT INTO pv_metric(metric_code,metric_name,unit_name,time_semantics,aggregation_rule)
 SELECT 'GRID_FREQUENCY_HZ','频率','Hz','POINT','NONE' WHERE NOT EXISTS(SELECT 1 FROM pv_metric WHERE metric_code='GRID_FREQUENCY_HZ');
INSERT INTO pv_metric(metric_code,metric_name,unit_name,time_semantics,aggregation_rule)
 SELECT 'AC_VOLTAGE_L1_V','交流电压L1','V','POINT','NONE' WHERE NOT EXISTS(SELECT 1 FROM pv_metric WHERE metric_code='AC_VOLTAGE_L1_V');
INSERT INTO pv_metric(metric_code,metric_name,unit_name,time_semantics,aggregation_rule)
 SELECT 'AC_VOLTAGE_L2_V','交流电压L2','V','POINT','NONE' WHERE NOT EXISTS(SELECT 1 FROM pv_metric WHERE metric_code='AC_VOLTAGE_L2_V');
INSERT INTO pv_metric(metric_code,metric_name,unit_name,time_semantics,aggregation_rule)
 SELECT 'AC_VOLTAGE_L3_V','交流电压L3','V','POINT','NONE' WHERE NOT EXISTS(SELECT 1 FROM pv_metric WHERE metric_code='AC_VOLTAGE_L3_V');
INSERT INTO pv_metric(metric_code,metric_name,unit_name,time_semantics,aggregation_rule)
 SELECT 'AC_CURRENT_L1_A','交流电流L1','A','POINT','NONE' WHERE NOT EXISTS(SELECT 1 FROM pv_metric WHERE metric_code='AC_CURRENT_L1_A');
INSERT INTO pv_metric(metric_code,metric_name,unit_name,time_semantics,aggregation_rule)
 SELECT 'AC_CURRENT_L2_A','交流电流L2','A','POINT','NONE' WHERE NOT EXISTS(SELECT 1 FROM pv_metric WHERE metric_code='AC_CURRENT_L2_A');
INSERT INTO pv_metric(metric_code,metric_name,unit_name,time_semantics,aggregation_rule)
 SELECT 'AC_CURRENT_L3_A','交流电流L3','A','POINT','NONE' WHERE NOT EXISTS(SELECT 1 FROM pv_metric WHERE metric_code='AC_CURRENT_L3_A');
INSERT INTO pv_metric(metric_code,metric_name,unit_name,time_semantics,aggregation_rule)
 SELECT 'INVERTER_UNMAPPED','未映射逆变器信号','UNSPECIFIED','POINT','NONE' WHERE NOT EXISTS(SELECT 1 FROM pv_metric WHERE metric_code='INVERTER_UNMAPPED');
SET @ddl=(SELECT IF(COUNT(*)=0,'ALTER TABLE pv_standard_telemetry ADD COLUMN normalization_execution_id BIGINT NULL','SELECT 1') FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='pv_standard_telemetry' AND COLUMN_NAME='normalization_execution_id');
PREPARE energy_ddl FROM @ddl; EXECUTE energy_ddl; DEALLOCATE PREPARE energy_ddl;
SET @ddl=(SELECT IF(COUNT(*)=0,'ALTER TABLE pv_standard_telemetry ADD CONSTRAINT fk_pv_standard_execution FOREIGN KEY(normalization_execution_id) REFERENCES pv_task_execution(execution_id)','SELECT 1') FROM information_schema.TABLE_CONSTRAINTS WHERE CONSTRAINT_SCHEMA=DATABASE() AND TABLE_NAME='pv_standard_telemetry' AND CONSTRAINT_NAME='fk_pv_standard_execution');
PREPARE energy_ddl FROM @ddl; EXECUTE energy_ddl; DEALLOCATE PREPARE energy_ddl;
