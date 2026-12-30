import type {
  AddonItem,
  AddonSnapshot,
  AppointmentRow,
  ClientRow,
  DayOverrideRow,
  PublicStudioInfo,
  ServiceItem,
  SlotMode,
  StudioSettings,
  TimeBlockRow,
  WorkingHourRow,
} from '../../shared/types';
import type { BusyInterval, DayScheduleWindow } from '../domain/slots';
import { getDayOfWeek, normalizePolishPhone } from '../domain/time';

const DEFAULT_SETTINGS: StudioSettings = {
  studio_name: 'Coś na pazurach',
  studio_subtitle: 'Stylizacja paznokci · Zapisy online',
  studio_address: '',
  studio_phone: '',
  instagram_handle: '',
  instagram_highlights_url: '',
  gallery_urls: [],
  welcome_message:
    'Wybierz usługę, ewentualne dodatki i dogodny termin. W razie pytań pisz na Instagramie!',
  buffer_min: 15,
  slot_mode: 'anti_gap',
  fixed_slots: ['09:00', '11:00', '13:30', '15:30'],
  min_useful_gap_min: 60,
  min_lead_hours: 2,
  max_advance_days: 45,
  cancel_limit_hours: 24,
  daily_brief_hour: 7,
  daily_brief_enabled: true,
  sms_template:
    'Hej {imie}! Przypominam o wizycie w Coś na pazurach: {data} o godz. {godzina} ({usluga}). Do zobaczenia! 💅',
};

export async function getSettings(db: D1Database): Promise<StudioSettings> {
  const { results } = await db
    .prepare('SELECT key, value FROM settings')
    .all<{ key: string; value: string }>();

  const map = new Map(results.map((r) => [r.key, r.value]));
  const num = (k: string, fallback: number) => {
    const raw = map.get(k);
    if (raw === undefined) return fallback;
    const parsed = Number(raw);
    return Number.isFinite(parsed) ? parsed : fallback;
  };

  let fixedSlots = DEFAULT_SETTINGS.fixed_slots;
  const rawFixed = map.get('fixed_slots_json');
  if (rawFixed) {
    try {
      const parsed = JSON.parse(rawFixed);
      if (Array.isArray(parsed)) {
        fixedSlots = parsed.filter((v): v is string => typeof v === 'string');
      }
    } catch {
      // zachowaj domyślne
    }
  }

  let galleryUrls = DEFAULT_SETTINGS.gallery_urls;
  const rawGallery = map.get('gallery_urls_json');
  if (rawGallery) {
    try {
      const parsed = JSON.parse(rawGallery);
      if (Array.isArray(parsed)) {
        galleryUrls = parsed.filter((v): v is string => typeof v === 'string' && v.trim() !== '');
      }
    } catch {
      // zachowaj domyślne
    }
  }

  const slotModeRaw = map.get('slot_mode');
  const slot_mode: SlotMode =
    slotModeRaw === 'anti_gap' || slotModeRaw === 'interval_30' || slotModeRaw === 'fixed'
      ? slotModeRaw
      : DEFAULT_SETTINGS.slot_mode;

  return {
    studio_name: map.get('studio_name') ?? DEFAULT_SETTINGS.studio_name,
    studio_subtitle: map.get('studio_subtitle') ?? DEFAULT_SETTINGS.studio_subtitle,
    studio_address: map.get('studio_address') ?? DEFAULT_SETTINGS.studio_address,
    studio_phone: map.get('studio_phone') ?? DEFAULT_SETTINGS.studio_phone,
    instagram_handle: map.get('instagram_handle') ?? DEFAULT_SETTINGS.instagram_handle,
    instagram_highlights_url:
      map.get('instagram_highlights_url') ?? DEFAULT_SETTINGS.instagram_highlights_url,
    gallery_urls: galleryUrls,
    welcome_message: map.get('welcome_message') ?? DEFAULT_SETTINGS.welcome_message,
    buffer_min: num('buffer_min', DEFAULT_SETTINGS.buffer_min),
    slot_mode,
    fixed_slots: fixedSlots,
    min_useful_gap_min: num('min_useful_gap_min', DEFAULT_SETTINGS.min_useful_gap_min),
    min_lead_hours: num('min_lead_hours', DEFAULT_SETTINGS.min_lead_hours),
    max_advance_days: num('max_advance_days', DEFAULT_SETTINGS.max_advance_days),
    cancel_limit_hours: num('cancel_limit_hours', DEFAULT_SETTINGS.cancel_limit_hours),
    daily_brief_hour: num('daily_brief_hour', DEFAULT_SETTINGS.daily_brief_hour),
    daily_brief_enabled: (map.get('daily_brief_enabled') ?? '1') === '1',
    sms_template: map.get('sms_template') ?? DEFAULT_SETTINGS.sms_template,
  };
}

