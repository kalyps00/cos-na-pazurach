import { Hono } from 'hono';
import type {
  AddonSnapshot,
  BookingConfirmation,
  DayAvailabilitySummary,
  ServiceItem,
} from '../../shared/types';
import { parseInspoImages, serializeInspoImages } from '../../shared/inspo';
import type { Env } from '../types';
import {
  buildBusyIntervalsForDay,
  getActiveAppointmentsInRange,
  getAppointmentByToken,
  getDayOverridesInRange,
  getSettings,
  getTimeBlocksInRange,
  getWorkingHours,
  listAddons,
  listServices,
  parseAddonsSnapshot,
  resolveDayWindow,
  toPublicStudioInfo,
  upsertClientByPhone,
} from '../db/queries';
import { generateIcsEvent } from '../domain/ics';
import { computeAvailableSlots, hasTimeConflict, listDateRange } from '../domain/slots';
import {
  addDays,
  formatMinutes,
  getNowInWarsaw,
  isValidDateStr,
  warsawDateTimeToUtcDate,
} from '../domain/time';
import {
  createPublicBookingSchema,
  reschedulePublicBookingSchema,
  updateBookingInspoSchema,
} from '../domain/validation';
import { generateCancelToken } from '../services/auth';
import {
  sendBookingCancelledEmail,
  sendBookingConfirmationEmail,
  sendBookingRescheduledEmail,
} from '../services/email';
import {
  notifyStylistCancellation,
  notifyStylistNewBooking,
  notifyStylistReschedule,
} from '../services/telegram';

export const publicRoutes = new Hono<{ Bindings: Env }>();

function getPublicBaseUrl(env: Env, reqUrl: string): string {
  if (env.PUBLIC_URL && env.PUBLIC_URL.trim()) {
    return env.PUBLIC_URL.replace(/\/+$/, '');
  }
  const u = new URL(reqUrl);
  return `${u.protocol}//${u.host}`;
}

function runBackground(
  c: { executionCtx?: { waitUntil?: (p: Promise<unknown>) => void } },
  promise: Promise<unknown>,
): void {
  try {
    if (c.executionCtx && typeof c.executionCtx.waitUntil === 'function') {
      c.executionCtx.waitUntil(promise.catch((err) => console.error('[BG]', err)));
      return;
    }
  } catch {
    // Brak executionCtx w środowisku testowym
  }
  promise.catch((err) => console.error('[BG]', err));
}

function computeCanCancel(
  date: string,
  startMin: number,
  status: string,
  cancelLimitHours: number,
  now: Date = new Date(),
): boolean {
  if (status !== 'confirmed') return false;
  const startUtc = warsawDateTimeToUtcDate(date, startMin);
  const diffHours = (startUtc.getTime() - now.getTime()) / 3_600_000;
  return diffHours >= cancelLimitHours;
}

publicRoutes.get('/bootstrap', async (c) => {
  const [settings, services, addons] = await Promise.all([
    getSettings(c.env.DB),
    listServices(c.env.DB, true),
    listAddons(c.env.DB, true),
  ]);
  return c.json({
    studio: toPublicStudioInfo(settings),
    services,
    addons,
    today: getNowInWarsaw().date,
  });
});

