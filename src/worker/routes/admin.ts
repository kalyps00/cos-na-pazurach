import { Hono } from 'hono';
import type { AddonSnapshot, ClientRow, ServiceItem } from '../../shared/types';
import type { Env } from '../types';
import {
  getActiveAppointmentsInRange,
  getAllAppointmentsForDate,
  getAppointmentById,
  getDayOverridesInRange,
  getSettings,
  getTimeBlocksInRange,
  getWorkingHours,
  listAddons,
  listServices,
  resolveDayWindow,
  updateSettings,
  upsertClientByPhone,
} from '../db/queries';
import { hasTimeConflict, listDateRange } from '../domain/slots';
import { addDays, getDayOfWeek, getNowInWarsaw, isValidDateStr } from '../domain/time';
import {
  addonUpsertSchema,
  adminCreateAppointmentSchema,
  adminLoginSchema,
  adminUpdateAppointmentSchema,
  clientUpdateSchema,
  dayOverrideUpsertSchema,
  serviceUpsertSchema,
  settingsUpdateSchema,
  timeBlockCreateSchema,
  workingHoursUpdateSchema,
} from '../domain/validation';
import {
  clearAdminSessionCookie,
  generateCancelToken,
  isAdminAuthenticated,
  setAdminSessionCookie,
  verifyAdminPassword,
} from '../services/auth';
import { sendTelegramMessage } from '../services/telegram';

export const adminRoutes = new Hono<{ Bindings: Env }>();

adminRoutes.get('/me', async (c) => {
  const authenticated = await isAdminAuthenticated(c);
  return c.json({ authenticated });
});

adminRoutes.post('/login', async (c) => {
  let raw: unknown;
  try {
    raw = await c.req.json();
  } catch {
    return c.json({ error: 'Nieprawidłowy JSON' }, 400);
  }
  const parsed = adminLoginSchema.safeParse(raw);
  if (!parsed.success) {
    return c.json({ error: 'Podaj hasło' }, 400);
  }
  const ok = await verifyAdminPassword(c.env, parsed.data.password);
  if (!ok) {
    return c.json({ error: 'Nieprawidłowe hasło do panelu stylistki' }, 401);
  }
  await setAdminSessionCookie(c);
  return c.json({ ok: true });
});

adminRoutes.post('/logout', (c) => {
  clearAdminSessionCookie(c);
  return c.json({ ok: true });
});

// Middleware autoryzacji dla wszystkich poniższych endpointów /api/admin/*
adminRoutes.use('*', async (c, next) => {
  const path = c.req.path;
  if (
    path.endsWith('/admin/me') ||
    path.endsWith('/admin/login') ||
    path.endsWith('/admin/logout')
  ) {
    return next();
  }
  const ok = await isAdminAuthenticated(c);
  if (!ok) {
    return c.json({ error: 'Wymagane logowanie do panelu stylistki' }, 401);
  }
  return next();
});

// === WIDOK DNIA ===
adminRoutes.get('/day', async (c) => {
  const rawDate = c.req.query('date');
  const date = rawDate && isValidDateStr(rawDate) ? rawDate : getNowInWarsaw().date;

  // Wyznacz poniedziałek tygodnia zawierającego `date` (do paska 7 dni w nagłówku)
  const dow = getDayOfWeek(date);
  const mondayOffset = dow === 0 ? -6 : 1 - dow;
  const weekStart = addDays(date, mondayOffset);
  const weekEnd = addDays(weekStart, 6);

  const [workingHours, weekOverrides, appointments, blocks, weekAppts, settings] = await Promise.all([
    getWorkingHours(c.env.DB),
    getDayOverridesInRange(c.env.DB, weekStart, weekEnd),
    getAllAppointmentsForDate(c.env.DB, date),
    getTimeBlocksInRange(c.env.DB, date, date),
    getActiveAppointmentsInRange(c.env.DB, weekStart, weekEnd),
    getSettings(c.env.DB),
  ]);

  const whMap = new Map(workingHours.map((w) => [w.day_of_week, w]));
  const overrideMap = new Map(weekOverrides.map((o) => [o.date, o]));
  const window = resolveDayWindow(date, whMap, overrideMap.get(date));

  const countByDate = new Map<string, number>();
  for (const a of weekAppts) {
    countByDate.set(a.date, (countByDate.get(a.date) ?? 0) + 1);
  }

  const week_days = listDateRange(weekStart, 7).map((d) => {
    const w = resolveDayWindow(d, whMap, overrideMap.get(d));
    return {
      date: d,
      count: countByDate.get(d) ?? 0,
      is_working: w.isWorking,
    };
  });

  const activeDayAppts = appointments.filter(
    (a) => a.status === 'confirmed' || a.status === 'completed',
  );

  return c.json({
    date,
    today: getNowInWarsaw().date,
    window,
    override: overrideMap.get(date) ?? null,
    appointments,
    blocks,
    week_days,
    sms_template: settings.sms_template,
    buffer_min: settings.buffer_min,
    stats: {
      active_count: activeDayAppts.length,
      total_minutes: activeDayAppts.reduce((acc, a) => acc + a.total_duration_min, 0),
      total_revenue_pln: activeDayAppts.reduce((acc, a) => acc + a.total_price_pln, 0),
    },
  });
});

