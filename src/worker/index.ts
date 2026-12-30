import { Hono } from 'hono';
import type { AppointmentRow } from '../shared/types';
import type { Env } from './types';
import {
  getActiveAppointmentsInRange,
  getSettings,
  parseAddonsSnapshot,
} from './db/queries';
import { addDays, getNowInWarsaw, warsawDateTimeToUtcDate } from './domain/time';
import { adminRoutes } from './routes/admin';
import { publicRoutes } from './routes/public';
import { sendBookingReminderEmail } from './services/email';
import { sendStylistDailyBrief } from './services/telegram';

export function createApp() {
  const app = new Hono<{ Bindings: Env }>();

  app.get('/api/health', (c) =>
    c.json({ ok: true, app: 'cos-na-pazurach', time: new Date().toISOString() }),
  );

  app.route('/api/public', publicRoutes);
  app.route('/api/admin', adminRoutes);

  app.all('/api/*', (c) => c.json({ error: 'Nieznany endpoint API' }, 404));

  // Fallback na statyczne assety frontendu (Cloudflare Workers Static Assets)
  app.all('*', async (c) => {
    if (c.env.ASSETS) {
      return c.env.ASSETS.fetch(c.req.raw);
    }
    return c.text('Frontend assets not bound', 404);
  });

  return app;
}

export const app = createApp();

/**
 * Zadanie Cron uruchamiane co 30 minut:
 * 1. Wysyła darmowe e-maile przypominające 24h przed wizytą (okno 22–26h).
 * 2. O wybranej godzinie porannej (domyślnie 07:00 czasu PL) wysyła stylistce plan dnia na Telegram.
 */
export async function runScheduledTasks(env: Env, now: Date = new Date()): Promise<{
  remindersSent: number;
  dailyBriefSent: boolean;
  inspoCleaned: number;
}> {
  const settings = await getSettings(env.DB);
  const warsawNow = getNowInWarsaw(now);
  const baseUrl = (env.PUBLIC_URL || 'https://cosnapazurach.pl').replace(/\/+$/, '');

  // 1. Przypomnienia 24h przed wizytą (szukamy wizyt dziś, jutro i pojutrze)
  const candidates = await getActiveAppointmentsInRange(
    env.DB,
    warsawNow.date,
    addDays(warsawNow.date, 2),
  );

  let remindersSent = 0;
  for (const appt of candidates) {
    if (appt.status !== 'confirmed' || appt.reminder_email_sent_at || !appt.client_email) {
      continue;
    }
    const startUtc = warsawDateTimeToUtcDate(appt.date, appt.start_min);
    const hoursUntil = (startUtc.getTime() - now.getTime()) / 3_600_000;
    if (hoursUntil >= 22 && hoursUntil <= 26) {
      const res = await sendBookingReminderEmail(env, {
        studioName: settings.studio_name,
        studioAddress: settings.studio_address,
        clientName: appt.client_name || 'Klientka',
        clientEmail: appt.client_email,
        date: appt.date,
        startMin: appt.start_min,
        endMin: appt.end_min,
        serviceName: appt.service_name_snapshot,
        addons: parseAddonsSnapshot(appt.addons_json),
        totalDurationMin: appt.total_duration_min,
        totalPricePln: appt.total_price_pln,
        manageUrl: `${baseUrl}/wizyta/${appt.cancel_token}`,
        icsUrl: `${baseUrl}/api/public/bookings/${appt.cancel_token}/calendar.ics`,
        cancelLimitHours: settings.cancel_limit_hours,
      });

      if (res.sent) {
        await env.DB.prepare(
          `UPDATE appointments SET reminder_email_sent_at = datetime('now') WHERE id = ?`,
        )
          .bind(appt.id)
          .run();
        remindersSent++;
      }
    }
  }

  // 2. Poranny plan dnia dla stylistki na Telegram (raz dziennie o wybranej godzinie)
  let dailyBriefSent = false;
  if (
    settings.daily_brief_enabled &&
    env.TELEGRAM_BOT_TOKEN &&
    env.TELEGRAM_CHAT_ID &&
    warsawNow.hour === settings.daily_brief_hour
  ) {
    const logKey = `daily_brief_${warsawNow.date}`;
    const alreadySent = await env.DB.prepare('SELECT key FROM cron_log WHERE key = ?')
      .bind(logKey)
      .first<{ key: string }>();

    if (!alreadySent) {
      const todayAppts: AppointmentRow[] = candidates.filter(
        (a) => a.date === warsawNow.date && a.status === 'confirmed',
      );
      const ok = await sendStylistDailyBrief(
        env,
        settings.studio_name,
        warsawNow.date,
        todayAppts,
        `${baseUrl}/admin?date=${warsawNow.date}`,
      );
      if (ok) {
        await env.DB.prepare('INSERT OR IGNORE INTO cron_log (key) VALUES (?)')
          .bind(logKey)
          .run();
        dailyBriefSent = true;
      }
    }
  }

  // 3. Automatyczne czyszczenie zdjęć inspo 3 dni po terminie wizyty (oraz od razu dla odwołanych)
  const inspoCutoffDate = addDays(warsawNow.date, -3);
  const cleanupRes = await env.DB.prepare(
    `UPDATE appointments
     SET inspo_image_url = '', updated_at = datetime('now')
     WHERE inspo_image_url != ''
       AND (date <= ? OR status = 'cancelled')`,
  )
    .bind(inspoCutoffDate)
    .run();
  const inspoCleaned = Number(cleanupRes.meta?.changes ?? 0);

  return { remindersSent, dailyBriefSent, inspoCleaned };
}

export default {
  fetch: app.fetch,
  async scheduled(_controller: ScheduledController, env: Env, ctx: ExecutionContext) {
    ctx.waitUntil(runScheduledTasks(env));
  },
};
