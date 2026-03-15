-- SeaweedFS migration: Add icon_key column for S3 key storage
-- Avatar proxy URLs replace direct S3 URLs

ALTER TABLE servers ADD COLUMN icon_key TEXT;
