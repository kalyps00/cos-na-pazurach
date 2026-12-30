import type { AddonSnapshot, AppointmentRow } from '../../shared/types';
import type { Env } from '../types';
import { formatMinutes, formatPolishDate } from '../domain/time';

function escapeHtml(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

export async function sendTelegramMessage(env: Env, htmlText: string): Promise<boolean> {
  if (!env.TELEGRAM_BOT_TOKEN || !env.TELEGRAM_CHAT_ID) {
    return false;
  }

  try {
    const url = `https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/sendMessage`;
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chat_id: env.TELEGRAM_CHAT_ID,
        text: htmlText,
        parse_mode: 'HTML',
        disable_web_page_preview: true,
      }),
    });
    if (!res.ok) {
      console.error('[Telegram] Błąd wysyłki:', res.status, await res.text());
      return false;
    }
    return true;
  } catch (err) {
    console.error('[Telegram] Wyjątek:', err);
    return false;
  }
}

export async function notifyStylistNewBooking(
  env: Env,
  params: {
    studioName: string;
    date: string;
    startMin: number;
    endMin: number;
    clientName: string;
    clientPhone: string;
    serviceName: string;
    addons: AddonSnapshot[];
    totalDurationMin: number;
    totalPricePln: number;
    clientNote: string;
    adminUrl: string;
  },
): Promise<boolean> {
  const addonsLine =
    params.addons.length > 0
      ? `\n➕ Dodatki: ${escapeHtml(params.addons.map((a) => a.name).join(', '))}`
      : '';
  const noteLine = params.clientNote
    ? `\n📝 Notatka: ${escapeHtml(params.clientNote)}`
    : '';

  const text = [
    `💅 <b>Nowa wizyta — ${escapeHtml(params.studioName)}</b>`,
    `📅 ${escapeHtml(formatPolishDate(params.date))}`,
    `⏰ <b>${formatMinutes(params.startMin)} – ${formatMinutes(params.endMin)}</b> (${params.totalDurationMin} min)`,
    `👤 ${escapeHtml(params.clientName)} (${escapeHtml(params.clientPhone)})`,
    `✨ ${escapeHtml(params.serviceName)}${addonsLine}`,
    `💳 ${params.totalPricePln} zł${noteLine}`,
    `\n<a href="${escapeHtml(params.adminUrl)}">Otwórz terminarz dnia</a>`,
  ].join('\n');

  return sendTelegramMessage(env, text);
}

export async function notifyStylistCancellation(
  env: Env,
  params: {
    studioName: string;
    date: string;
    startMin: number;
    clientName: string;
    clientPhone: string;
    serviceName: string;
  },
): Promise<boolean> {
  const text = [
    `❌ <b>Klientka odwołała wizytę — ${escapeHtml(params.studioName)}</b>`,
    `📅 ${escapeHtml(formatPolishDate(params.date))}, godz. <b>${formatMinutes(params.startMin)}</b>`,
    `👤 ${escapeHtml(params.clientName)} (${escapeHtml(params.clientPhone)})`,
    `✨ ${escapeHtml(params.serviceName)}`,
    `Termin wrócił automatycznie do wolnych godzin.`,
  ].join('\n');

  return sendTelegramMessage(env, text);
}

export async function notifyStylistReschedule(
  env: Env,
  params: {
    studioName: string;
    oldDate: string;
    oldStartMin: number;
    newDate: string;
    newStartMin: number;
    newEndMin: number;
    clientName: string;
    clientPhone: string;
    serviceName: string;
    adminUrl: string;
  },
): Promise<boolean> {
  const text = [
    `🔄 <b>Klientka przełożyła wizytę — ${escapeHtml(params.studioName)}</b>`,
    `👤 ${escapeHtml(params.clientName)} (${escapeHtml(params.clientPhone)})`,
    `✨ ${escapeHtml(params.serviceName)}`,
    `❌ Było: ${escapeHtml(formatPolishDate(params.oldDate))}, ${formatMinutes(params.oldStartMin)}`,
    `✅ Teraz: <b>${escapeHtml(formatPolishDate(params.newDate))}, ${formatMinutes(params.newStartMin)} – ${formatMinutes(params.newEndMin)}</b>`,
    `\n<a href="${escapeHtml(params.adminUrl)}">Otwórz terminarz dnia</a>`,
  ].join('\n');

  return sendTelegramMessage(env, text);
}

export async function sendStylistDailyBrief(
  env: Env,
  studioName: string,
  date: string,
  appointments: AppointmentRow[],
  adminUrl: string,
): Promise<boolean> {
  if (appointments.length === 0) {
    return sendTelegramMessage(
      env,
      `☀️ <b>Plan dnia — ${escapeHtml(studioName)}</b>\n📅 ${escapeHtml(formatPolishDate(date))}\nBrak zapisanych wizyt na dziś. Miłego dnia!`,
    );
  }

  const totalPrice = appointments.reduce((acc, a) => acc + a.total_price_pln, 0);
  const lines = appointments.map(
    (a) =>
      `• <b>${formatMinutes(a.start_min)}–${formatMinutes(a.end_min)}</b> ${escapeHtml(a.client_name || 'Klientka')} — ${escapeHtml(a.service_name_snapshot)} (${a.total_price_pln} zł)`,
  );

  const text = [
    `☀️ <b>Plan dnia — ${escapeHtml(studioName)}</b>`,
    `📅 ${escapeHtml(formatPolishDate(date))}`,
    `Wizyt: <b>${appointments.length}</b> · Szacowany przychód: <b>${totalPrice} zł</b>`,
    '',
    ...lines,
    '',
    `<a href="${escapeHtml(adminUrl)}">Otwórz widok dnia</a>`,
  ].join('\n');

  return sendTelegramMessage(env, text);
}