publicRoutes.get('/availability', async (c) => {
  const durationMin = Math.max(15, Math.min(480, Number(c.req.query('duration_min') || 75)));
  const settings = await getSettings(c.env.DB);
  const now = new Date();
  const warsawNow = getNowInWarsaw(now);

  const rawFrom = c.req.query('from');
  const excludeToken = (c.req.query('exclude_token') || '').trim();
  const fromDate = rawFrom && isValidDateStr(rawFrom) ? rawFrom : warsawNow.date;
  const requestedDays = Number(c.req.query('days') || settings.max_advance_days + 1);
  const daysCount = Math.max(1, Math.min(62, requestedDays));
  const toDate = addDays(fromDate, daysCount - 1);

  const [workingHours, overrides, blocks, rawAppointments] = await Promise.all([
    getWorkingHours(c.env.DB),
    getDayOverridesInRange(c.env.DB, fromDate, toDate),
    getTimeBlocksInRange(c.env.DB, fromDate, toDate),
    getActiveAppointmentsInRange(c.env.DB, fromDate, toDate),
  ]);
  const appointments = excludeToken
    ? rawAppointments.filter((a) => a.cancel_token !== excludeToken)
    : rawAppointments;

  const whMap = new Map(workingHours.map((w) => [w.day_of_week, w]));
  const overrideMap = new Map(overrides.map((o) => [o.date, o]));

  const appointmentsByDate = new Map<string, typeof appointments>();
  for (const a of appointments) {
    const arr = appointmentsByDate.get(a.date) ?? [];
    arr.push(a);
    appointmentsByDate.set(a.date, arr);
  }
  const blocksByDate = new Map<string, typeof blocks>();
  for (const b of blocks) {
    const arr = blocksByDate.get(b.date) ?? [];
    arr.push(b);
    blocksByDate.set(b.date, arr);
  }

  const days: DayAvailabilitySummary[] = listDateRange(fromDate, daysCount).map((date) => {
    const window = resolveDayWindow(date, whMap, overrideMap.get(date));
    const busy = buildBusyIntervalsForDay(
      appointmentsByDate.get(date) ?? [],
      blocksByDate.get(date) ?? [],
    );
    const slots = computeAvailableSlots({
      date,
      durationMin,
      bufferMin: settings.buffer_min,
      slotMode: settings.slot_mode,
      fixedSlots: settings.fixed_slots,
      minUsefulGapMin: settings.min_useful_gap_min,
      minLeadHours: settings.min_lead_hours,
      maxAdvanceDays: settings.max_advance_days,
      window,
      busy,
      now,
    });
    return {
      date,
      available_count: slots.length,
      is_working: window.isWorking,
      note: window.note,
    };
  });

  return c.json({ from: fromDate, to: toDate, duration_min: durationMin, days });
});

publicRoutes.get('/slots', async (c) => {
  const date = c.req.query('date') || '';
  if (!isValidDateStr(date)) {
    return c.json({ error: 'Podaj poprawną datę (RRRR-MM-DD)' }, 400);
  }
  const durationMin = Math.max(15, Math.min(480, Number(c.req.query('duration_min') || 75)));
  const excludeToken = (c.req.query('exclude_token') || '').trim();
  const settings = await getSettings(c.env.DB);

  const [workingHours, overrides, blocks, rawAppointments] = await Promise.all([
    getWorkingHours(c.env.DB),
    getDayOverridesInRange(c.env.DB, date, date),
    getTimeBlocksInRange(c.env.DB, date, date),
    getActiveAppointmentsInRange(c.env.DB, date, date),
  ]);
  const appointments = excludeToken
    ? rawAppointments.filter((a) => a.cancel_token !== excludeToken)
    : rawAppointments;

  const whMap = new Map(workingHours.map((w) => [w.day_of_week, w]));
  const window = resolveDayWindow(date, whMap, overrides[0]);
  const busy = buildBusyIntervalsForDay(appointments, blocks);

  const slots = computeAvailableSlots({
    date,
    durationMin,
    bufferMin: settings.buffer_min,
    slotMode: settings.slot_mode,
    fixedSlots: settings.fixed_slots,
    minUsefulGapMin: settings.min_useful_gap_min,
    minLeadHours: settings.min_lead_hours,
    maxAdvanceDays: settings.max_advance_days,
    window,
    busy,
  });

  return c.json({
    date,
    is_working: window.isWorking,
    note: window.note,
    slot_mode: settings.slot_mode,
    slots,
  });
});

