-- 0004_appointment_inspo.sql
-- Zdjęcie inspiracji (inspo) dodane przez klientkę przy rezerwacji lub później przez /wizyta/:token

ALTER TABLE appointments ADD COLUMN inspo_image_url TEXT NOT NULL DEFAULT '';
