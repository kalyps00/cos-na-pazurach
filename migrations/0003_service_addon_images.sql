-- 0003_service_addon_images.sql
-- Zdjęcia przykładowe dla poszczególnych usług i dodatków (np. krótkie / długie / french / migdał)

ALTER TABLE services ADD COLUMN image_url TEXT NOT NULL DEFAULT '';
ALTER TABLE addons ADD COLUMN image_url TEXT NOT NULL DEFAULT '';