publicRoutes.post('/bookings', async (c) => {
  let rawBody: unknown;
  try {
    rawBody = await c.req.json();
  } catch {
    return c.json({ error: 'Nieprawidłowy format JSON' }, 400);
  }

  const parsed = createPublicBookingSchema.safeParse(rawBody);
  if (!parsed.success) {
    const firstErr = parsed.error.issues[0]?.message || 'Błąd walidacji formularza';
    return c.json({ error: firstErr, issues: parsed.error.issues }, 400);
  }
  const body = parsed.data;

  const service = await c.env.DB.prepare('SELECT * FROM services WHERE id = ? AND active = 1')
    .bind(body.service_id)
    .first<ServiceItem>();
  if (!service) {
    return c.json({ error: 'Wybrana usługa nie jest już dostępna' }, 404);
  }

  const allActiveAddons = await listAddons(c.env.DB, true);
  const addonMap = new Map(allActiveAddons.map((a) => [a.id, a]));
  const uniqueAddonIds = Array.from(new Set(body.addon_ids));
  const selectedAddons: AddonSnapshot[] = [];
  for (const id of uniqueAddonIds) {
    const addon = addonMap.get(id);
    if (!addon) {
      return c.json({ error: 'Wybrany dodatek nie jest dostępny' }, 400);
    }
    selectedAddons.push({
      id: addon.id,
      name: addon.name,
      duration_min: addon.duration_min,
      price_pln: addon.price_pln,
    });
  }

  const totalDurationMin =
    service.duration_min + selectedAddons.reduce((acc, a) => acc + a.duration_min, 0);
  const totalPricePln =
    service.price_pln + selectedAddons.reduce((acc, a) => acc + a.price_pln, 0);

  const settings = await getSettings(c.env.DB);
  const [workingHours, overrides, blocks, existingAppts] = await Promise.all([
    getWorkingHours(c.env.DB),
    getDayOverridesInRange(c.env.DB, body.date, body.date),
    getTimeBlocksInRange(c.env.DB, body.date, body.date),
    getActiveAppointmentsInRange(c.env.DB, body.date, body.date),
  ]);

  const whMap = new Map(workingHours.map((w) => [w.day_of_week, w]));
  const window = resolveDayWindow(body.date, whMap, overrides[0]);
  const busy = buildBusyIntervalsForDay(existingAppts, blocks);

  const validSlots = computeAvailableSlots({
    date: body.date,
    durationMin: totalDurationMin,
    bufferMin: settings.buffer_min,
    slotMode: settings.slot_mode,
    fixedSlots: settings.fixed_slots,
    minUsefulGapMin: settings.min_useful_gap_min,
    minLeadHours: settings.min_lead_hours,
    maxAdvanceDays: settings.max_advance_days,
    window,
    busy,
  });

  const chosenSlot = validSlots.find((s) => s.start_min === body.start_min);
  const endMin = body.start_min + totalDurationMin;

  if (
    !chosenSlot ||
    hasTimeConflict(body.start_min, endMin, settings.buffer_min, existingAppts, blocks)
  ) {
    return c.json(
      {
        error:
          'Ten termin został właśnie zajęty lub jest już niedostępny. Wybierz proszę inną godzinę.',
      },
      409,
    );
  }

  const client = await upsertClientByPhone(c.env.DB, {
    phone: body.client_phone,
    name: body.client_name,
    email: body.client_email,
  });

  const cancelToken = generateCancelToken();

  // Ponowne szybkie sprawdzenie kolizji tuż przed zapisem (ochrona przed wyścigiem)
  const freshAppts = await getActiveAppointmentsInRange(c.env.DB, body.date, body.date);
  if (hasTimeConflict(body.start_min, endMin, settings.buffer_min, freshAppts, blocks)) {
    return c.json(
      { error: 'Ktoś właśnie zarezerwował tę godzinę. Wybierz inny wolny termin.' },
      409,
    );
  }

  const inspoImages =
    body.inspo_images !== undefined
      ? body.inspo_images
      : body.inspo_image_url
        ? [body.inspo_image_url]
        : [];
  const inspoSerialized = serializeInspoImages(inspoImages);

  const inserted = await c.env.DB.prepare(
    `INSERT INTO appointments (
       client_id, date, start_min, end_min, buffer_min,
       service_id, service_name_snapshot, addons_json,
       total_duration_min, total_price_pln, status,
       client_note, inspo_image_url, source, cancel_token
     )
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'confirmed', ?, ?, 'online', ?)
     RETURNING id`,
  )
    .bind(
      client.id,
      body.date,
      body.start_min,
      endMin,
      settings.buffer_min,
      service.id,
      service.name,
      JSON.stringify(selectedAddons),
      totalDurationMin,
      totalPricePln,
      body.client_note,
      inspoSerialized,
      cancelToken,
    )
    .first<{ id: number }>();

  if (!inserted) {
    return c.json({ error: 'Nie udało się zapisać rezerwacji' }, 500);
  }

  const baseUrl = getPublicBaseUrl(c.env, c.req.url);
  const manageUrl = `${baseUrl}/wizyta/${cancelToken}`;
  const icsUrl = `${baseUrl}/api/public/bookings/${cancelToken}/calendar.ics`;
  const adminUrl = `${baseUrl}/admin?date=${body.date}`;

  // Wysyłka powiadomień w tle (nie blokuje odpowiedzi dla klientki)
  runBackground(
    c,
    Promise.all([
      notifyStylistNewBooking(c.env, {
        studioName: settings.studio_name,
        date: body.date,
        startMin: body.start_min,
        endMin,
        clientName: client.name,
        clientPhone: client.phone,
        serviceName: service.name,
        addons: selectedAddons,
        totalDurationMin,
        totalPricePln,
        clientNote: body.client_note,
        adminUrl,
      }),
      body.client_email
        ? sendBookingConfirmationEmail(c.env, {
            studioName: settings.studio_name,
            studioAddress: settings.studio_address,
            clientName: client.name,
            clientEmail: body.client_email,
            date: body.date,
            startMin: body.start_min,
            endMin,
            serviceName: service.name,
            addons: selectedAddons,
            totalDurationMin,
            totalPricePln,
            manageUrl,
            icsUrl,
            cancelLimitHours: settings.cancel_limit_hours,
          })
        : Promise.resolve(),
    ]),
  );

  const canModify = computeCanCancel(
    body.date,
    body.start_min,
    'confirmed',
    settings.cancel_limit_hours,
  );
  const response: BookingConfirmation = {
    id: inserted.id,
    date: body.date,
    start_min: body.start_min,
    end_min: endMin,
    start_label: formatMinutes(body.start_min),
    end_label: formatMinutes(endMin),
    service_name: service.name,
    addons: selectedAddons,
    total_duration_min: totalDurationMin,
    total_price_pln: totalPricePln,
    status: 'confirmed',
    client_name: client.name,
    client_phone: client.phone,
    client_email: body.client_email,
    client_note: body.client_note,
    inspo_image_url: inspoImages[0] ?? '',
    inspo_images: inspoImages,
    cancel_token: cancelToken,
    can_cancel: canModify,
    can_reschedule: canModify,
    cancel_limit_hours: settings.cancel_limit_hours,
    max_advance_days: settings.max_advance_days,
    today: getNowInWarsaw().date,
    studio_name: settings.studio_name,
    studio_address: settings.studio_address,
  };

  return c.json(response, 201);
});

