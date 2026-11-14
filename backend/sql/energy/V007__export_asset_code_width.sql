-- Preserve the catalog's existing 128-character code contract; never shrink a wider column.
SELECT asset_code FROM pv_export_task LIMIT 0;
SET @ddl=(SELECT IF(COUNT(*)>0,'ALTER TABLE pv_export_task MODIFY COLUMN asset_code VARCHAR(128) NOT NULL','SELECT 1') FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='pv_export_task' AND COLUMN_NAME='asset_code' AND CHARACTER_MAXIMUM_LENGTH<128);
PREPARE energy_ddl FROM @ddl; EXECUTE energy_ddl; DEALLOCATE PREPARE energy_ddl;