export function toPublicStudioInfo(settings: StudioSettings): PublicStudioInfo {
  return {
    studio_name: settings.studio_name,
    studio_subtitle: settings.studio_subtitle,
    studio_address: settings.studio_address,
    studio_phone: settings.studio_phone,
    instagram_handle: settings.instagram_handle,
    instagram_highlights_url: settings.instagram_highlights_url,
    gallery_urls: settings.gallery_urls,
    welcome_message: settings.welcome_message,
    max_advance_days: settings.max_advance_days,
    cancel_limit_hours: settings.cancel_limit_hours,
    slot_mode: settings.slot_mode,
  };
}

export async function updateSettings(
  db: D1Database,
  patch: Partial<StudioSettings>,
): Promise<StudioSettings> {
  const entries: Array<[string, string]> = [];
  if (patch.studio_name !== undefined) entries.push(['studio_name', patch.studio_name]);
  if (patch.studio_subtitle !== undefined) entries.push(['studio_subtitle', patch.studio_subtitle]);
  if (patch.studio_address !== undefined) entries.push(['studio_address', patch.studio_address]);
  if (patch.studio_phone !== undefined) entries.push(['studio_phone', patch.studio_phone]);
  if (patch.instagram_handle !== undefined) entries.push(['instagram_handle', patch.instagram_handle]);
  if (patch.instagram_highlights_url !== undefined)
    entries.push(['instagram_highlights_url', patch.instagram_highlights_url]);
  if (patch.gallery_urls !== undefined)
    entries.push(['gallery_urls_json', JSON.stringify(patch.gallery_urls)]);
  if (patch.welcome_message !== undefined) entries.push(['welcome_message', patch.welcome_message]);
  if (patch.buffer_min !== undefined) entries.push(['buffer_min', String(patch.buffer_min)]);
  if (patch.slot_mode !== undefined) entries.push(['slot_mode', patch.slot_mode]);
  if (patch.fixed_slots !== undefined)
    entries.push(['fixed_slots_json', JSON.stringify(patch.fixed_slots)]);
  if (patch.min_useful_gap_min !== undefined)
    entries.push(['min_useful_gap_min', String(patch.min_useful_gap_min)]);
  if (patch.min_lead_hours !== undefined)
    entries.push(['min_lead_hours', String(patch.min_lead_hours)]);
  if (patch.max_advance_days !== undefined)
    entries.push(['max_advance_days', String(patch.max_advance_days)]);
  if (patch.cancel_limit_hours !== undefined)
    entries.push(['cancel_limit_hours', String(patch.cancel_limit_hours)]);
  if (patch.daily_brief_hour !== undefined)
    entries.push(['daily_brief_hour', String(patch.daily_brief_hour)]);
  if (patch.daily_brief_enabled !== undefined)
    entries.push(['daily_brief_enabled', patch.daily_brief_enabled ? '1' : '0']);
  if (patch.sms_template !== undefined) entries.push(['sms_template', patch.sms_template]);

  if (entries.length > 0) {
    const stmts = entries.map(([k, v]) =>
      db
        .prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value')
        .bind(k, v),
    );
    await db.batch(stmts);
  }
  return getSettings(db);
}

export async function listServices(db: D1Database, onlyActive = false): Promise<ServiceItem[]> {
  const sql = onlyActive
    ? 'SELECT * FROM services WHERE active = 1 ORDER BY sort_order ASC, id ASC'
    : 'SELECT * FROM services ORDER BY sort_order ASC, id ASC';
  const { results } = await db.prepare(sql).all<ServiceItem>();
  return results;
}

export async function listAddons(db: D1Database, onlyActive = false): Promise<AddonItem[]> {
  const sql = onlyActive
    ? 'SELECT * FROM addons WHERE active = 1 ORDER BY sort_order ASC, id ASC'
    : 'SELECT * FROM addons ORDER BY sort_order ASC, id ASC';
  const { results } = await db.prepare(sql).all<AddonItem>();
  return results;
}

export async function getWorkingHours(db: D1Database): Promise<WorkingHourRow[]> {
  const { results } = await db
    .prepare('SELECT * FROM working_hours ORDER BY day_of_week ASC')
    .all<WorkingHourRow>();
  return results;
}

export async function getDayOverridesInRange(
  db: D1Database,
  fromDate: string,
  toDate: string,
): Promise<DayOverrideRow[]> {
  const { results } = await db
    .prepare('SELECT * FROM day_overrides WHERE date >= ? AND date <= ? ORDER BY date ASC')
    .bind(fromDate, toDate)
    .all<DayOverrideRow>();
  return results;
}

export async function getTimeBlocksInRange(
  db: D1Database,
  fromDate: string,
  toDate: string,
): Promise<TimeBlockRow[]> {
  const { results } = await db
    .prepare(
      'SELECT * FROM time_blocks WHERE date >= ? AND date <= ? ORDER BY date ASC, start_min ASC',
    )
    .bind(fromDate, toDate)
    .all<TimeBlockRow>();
  return results;
}