publicRoutes.get('/bookings/:token', async (c) => {
  const token = c.req.param('token');
  const [appt, settings] = await Promise.all([
    getAppointmentByToken(c.env.DB, token),
    getSettings(c.env.DB),
  ]);
  if (!appt) {
    return c.json({ error: 'Nie znaleziono wizyty' }, 404);
  }

  const canModify = computeCanCancel(
    appt.date,
    appt.start_min,
    appt.status,
    settings.cancel_limit_hours,
  );
  const confirmation: BookingConfirmation = {
    id: appt.id,
    date: appt.date,
    start_min: appt.start_min,
    end_min: appt.end_min,
    start_label: formatMinutes(appt.start_min),
    end_label: formatMinutes(appt.end_min),
    service_name: appt.service_name_snapshot,
    addons: parseAddonsSnapshot(appt.addons_json),
    total_duration_min: appt.total_duration_min,
    total_price_pln: appt.total_price_pln,
    status: appt.status,
    client_name: appt.client_name || '',
    client_phone: appt.client_phone || '',
    client_email: appt.client_email || '',
    client_note: appt.client_note,
    inspo_image_url: parseInspoImages(appt.inspo_image_url)[0] ?? '',
    inspo_images: parseInspoImages(appt.inspo_image_url),
    cancel_token: appt.cancel_token,
    can_cancel: canModify,
    can_reschedule: canModify,
    cancel_limit_hours: settings.cancel_limit_hours,
    max_advance_days: settings.max_advance_days,
    today: getNowInWarsaw().date,
    studio_name: settings.studio_name,
    studio_address: settings.studio_address,
  };

  return c.json(confirmation);
});