// === RĘCZNE DODANIE WIZYTY PRZEZ STYLISTKĘ ===
adminRoutes.post('/appointments', async (c) => {
  const raw = await c.req.json().catch(() => null);
  const parsed = adminCreateAppointmentSchema.safeParse(raw);
  if (!parsed.success) {
    return c.json({ error: parsed.error.issues[0]?.message || 'Nieprawidłowe dane' }, 400);
  }
  const body = parsed.data;
  const settings = await getSettings(c.env.DB);

  let serviceName = body.custom_service_name || 'Wizyta indywidualna';
  let baseDuration = body.duration_min ?? 60;
  let basePrice = body.price_pln ?? 0;

  if (body.service_id) {
    const svc = await c.env.DB.prepare('SELECT * FROM services WHERE id = ?')
      .bind(body.service_id)
      .first<ServiceItem>();
    if (svc) {
      serviceName = svc.name;
      baseDuration = body.duration_min ?? svc.duration_min;
      basePrice = body.price_pln ?? svc.price_pln;
    }
  }

  const allAddons = await listAddons(c.env.DB, false);
  const addonMap = new Map(allAddons.map((a) => [a.id, a]));
  const selectedAddons: AddonSnapshot[] = [];
  for (const id of Array.from(new Set(body.addon_ids))) {
    const addon = addonMap.get(id);
    if (addon) {
      selectedAddons.push({
        id: addon.id,
        name: addon.name,
        duration_min: addon.duration_min,
        price_pln: addon.price_pln,
      });
    }
  }

  const totalDuration =
    body.duration_min !== undefined
      ? body.duration_min
      : baseDuration + selectedAddons.reduce((acc, a) => acc + a.duration_min, 0);
  const totalPrice =
    body.price_pln !== undefined
      ? body.price_pln
      : basePrice + selectedAddons.reduce((acc, a) => acc + a.price_pln, 0);
  const endMin = body.start_min + totalDuration;

  if (!body.force_overlap) {
    const [existingAppts, blocks] = await Promise.all([
      getActiveAppointmentsInRange(c.env.DB, body.date, body.date),
      getTimeBlocksInRange(c.env.DB, body.date, body.date),
    ]);
    if (hasTimeConflict(body.start_min, endMin, settings.buffer_min, existingAppts, blocks)) {
      return c.json(
        {
          error:
            'Ta godzina nakłada się na inną wizytę lub przerwę. Zaznacz „Zezwól na nałożenie”, jeśli chcesz wpisać mimo to.',
          conflict: true,
        },
        409,
      );
    }
  }

  const client = await upsertClientByPhone(c.env.DB, {
    phone: body.client_phone,
    name: body.client_name,
    email: body.client_email,
  });

  const cancelToken = generateCancelToken();
  const inserted = await c.env.DB.prepare(
    `INSERT INTO appointments (
       client_id, date, start_min, end_min, buffer_min,
       service_id, service_name_snapshot, addons_json,
       total_duration_min, total_price_pln, status,
       client_note, stylist_note, source, cancel_token
     )
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'confirmed', ?, ?, 'manual', ?)
     RETURNING id`,
  )
    .bind(
      client.id,
      body.date,
      body.start_min,
      endMin,
      settings.buffer_min,
      body.service_id ?? null,
      serviceName,
      JSON.stringify(selectedAddons),
      totalDuration,
      totalPrice,
      body.client_note,
      body.stylist_note,
      cancelToken,
    )
    .first<{ id: number }>();

  const full = inserted ? await getAppointmentById(c.env.DB, inserted.id) : null;
  return c.json(full, 201);
});

