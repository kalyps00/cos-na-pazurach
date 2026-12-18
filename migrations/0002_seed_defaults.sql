-- 0002_seed_defaults.sql
-- Startowy katalog usług paznokciowych, dodatków, grafiku i ustawień dla „Coś na pazurach”

INSERT OR IGNORE INTO services (id, name, description, category, duration_min, price_pln, sort_order, active) VALUES
  (1, 'Manicure hybrydowy', 'Opracowanie skórek, nadanie kształtu, baza i kolor hybrydowy.', 'Hybryda', 75, 110, 10, 1),
  (2, 'Uzupełnienie żelowe (krótkie/średnie)', 'Uzupełnienie odrostu żelem, opracowanie kształtu i kolor hybrydowy.', 'Żel', 105, 140, 20, 1),
  (3, 'Uzupełnienie żelowe (długie)', 'Uzupełnienie długich paznokci żelowych z dopracowaniem architektury.', 'Żel', 120, 160, 30, 1),
  (4, 'Przedłużanie paznokci żelem', 'Przedłużenie na szablonie do wybranej długości i kształtu + kolor.', 'Żel', 150, 190, 40, 1),
  (5, 'Manicure klasyczny / japoński', 'Pielęgnacja skórek, opiłowanie i nabłyszczenie lub odżywka.', 'Pielęgnacja', 45, 70, 50, 1),
  (6, 'Ściągnięcie stylizacji + odżywka', 'Bezpieczne usunięcie hybrydy lub żelu, opracowanie płytki i odżywka.', 'Pielęgnacja', 45, 60, 60, 1);

INSERT OR IGNORE INTO addons (id, name, description, duration_min, price_pln, sort_order, active) VALUES
  (1, 'Ściągnięcie masy po innej stylistce', 'Dodatkowy czas na usunięcie starej stylizacji z innego salonu.', 15, 20, 10, 1),
  (2, 'French / Babyboomer', 'Klasyczny french malowany lub cieniowany babyboomer.', 20, 25, 20, 1),
  (3, 'Zdobienia / pyłki / naklejki', 'Ręczne zdobienia, folia transferowa, pyłki lub cyrkonie.', 15, 20, 30, 1),
  (4, 'Naprawa złamanego paznokcia', 'Odbudowa pojedynczego uszkodzonego paznokcia.', 15, 15, 40, 1);

-- Domyślny grafik: Pon–Pt 9:00–18:00, Sob 9:00–14:00, Nd wolne
INSERT OR IGNORE INTO working_hours (day_of_week, is_working, start_min, end_min) VALUES
  (0, 0, 540, 840),
  (1, 1, 540, 1080),
  (2, 1, 540, 1080),
  (3, 1, 540, 1080),
  (4, 1, 540, 1080),
  (5, 1, 540, 1080),
  (6, 1, 540, 840);

INSERT OR IGNORE INTO settings (key, value) VALUES
  ('studio_name', 'Coś na pazurach'),
  ('studio_subtitle', 'Stylizacja paznokci · Zapisy online'),
  ('studio_address', ''),
  ('studio_phone', ''),
  ('instagram_handle', ''),
  ('welcome_message', 'Wybierz usługę, ewentualne dodatki i dogodny termin. W razie pytań pisz na Instagramie!'),
  ('buffer_min', '15'),
  ('slot_mode', 'anti_gap'),
  ('fixed_slots_json', '["09:00","11:00","13:30","15:30"]'),
  ('min_useful_gap_min', '60'),
  ('min_lead_hours', '2'),
  ('max_advance_days', '45'),
  ('cancel_limit_hours', '24'),
  ('daily_brief_hour', '7'),
  ('daily_brief_enabled', '1'),
  ('sms_template', 'Hej {imie}! Przypominam o wizycie w Coś na pazurach: {data} o godz. {godzina} ({usluga}). Do zobaczenia! 💅');