publicRoutes.post('/bookings/:token/reschedule', async (c) => {
  const token = c.req.param('token');
  let rawBody: unknown;
  try {
    rawBody = await c.req.json();
  } catch {
    return c.json({ error: 'Nieprawidłowy format JSON' }, 400);
  }

  const parsed = reschedulePublicBookingSchema.safeParse(rawBody);
  if (!parsed.success) {
    const firstErr = parsed.error.issues[0]?.message || 'Podaj poprawną datę i godzinę';
    return c.json({ error: firstErr, issues: parsed.error.issues }, 400);
  }
  const body = parsed.data;

  const [appt, settings] = await Promise.all([
    getAppointmentByToken(c.env.DB, token),
    getSettings(c.env.DB),
  ]);

  if (!appt) {
    return c.json({ error: 'Nie znaleziono wizyty' }, 404);
  }
  if (!computeCanCancel(appt.date, appt.start_min, appt.status, settings.cancel_limit_hours)) {
    return c.json(
      {
        error: `Wizytę można przełożyć online najpóźniej ${settings.cancel_limit_hours}h przed terminem. Napisz proszę bezpośrednio na Instagramie lub SMS-em.`,
      },
      400,
    );
  }
  if (body.date === appt.date && body.start_min === appt.start_min) {
    return c.json({ error: 'Wybrano dokładnie ten sam termin co obecnie.' }, 400);
  }

  const [workingHours, overrides, blocks, existingAppts] = await Promise.all([
    getWorkingHours(c.env.DB),
    getDayOverridesInRange(c.env.DB, body.date, body.date),
    getTimeBlocksInRange(c.env.DB, body.date, body.date),
    getActiveAppointmentsInRange(c.env.DB, body.date, body.date),
  ]);

  const otherAppts = existingAppts.filter((a) => a.id !== appt.id);
  const whMap = new Map(workingHours.map((w) => [w.day_of_week, w]));
  const window = resolveDayWindow(body.date, whMap, overrides[0]);
  const busy = buildBusyIntervalsForDay(otherAppts, blocks);

  const validSlots = computeAvailableSlots({
    date: body.date,
    durationMin: appt.total_duration_min,
    bufferMin: settings.buffer_min,
    slotMode: settings.slot_mode,
    fixedSlots: settings.fixed_slots,
    minUsefulGapMin: settings.min_useful_gap_min,
    minLeadHours: settings.min_lead_hours,
    maxAdvanceDays: settings.max_advance_days,
    window,
    busy,
  });

  const chosenSlot = validSlots.find((s) => s.start_min === body.start_min);
  const newEndMin = body.start_min + appt.total_duration_min;

  if (
    !chosenSlot ||
    hasTimeConflict(body.start_min, newEndMin, settings.buffer_min, otherAppts, blocks)
  ) {
    return c.json(
      {
        error:
          'Ten termin został właśnie zajęty lub jest już niedostępny. Wybierz proszę inną godzinę.',
      },
      409,
    );
  }

  // Ponowne szybkie sprawdzenie kolizji tuż przed zapisem
  const freshAppts = (await getActiveAppointmentsInRange(c.env.DB, body.date, body.date)).filter(
    (a) => a.id !== appt.id,
  );
  if (hasTimeConflict(body.start_min, newEndMin, settings.buffer_min, freshAppts, blocks)) {
    return c.json(
      { error: 'Ktoś właśnie zarezerwował tę godzinę. Wybierz inny wolny termin.' },
      409,
    );
  }

  await c.env.DB.prepare(
    `UPDATE appointments
     SET date = ?, start_min = ?, end_min = ?, buffer_min = ?,
         reminder_email_sent_at = NULL, manual_reminder_sent_at = NULL,
         updated_at = datetime('now')
     WHERE id = ?`,
  )
    .bind(body.date, body.start_min, newEndMin, settings.buffer_min, appt.id)
    .run();

  const addons = parseAddonsSnapshot(appt.addons_json);
  const baseUrl = getPublicBaseUrl(c.env, c.req.url);
  const manageUrl = `${baseUrl}/wizyta/${appt.cancel_token}`;
  const icsUrl = `${baseUrl}/api/public/bookings/${appt.cancel_token}/calendar.ics`;
  const adminUrl = `${baseUrl}/admin?date=${body.date}`;

  runBackground(
    c,
    Promise.all([
      notifyStylistReschedule(c.env, {
        studioName: settings.studio_name,
        oldDate: appt.date,
        oldStartMin: appt.start_min,
        newDate: body.date,
        newStartMin: body.start_min,
        newEndMin,
        clientName: appt.client_name || 'Klientka',
        clientPhone: appt.client_phone || '',
        serviceName: appt.service_name_snapshot,
        adminUrl,
      }),
      appt.client_email
        ? sendBookingRescheduledEmail(c.env, {
            studioName: settings.studio_name,
            studioAddress: settings.studio_address,
            clientName: appt.client_name || '',
            clientEmail: appt.client_email,
            oldDate: appt.date,
            oldStartMin: appt.start_min,
            date: body.date,
            startMin: body.start_min,
            endMin: newEndMin,
            serviceName: appt.service_name_snapshot,
            addons,
            totalDurationMin: appt.total_duration_min,
            totalPricePln: appt.total_price_pln,
            manageUrl,
            icsUrl,
            cancelLimitHours: settings.cancel_limit_hours,
          })
        : Promise.resolve(),
    ]),
  );

  const canModifyNew = computeCanCancel(
    body.date,
    body.start_min,
    'confirmed',
    settings.cancel_limit_hours,
  );
  const updated: BookingConfirmation = {
    id: appt.id,
    date: body.date,
    start_min: body.start_min,
    end_min: newEndMin,
    start_label: formatMinutes(body.start_min),
    end_label: formatMinutes(newEndMin),
    service_name: appt.service_name_snapshot,
    addons,
    total_duration_min: appt.total_duration_min,
    total_price_pln: appt.total_price_pln,
    status: 'confirmed',
    client_name: appt.client_name || '',
    client_phone: appt.client_phone || '',
    client_email: appt.client_email || '',
    client_note: appt.client_note,
    inspo_image_url: parseInspoImages(appt.inspo_image_url)[0] ?? '',
    inspo_images: parseInspoImages(appt.inspo_image_url),
    cancel_token: appt.cancel_token,
    can_cancel: canModifyNew,
    can_reschedule: canModifyNew,
    cancel_limit_hours: settings.cancel_limit_hours,
    max_advance_days: settings.max_advance_days,
    today: getNowInWarsaw().date,
    studio_name: settings.studio_name,
    studio_address: settings.studio_address,
  };

  return c.json(updated, 200);
});