adminRoutes.patch('/appointments/:id', async (c) => {
  const id = Number(c.req.param('id'));
  const existing = await getAppointmentById(c.env.DB, id);
  if (!existing) return c.json({ error: 'Nie znaleziono wizyty' }, 404);

  const raw = await c.req.json().catch(() => null);
  const parsed = adminUpdateAppointmentSchema.safeParse(raw);
  if (!parsed.success) {
    return c.json({ error: parsed.error.issues[0]?.message || 'Nieprawidłowe dane' }, 400);
  }
  const body = parsed.data;

  const nextDate = body.date ?? existing.date;
  const nextStart = body.start_min ?? existing.start_min;
  const nextDuration = body.total_duration_min ?? existing.total_duration_min;
  const nextBuffer = body.buffer_min ?? existing.buffer_min;
  const nextEnd = nextStart + nextDuration;
  const nextPrice = body.total_price_pln ?? existing.total_price_pln;
  const nextServiceName = body.service_name_snapshot ?? existing.service_name_snapshot;
  const nextStatus = body.status ?? existing.status;
  const nextClientNote = body.client_note ?? existing.client_note;
  const nextStylistNote = body.stylist_note ?? existing.stylist_note;

  await c.env.DB.prepare(
    `UPDATE appointments
     SET date = ?, start_min = ?, end_min = ?, buffer_min = ?, total_duration_min = ?,
         total_price_pln = ?, service_name_snapshot = ?, status = ?,
         client_note = ?, stylist_note = ?,
         manual_reminder_sent_at = CASE WHEN ? = 1 THEN datetime('now') ELSE manual_reminder_sent_at END,
         updated_at = datetime('now')
     WHERE id = ?`,
  )
    .bind(
      nextDate,
      nextStart,
      nextEnd,
      nextBuffer,
      nextDuration,
      nextPrice,
      nextServiceName,
      nextStatus,
      nextClientNote,
      nextStylistNote,
      body.mark_manual_reminder_sent ? 1 : 0,
      id,
    )
    .run();

  // Aktualizacja licznika nieobecności (no-show) u klientki
  if (existing.status !== 'no_show' && nextStatus === 'no_show') {
    await c.env.DB.prepare(
      `UPDATE clients SET no_show_count = no_show_count + 1, updated_at = datetime('now') WHERE id = ?`,
    )
      .bind(existing.client_id)
      .run();
  } else if (existing.status === 'no_show' && nextStatus !== 'no_show') {
    await c.env.DB.prepare(
      `UPDATE clients SET no_show_count = MAX(0, no_show_count - 1), updated_at = datetime('now') WHERE id = ?`,
    )
      .bind(existing.client_id)
      .run();
  }

  const updated = await getAppointmentById(c.env.DB, id);
  return c.json(updated);
});

adminRoutes.delete('/appointments/:id', async (c) => {
  const id = Number(c.req.param('id'));
  await c.env.DB.prepare('DELETE FROM appointments WHERE id = ?').bind(id).run();
  return c.json({ ok: true });
});

// === BLOKADY CZASU (PRZERWY) ===
adminRoutes.post('/blocks', async (c) => {
  const raw = await c.req.json().catch(() => null);
  const parsed = timeBlockCreateSchema.safeParse(raw);
  if (!parsed.success) {
    return c.json({ error: parsed.error.issues[0]?.message || 'Nieprawidłowe dane blokady' }, 400);
  }
  const b = parsed.data;
  const inserted = await c.env.DB.prepare(
    `INSERT INTO time_blocks (date, start_min, end_min, reason)
     VALUES (?, ?, ?, ?) RETURNING *`,
  )
    .bind(b.date, b.start_min, b.end_min, b.reason)
    .first();
  return c.json(inserted, 201);
});

adminRoutes.delete('/blocks/:id', async (c) => {
  const id = Number(c.req.param('id'));
  await c.env.DB.prepare('DELETE FROM time_blocks WHERE id = ?').bind(id).run();
  return c.json({ ok: true });
});

// === USŁUGI I DODATKI ===
adminRoutes.get('/catalog', async (c) => {
  const [services, addons] = await Promise.all([
    listServices(c.env.DB, false),
    listAddons(c.env.DB, false),
  ]);
  return c.json({ services, addons });
});