export async function getActiveAppointmentsInRange(
  db: D1Database,
  fromDate: string,
  toDate: string,
): Promise<AppointmentRow[]> {
  const { results } = await db
    .prepare(
      `SELECT a.*, c.name AS client_name, c.phone AS client_phone, c.email AS client_email,
              c.notes AS client_notes, c.no_show_count AS client_no_show_count
       FROM appointments a
       JOIN clients c ON c.id = a.client_id
       WHERE a.date >= ? AND a.date <= ? AND a.status IN ('confirmed', 'completed')
       ORDER BY a.date ASC, a.start_min ASC`,
    )
    .bind(fromDate, toDate)
    .all<AppointmentRow>();
  return results;
}

export async function getAllAppointmentsForDate(
  db: D1Database,
  date: string,
): Promise<AppointmentRow[]> {
  const { results } = await db
    .prepare(
      `SELECT a.*, c.name AS client_name, c.phone AS client_phone, c.email AS client_email,
              c.notes AS client_notes, c.no_show_count AS client_no_show_count
       FROM appointments a
       JOIN clients c ON c.id = a.client_id
       WHERE a.date = ?
       ORDER BY a.start_min ASC, a.id ASC`,
    )
    .bind(date)
    .all<AppointmentRow>();
  return results;
}

export async function getAppointmentByToken(
  db: D1Database,
  token: string,
): Promise<AppointmentRow | null> {
  const row = await db
    .prepare(
      `SELECT a.*, c.name AS client_name, c.phone AS client_phone, c.email AS client_email,
              c.notes AS client_notes, c.no_show_count AS client_no_show_count
       FROM appointments a
       JOIN clients c ON c.id = a.client_id
       WHERE a.cancel_token = ?`,
    )
    .bind(token)
    .first<AppointmentRow>();
  return row ?? null;
}

export async function getAppointmentById(
  db: D1Database,
  id: number,
): Promise<AppointmentRow | null> {
  const row = await db
    .prepare(
      `SELECT a.*, c.name AS client_name, c.phone AS client_phone, c.email AS client_email,
              c.notes AS client_notes, c.no_show_count AS client_no_show_count
       FROM appointments a
       JOIN clients c ON c.id = a.client_id
       WHERE a.id = ?`,
    )
    .bind(id)
    .first<AppointmentRow>();
  return row ?? null;
}

export function resolveDayWindow(
  date: string,
  workingHoursMap: Map<number, WorkingHourRow>,
  override?: DayOverrideRow,
): DayScheduleWindow {
  if (override) {
    return {
      isWorking: override.is_working === 1,
      startMin: override.start_min ?? 540,
      endMin: override.end_min ?? 1080,
      note: override.note || undefined,
    };
  }
  const dow = getDayOfWeek(date);
  const wh = workingHoursMap.get(dow);
  if (!wh) {
    return { isWorking: false, startMin: 540, endMin: 1080 };
  }
  return {
    isWorking: wh.is_working === 1,
    startMin: wh.start_min,
    endMin: wh.end_min,
  };
}

export function buildBusyIntervalsForDay(
  appointments: AppointmentRow[],
  blocks: TimeBlockRow[],
): BusyInterval[] {
  const result: BusyInterval[] = [];
  for (const a of appointments) {
    result.push({
      start_min: a.start_min,
      end_min: a.end_min + a.buffer_min,
      kind: 'appointment',
    });
  }
  for (const b of blocks) {
    result.push({
      start_min: b.start_min,
      end_min: b.end_min,
      kind: 'block',
    });
  }
  return result;
}

export async function upsertClientByPhone(
  db: D1Database,
  input: { phone: string; name: string; email?: string },
): Promise<ClientRow> {
  const normalizedPhone = normalizePolishPhone(input.phone);
  const cleanEmail = (input.email || '').trim();
  const existing = await db
    .prepare('SELECT * FROM clients WHERE phone = ?')
    .bind(normalizedPhone)
    .first<ClientRow>();

  if (existing) {
    const nextEmail = cleanEmail !== '' ? cleanEmail : existing.email;
    const nextName = input.name.trim() || existing.name;
    await db
      .prepare(
        `UPDATE clients
         SET name = ?, email = ?, updated_at = datetime('now')
         WHERE id = ?`,
      )
      .bind(nextName, nextEmail, existing.id)
      .run();
    return { ...existing, name: nextName, email: nextEmail };
  }

  const inserted = await db
    .prepare(
      `INSERT INTO clients (phone, name, email)
       VALUES (?, ?, ?)
       RETURNING *`,
    )
    .bind(normalizedPhone, input.name.trim(), cleanEmail)
    .first<ClientRow>();

  if (!inserted) {
    throw new Error('Nie udało się zapisać danych klientki');
  }
  return inserted;
}

export function parseAddonsSnapshot(addonsJson: string): AddonSnapshot[] {
  try {
    const parsed = JSON.parse(addonsJson);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}