publicRoutes.post('/bookings/:token/inspo', async (c) => {
  const token = c.req.param('token');
  let rawBody: unknown;
  try {
    rawBody = await c.req.json();
  } catch {
    return c.json({ error: 'Nieprawidłowy format JSON' }, 400);
  }
  const parsed = updateBookingInspoSchema.safeParse(rawBody);
  if (!parsed.success) {
    return c.json({ error: parsed.error.issues[0]?.message || 'Nieprawidłowe zdjęcie' }, 400);
  }

  const appt = await getAppointmentByToken(c.env.DB, token);
  if (!appt) {
    return c.json({ error: 'Nie znaleziono wizyty' }, 404);
  }
  if (appt.status !== 'confirmed') {
    return c.json({ error: 'Nie można zmienić inspo dla odwołanej lub zakończonej wizyty.' }, 400);
  }

  const nextImages =
    parsed.data.inspo_images !== undefined
      ? parsed.data.inspo_images
      : parsed.data.inspo_image_url
        ? [parsed.data.inspo_image_url]
        : [];
  const serialized = serializeInspoImages(nextImages);

  await c.env.DB.prepare(
    `UPDATE appointments SET inspo_image_url = ?, updated_at = datetime('now') WHERE id = ?`,
  )
    .bind(serialized, appt.id)
    .run();

  return c.json({
    ok: true,
    inspo_image_url: nextImages[0] ?? '',
    inspo_images: nextImages,
  });
});