adminRoutes.post('/services', async (c) => {
  const raw = await c.req.json().catch(() => null);
  const parsed = serviceUpsertSchema.safeParse(raw);
  if (!parsed.success) {
    return c.json({ error: parsed.error.issues[0]?.message || 'Nieprawidłowe dane usługi' }, 400);
  }
  const d = parsed.data;
  const row = await c.env.DB.prepare(
    `INSERT INTO services (name, description, category, duration_min, price_pln, image_url, sort_order, active)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?) RETURNING *`,
  )
    .bind(
      d.name,
      d.description,
      d.category,
      d.duration_min,
      d.price_pln,
      d.image_url,
      d.sort_order,
      d.active ? 1 : 0,
    )
    .first();
  return c.json(row, 201);
});

adminRoutes.put('/services/:id', async (c) => {
  const id = Number(c.req.param('id'));
  const raw = await c.req.json().catch(() => null);
  const parsed = serviceUpsertSchema.safeParse(raw);
  if (!parsed.success) {
    return c.json({ error: parsed.error.issues[0]?.message || 'Nieprawidłowe dane usługi' }, 400);
  }
  const d = parsed.data;
  const row = await c.env.DB.prepare(
    `UPDATE services
     SET name = ?, description = ?, category = ?, duration_min = ?, price_pln = ?, image_url = ?, sort_order = ?, active = ?
     WHERE id = ? RETURNING *`,
  )
    .bind(
      d.name,
      d.description,
      d.category,
      d.duration_min,
      d.price_pln,
      d.image_url,
      d.sort_order,
      d.active ? 1 : 0,
      id,
    )
    .first();
  if (!row) return c.json({ error: 'Nie znaleziono usługi' }, 404);
  return c.json(row);
});

adminRoutes.delete('/services/:id', async (c) => {
  const id = Number(c.req.param('id'));
  await c.env.DB.prepare('DELETE FROM services WHERE id = ?').bind(id).run();
  return c.json({ ok: true });
});

adminRoutes.post('/addons', async (c) => {
  const raw = await c.req.json().catch(() => null);
  const parsed = addonUpsertSchema.safeParse(raw);
  if (!parsed.success) {
    return c.json({ error: parsed.error.issues[0]?.message || 'Nieprawidłowe dane dodatku' }, 400);
  }
  const d = parsed.data;
  const row = await c.env.DB.prepare(
    `INSERT INTO addons (name, description, duration_min, price_pln, image_url, sort_order, active)
     VALUES (?, ?, ?, ?, ?, ?, ?) RETURNING *`,
  )
    .bind(d.name, d.description, d.duration_min, d.price_pln, d.image_url, d.sort_order, d.active ? 1 : 0)
    .first();
  return c.json(row, 201);
});

adminRoutes.put('/addons/:id', async (c) => {
  const id = Number(c.req.param('id'));
  const raw = await c.req.json().catch(() => null);
  const parsed = addonUpsertSchema.safeParse(raw);
  if (!parsed.success) {
    return c.json({ error: parsed.error.issues[0]?.message || 'Nieprawidłowe dane dodatku' }, 400);
  }
  const d = parsed.data;
  const row = await c.env.DB.prepare(
    `UPDATE addons
     SET name = ?, description = ?, duration_min = ?, price_pln = ?, image_url = ?, sort_order = ?, active = ?
     WHERE id = ? RETURNING *`,
  )
    .bind(
      d.name,
      d.description,
      d.duration_min,
      d.price_pln,
      d.image_url,
      d.sort_order,
      d.active ? 1 : 0,
      id,
    )
    .first();
  if (!row) return c.json({ error: 'Nie znaleziono dodatku' }, 404);
  return c.json(row);
});

adminRoutes.delete('/addons/:id', async (c) => {
  const id = Number(c.req.param('id'));
  await c.env.DB.prepare('DELETE FROM addons WHERE id = ?').bind(id).run();
  return c.json({ ok: true });
});

// === BAZA KLIENTEK (CRM) ===
adminRoutes.get('/clients', async (c) => {
  const q = (c.req.query('q') || '').trim().toLowerCase();
  const { results } = await c.env.DB.prepare(
    `SELECT c.*,
            COUNT(CASE WHEN a.status != 'cancelled' THEN 1 END) AS appointment_count,
            MAX(CASE WHEN a.status IN ('confirmed', 'completed') THEN a.date END) AS last_visit_date
     FROM clients c
     LEFT JOIN appointments a ON a.client_id = c.id
     GROUP BY c.id
     ORDER BY c.name ASC`,
  ).all<ClientRow>();

  const filtered = q
    ? results.filter(
        (cl) =>
          cl.name.toLowerCase().includes(q) ||
          cl.phone.toLowerCase().includes(q) ||
          cl.notes.toLowerCase().includes(q),
      )
    : results;

  return c.json({ clients: filtered });
});

