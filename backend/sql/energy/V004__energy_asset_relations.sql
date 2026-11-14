CREATE TABLE IF NOT EXISTS pv_asset_relation (
 parent_asset_id BIGINT NOT NULL,
 child_asset_id BIGINT NOT NULL,
 relation_kind VARCHAR(32) NOT NULL,
 source_batch_id BIGINT NOT NULL,
 PRIMARY KEY(parent_asset_id,child_asset_id,relation_kind),
 CONSTRAINT fk_pv_relation_parent FOREIGN KEY(parent_asset_id) REFERENCES pv_asset(asset_id),
 CONSTRAINT fk_pv_relation_child FOREIGN KEY(child_asset_id) REFERENCES pv_asset(asset_id),
 CONSTRAINT fk_pv_relation_batch FOREIGN KEY(source_batch_id) REFERENCES pv_source_batch(batch_id),
 CONSTRAINT ck_pv_relation_members CHECK(parent_asset_id<>child_asset_id AND relation_kind='METER_SUM')
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
