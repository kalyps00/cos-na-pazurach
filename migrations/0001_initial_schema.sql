-- 0001_initial_schema.sql
-- Schemat bazy danych Cloudflare D1 (SQLite) dla „Coś na pazurach”

CREATE TABLE IF NOT EXISTS services (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  category TEXT NOT NULL DEFAULT 'Stylizacja',
  duration_min INTEGER NOT NULL CHECK (duration_min >= 15 AND duration_min <= 480),
  price_pln INTEGER NOT NULL CHECK (price_pln >= 0),
  sort_order INTEGER NOT NULL DEFAULT 0,
  active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1))
);

CREATE TABLE IF NOT EXISTS addons (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  duration_min INTEGER NOT NULL CHECK (duration_min >= 0 AND duration_min <= 240),
  price_pln INTEGER NOT NULL CHECK (price_pln >= 0),
  sort_order INTEGER NOT NULL DEFAULT 0,
  active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1))
);

-- day_of_week: 0 = Niedziela, 1 = Poniedziałek, ..., 6 = Sobota
CREATE TABLE IF NOT EXISTS working_hours (
  day_of_week INTEGER PRIMARY KEY CHECK (day_of_week BETWEEN 0 AND 6),
  is_working INTEGER NOT NULL DEFAULT 0 CHECK (is_working IN (0, 1)),
  start_min INTEGER NOT NULL DEFAULT 540 CHECK (start_min BETWEEN 0 AND 1440),
  end_min INTEGER NOT NULL DEFAULT 1080 CHECK (end_min BETWEEN 0 AND 1440)
);

CREATE TABLE IF NOT EXISTS day_overrides (
  date TEXT PRIMARY KEY,
  is_working INTEGER NOT NULL DEFAULT 0 CHECK (is_working IN (0, 1)),
  start_min INTEGER,
  end_min INTEGER,
  note TEXT NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS time_blocks (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  date TEXT NOT NULL,
  start_min INTEGER NOT NULL CHECK (start_min BETWEEN 0 AND 1440),
  end_min INTEGER NOT NULL CHECK (end_min BETWEEN 0 AND 1440),
  reason TEXT NOT NULL DEFAULT 'Przerwa',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS clients (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  phone TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  email TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  no_show_count INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS appointments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  client_id INTEGER NOT NULL REFERENCES clients(id) ON DELETE RESTRICT,
  date TEXT NOT NULL,
  start_min INTEGER NOT NULL CHECK (start_min BETWEEN 0 AND 1440),
  end_min INTEGER NOT NULL CHECK (end_min BETWEEN 0 AND 1440),
  buffer_min INTEGER NOT NULL DEFAULT 15 CHECK (buffer_min >= 0 AND buffer_min <= 120),
  service_id INTEGER REFERENCES services(id) ON DELETE SET NULL,
  service_name_snapshot TEXT NOT NULL,
  addons_json TEXT NOT NULL DEFAULT '[]',
  total_duration_min INTEGER NOT NULL,
  total_price_pln INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'confirmed' CHECK (status IN ('confirmed', 'completed', 'cancelled', 'no_show')),
  client_note TEXT NOT NULL DEFAULT '',
  stylist_note TEXT NOT NULL DEFAULT '',
  source TEXT NOT NULL DEFAULT 'online' CHECK (source IN ('online', 'manual')),
  cancel_token TEXT NOT NULL UNIQUE,
  reminder_email_sent_at TEXT,
  manual_reminder_sent_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS cron_log (
  key TEXT PRIMARY KEY,
  sent_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_appointments_date_status ON appointments(date, status);
CREATE INDEX IF NOT EXISTS idx_appointments_client ON appointments(client_id);
CREATE INDEX IF NOT EXISTS idx_appointments_cancel_token ON appointments(cancel_token);
CREATE INDEX IF NOT EXISTS idx_time_blocks_date ON time_blocks(date);
CREATE INDEX IF NOT EXISTS idx_clients_phone ON clients(phone);