adminRoutes.get('/clients/:id', async (c) => {
  const id = Number(c.req.param('id'));
  const client = await c.env.DB.prepare('SELECT * FROM clients WHERE id = ?')
    .bind(id)
    .first<ClientRow>();
  if (!client) return c.json({ error: 'Nie znaleziono klientki' }, 404);

  const { results: appointments } = await c.env.DB.prepare(
    'SELECT * FROM appointments WHERE client_id = ? ORDER BY date DESC, start_min DESC LIMIT 50',
  )
    .bind(id)
    .all();

  return c.json({ client, appointments });
});

adminRoutes.patch('/clients/:id', async (c) => {
  const id = Number(c.req.param('id'));
  const raw = await c.req.json().catch(() => null);
  const parsed = clientUpdateSchema.safeParse(raw);
  if (!parsed.success) {
    return c.json({ error: parsed.error.issues[0]?.message || 'Nieprawidłowe dane klientki' }, 400);
  }
  const existing = await c.env.DB.prepare('SELECT * FROM clients WHERE id = ?')
    .bind(id)
    .first<ClientRow>();
  if (!existing) return c.json({ error: 'Nie znaleziono klientki' }, 404);

  const nextName = parsed.data.name ?? existing.name;
  const nextEmail = parsed.data.email ?? existing.email;
  const nextNotes = parsed.data.notes ?? existing.notes;

  const updated = await c.env.DB.prepare(
    `UPDATE clients SET name = ?, email = ?, notes = ?, updated_at = datetime('now') WHERE id = ? RETURNING *`,
  )
    .bind(nextName, nextEmail, nextNotes, id)
    .first<ClientRow>();
  return c.json(updated);
});

// === GRAFIK I WYJĄTKI ===
adminRoutes.get('/schedule', async (c) => {
  const today = getNowInWarsaw().date;
  const [working_hours, overrides] = await Promise.all([
    getWorkingHours(c.env.DB),
    getDayOverridesInRange(c.env.DB, today, addDays(today, 180)),
  ]);
  return c.json({ working_hours, overrides });
});

adminRoutes.put('/working-hours', async (c) => {
  const raw = await c.req.json().catch(() => null);
  const parsed = workingHoursUpdateSchema.safeParse(raw);
  if (!parsed.success) {
    return c.json({ error: parsed.error.issues[0]?.message || 'Nieprawidłowe godziny pracy' }, 400);
  }
  const stmts = parsed.data.map((d) =>
    c.env.DB.prepare(
      `INSERT INTO working_hours (day_of_week, is_working, start_min, end_min)
       VALUES (?, ?, ?, ?)
       ON CONFLICT(day_of_week) DO UPDATE SET
         is_working = excluded.is_working,
         start_min = excluded.start_min,
         end_min = excluded.end_min`,
    ).bind(d.day_of_week, d.is_working ? 1 : 0, d.start_min, d.end_min),
  );
  await c.env.DB.batch(stmts);
  return c.json({ working_hours: await getWorkingHours(c.env.DB) });
});

adminRoutes.put('/overrides', async (c) => {
  const raw = await c.req.json().catch(() => null);
  const parsed = dayOverrideUpsertSchema.safeParse(raw);
  if (!parsed.success) {
    return c.json({ error: parsed.error.issues[0]?.message || 'Nieprawidłowe dane wyjątku' }, 400);
  }
  const d = parsed.data;
  const row = await c.env.DB.prepare(
    `INSERT INTO day_overrides (date, is_working, start_min, end_min, note)
     VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(date) DO UPDATE SET
       is_working = excluded.is_working,
       start_min = excluded.start_min,
       end_min = excluded.end_min,
       note = excluded.note
     RETURNING *`,
  )
    .bind(d.date, d.is_working ? 1 : 0, d.start_min ?? null, d.end_min ?? null, d.note)
    .first();
  return c.json(row);
});

adminRoutes.delete('/overrides/:date', async (c) => {
  const date = c.req.param('date');
  await c.env.DB.prepare('DELETE FROM day_overrides WHERE date = ?').bind(date).run();
  return c.json({ ok: true });
});

// === USTAWIENIA I TEST TELEGRAM ===
adminRoutes.get('/settings', async (c) => {
  const settings = await getSettings(c.env.DB);
  return c.json({
    settings,
    integrations: {
      telegram_configured: Boolean(c.env.TELEGRAM_BOT_TOKEN && c.env.TELEGRAM_CHAT_ID),
      email_provider: c.env.RESEND_API_KEY
        ? 'resend'
        : c.env.BREVO_API_KEY
          ? 'brevo'
          : 'none',
    },
  });
});