publicRoutes.post('/bookings/:token/cancel', async (c) => {
  const token = c.req.param('token');
  const [appt, settings] = await Promise.all([
    getAppointmentByToken(c.env.DB, token),
    getSettings(c.env.DB),
  ]);

  if (!appt) {
    return c.json({ error: 'Nie znaleziono wizyty' }, 404);
  }
  if (appt.status === 'cancelled') {
    return c.json({ ok: true, status: 'cancelled' });
  }
  if (!computeCanCancel(appt.date, appt.start_min, appt.status, settings.cancel_limit_hours)) {
    return c.json(
      {
        error: `Wizytę można odwołać online najpóźniej ${settings.cancel_limit_hours}h przed terminem. Napisz proszę bezpośrednio na Instagramie lub SMS-em.`,
      },
      400,
    );
  }

  await c.env.DB.prepare(
    `UPDATE appointments SET status = 'cancelled', updated_at = datetime('now') WHERE id = ?`,
  )
    .bind(appt.id)
    .run();

  const baseUrl = getPublicBaseUrl(c.env, c.req.url);
  runBackground(
    c,
    Promise.all([
      notifyStylistCancellation(c.env, {
        studioName: settings.studio_name,
        date: appt.date,
        startMin: appt.start_min,
        clientName: appt.client_name || 'Klientka',
        clientPhone: appt.client_phone || '',
        serviceName: appt.service_name_snapshot,
      }),
      appt.client_email
        ? sendBookingCancelledEmail(
            c.env,
            {
              studioName: settings.studio_name,
              clientName: appt.client_name || '',
              clientEmail: appt.client_email,
              date: appt.date,
              startMin: appt.start_min,
              serviceName: appt.service_name_snapshot,
            },
            baseUrl,
          )
        : Promise.resolve(),
    ]),
  );

  return c.json({ ok: true, status: 'cancelled' });
});

publicRoutes.get('/bookings/:token/calendar.ics', async (c) => {
  const token = c.req.param('token');
  const [appt, settings] = await Promise.all([
    getAppointmentByToken(c.env.DB, token),
    getSettings(c.env.DB),
  ]);
  if (!appt) {
    return c.text('Nie znaleziono wizyty', 404);
  }

  const addons = parseAddonsSnapshot(appt.addons_json);
  const addonsLine = addons.length > 0 ? `\nDodatki: ${addons.map((a) => a.name).join(', ')}` : '';
  const baseUrl = getPublicBaseUrl(c.env, c.req.url);

  const ics = generateIcsEvent({
    uid: `wizyta-${appt.id}-${appt.cancel_token.slice(0, 8)}`,
    date: appt.date,
    startMin: appt.start_min,
    endMin: appt.end_min,
    summary: `${settings.studio_name}: ${appt.service_name_snapshot}`,
    description: `Usługa: ${appt.service_name_snapshot}${addonsLine}\nSzacowany koszt: ${appt.total_price_pln} zł\nSzczegóły / odwołanie: ${baseUrl}/wizyta/${appt.cancel_token}`,
    location: settings.studio_address,
  });

  return new Response(ics, {
    status: 200,
    headers: {
      'Content-Type': 'text/calendar; charset=utf-8',
      'Content-Disposition': `attachment; filename="cos-na-pazurach-${appt.date}.ics"`,
    },
  });
});