adminRoutes.put('/settings', async (c) => {
  const raw = await c.req.json().catch(() => null);
  const parsed = settingsUpdateSchema.safeParse(raw);
  if (!parsed.success) {
    return c.json({ error: parsed.error.issues[0]?.message || 'Nieprawidłowe ustawienia' }, 400);
  }
  const settings = await updateSettings(c.env.DB, parsed.data);
  return c.json({ settings });
});

adminRoutes.post('/test-telegram', async (c) => {
  if (!c.env.TELEGRAM_BOT_TOKEN || !c.env.TELEGRAM_CHAT_ID) {
    return c.json(
      { error: 'Skonfiguruj najpierw TELEGRAM_BOT_TOKEN i TELEGRAM_CHAT_ID w sekretach Cloudflare.' },
      400,
    );
  }
  const ok = await sendTelegramMessage(
    c.env,
    '💅 <b>Test powiadomień — Coś na pazurach</b>\nWszystko działa poprawnie! Tu będą przychodzić powiadomienia o nowych wizytach i poranny plan dnia.',
  );
  if (!ok) {
    return c.json({ error: 'Telegram odrzucił żądanie — sprawdź token bota i Chat ID.' }, 502);
  }
  return c.json({ ok: true });
});

// === STATYSTYKI MIESIĘCZNE ===
adminRoutes.get('/stats', async (c) => {
  const rawMonth = (c.req.query('month') || '').trim();
  const month = /^\d{4}-\d{2}$/.test(rawMonth)
    ? rawMonth
    : getNowInWarsaw().date.slice(0, 7);

  const { results: rows } = await c.env.DB.prepare(
    `SELECT id, client_id, date, service_name_snapshot, total_duration_min, total_price_pln, status
     FROM appointments
     WHERE date LIKE ?
     ORDER BY date ASC, start_min ASC`,
  )
    .bind(`${month}-%`)
    .all<{
      id: number;
      client_id: number;
      date: string;
      service_name_snapshot: string;
      total_duration_min: number;
      total_price_pln: number;
      status: 'confirmed' | 'completed' | 'cancelled' | 'no_show';
    }>();

  let activeCount = 0;
  let completedCount = 0;
  let confirmedCount = 0;
  let cancelledCount = 0;
  let noShowCount = 0;
  let totalRevenuePln = 0;
  let completedRevenuePln = 0;
  let totalMinutes = 0;

  const clientIds = new Set<number>();
  const serviceMap = new Map<string, { name: string; count: number; revenue_pln: number }>();
  const dayMap = new Map<string, { date: string; count: number; revenue_pln: number }>();

  for (const r of rows) {
    if (r.status === 'cancelled') {
      cancelledCount += 1;
      continue;
    }
    if (r.status === 'no_show') {
      noShowCount += 1;
      continue;
    }

    activeCount += 1;
    totalRevenuePln += r.total_price_pln;
    totalMinutes += r.total_duration_min;
    clientIds.add(r.client_id);

    if (r.status === 'completed') {
      completedCount += 1;
      completedRevenuePln += r.total_price_pln;
    } else {
      confirmedCount += 1;
    }

    const svc = serviceMap.get(r.service_name_snapshot) ?? {
      name: r.service_name_snapshot,
      count: 0,
      revenue_pln: 0,
    };
    svc.count += 1;
    svc.revenue_pln += r.total_price_pln;
    serviceMap.set(r.service_name_snapshot, svc);

    const day = dayMap.get(r.date) ?? { date: r.date, count: 0, revenue_pln: 0 };
    day.count += 1;
    day.revenue_pln += r.total_price_pln;
    dayMap.set(r.date, day);
  }

  const topServices = Array.from(serviceMap.values()).sort(
    (a, b) => b.count - a.count || b.revenue_pln - a.revenue_pln,
  );
  const daily = Array.from(dayMap.values()).sort((a, b) => a.date.localeCompare(b.date));

  return c.json({
    month,
    summary: {
      active_count: activeCount,
      completed_count: completedCount,
      confirmed_count: confirmedCount,
      cancelled_count: cancelledCount,
      no_show_count: noShowCount,
      total_revenue_pln: totalRevenuePln,
      completed_revenue_pln: completedRevenuePln,
      total_minutes: totalMinutes,
      unique_clients: clientIds.size,
    },
    top_services: topServices,
    daily,
  });
});
