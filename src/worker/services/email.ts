import type { AddonSnapshot } from '../../shared/types';
import type { Env } from '../types';
import { formatMinutes, formatPolishDate } from '../domain/time';

export interface EmailMessage {
  to: string;
  subject: string;
  html: string;
  text: string;
}

export interface EmailSendResult {
  sent: boolean;
  provider?: 'resend' | 'brevo';
  reason?: string;
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function resolveProvider(env: Env): 'resend' | 'brevo' | null {
  const pref = (env.EMAIL_PROVIDER || 'auto').toLowerCase();
  if (pref === 'resend' && env.RESEND_API_KEY) return 'resend';
  if (pref === 'brevo' && env.BREVO_API_KEY) return 'brevo';
  if (env.RESEND_API_KEY) return 'resend';
  if (env.BREVO_API_KEY) return 'brevo';
  return null;
}

export async function sendEmail(env: Env, msg: EmailMessage): Promise<EmailSendResult> {
  if (!msg.to || !msg.to.includes('@')) {
    return { sent: false, reason: 'no_recipient' };
  }

  const provider = resolveProvider(env);
  if (!provider) {
    console.log(`[Email] Pominięto wysyłkę (brak RESEND_API_KEY / BREVO_API_KEY) -> ${msg.to}: ${msg.subject}`);
    return { sent: false, reason: 'not_configured' };
  }

  const senderEmail = env.SENDER_EMAIL || 'wizyty@cosnapazurach.pl';
  const senderName = env.SENDER_NAME || 'Coś na pazurach';

  try {
    if (provider === 'resend') {
      const res = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${env.RESEND_API_KEY}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from: `${senderName} <${senderEmail}>`,
          to: [msg.to],
          subject: msg.subject,
          html: msg.html,
          text: msg.text,
        }),
      });
      if (!res.ok) {
        const body = await res.text();
        console.error('[Email][Resend] Błąd:', res.status, body);
        return { sent: false, provider, reason: `http_${res.status}` };
      }
      return { sent: true, provider };
    }

    // Brevo REST API v3
    const res = await fetch('https://api.brevo.com/v3/smtp/email', {
      method: 'POST',
      headers: {
        'api-key': env.BREVO_API_KEY || '',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        sender: { name: senderName, email: senderEmail },
        to: [{ email: msg.to }],
        subject: msg.subject,
        htmlContent: msg.html,
        textContent: msg.text,
      }),
    });
    if (!res.ok) {
      const body = await res.text();
      console.error('[Email][Brevo] Błąd:', res.status, body);
      return { sent: false, provider, reason: `http_${res.status}` };
    }
    return { sent: true, provider };
  } catch (err) {
    console.error('[Email] Wyjątek podczas wysyłki:', err);
    return { sent: false, provider, reason: 'network_error' };
  }
}

export interface BookingEmailData {
  studioName: string;
  studioAddress: string;
  clientName: string;
  clientEmail: string;
  date: string;
  startMin: number;
  endMin: number;
  serviceName: string;
  addons: AddonSnapshot[];
  totalDurationMin: number;
  totalPricePln: number;
  manageUrl: string;
  icsUrl: string;
  cancelLimitHours: number;
}

function buildEmailLayout(studioName: string, title: string, bodyHtml: string): string {
  return `<!doctype html>
<html lang="pl">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="margin:0;padding:24px 12px;background:#fdf7f8;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#2b1f24;">
  <div style="max-width:520px;margin:0 auto;background:#ffffff;border-radius:18px;border:1px solid #f2dce2;overflow:hidden;">
    <div style="background:linear-gradient(135deg,#c94f7c,#e07a9a);padding:22px 24px;color:#ffffff;">
      <div style="font-size:13px;letter-spacing:0.08em;text-transform:uppercase;opacity:0.9;">${escapeHtml(studioName)}</div>
      <h1 style="margin:6px 0 0;font-size:21px;font-weight:700;">${escapeHtml(title)}</h1>
    </div>
    <div style="padding:24px;line-height:1.55;font-size:15px;">
      ${bodyHtml}
    </div>
    <div style="padding:14px 24px;background:#fcf6f8;border-top:1px solid #f5e6ea;font-size:12px;color:#7a626b;">
      Wiadomość wysłana automatycznie przez system rezerwacji ${escapeHtml(studioName)}.
    </div>
  </div>
</body>
</html>`;
}

export async function sendBookingConfirmationEmail(
  env: Env,
  data: BookingEmailData,
): Promise<EmailSendResult> {
  const dateLabel = formatPolishDate(data.date);
  const timeLabel = `${formatMinutes(data.startMin)} – ${formatMinutes(data.endMin)}`;
  const addonsLabel =
    data.addons.length > 0 ? data.addons.map((a) => a.name).join(', ') : 'brak';

  const bodyHtml = `
    <p style="margin-top:0;">Hej <strong>${escapeHtml(data.clientName)}</strong>! Twoja wizyta została zarezerwowana 💅</p>
    <div style="background:#fdf7f8;border:1px solid #f3dce3;border-radius:12px;padding:16px;margin:18px 0;">
      <p style="margin:0 0 8px;"><strong>📅 Termin:</strong> ${escapeHtml(dateLabel)}, godz. <strong>${timeLabel}</strong></p>
      <p style="margin:0 0 8px;"><strong>✨ Usługa:</strong> ${escapeHtml(data.serviceName)}</p>
      <p style="margin:0 0 8px;"><strong>➕ Dodatki:</strong> ${escapeHtml(addonsLabel)}</p>
      <p style="margin:0 0 8px;"><strong>⏱ Czas:</strong> ${data.totalDurationMin} min</p>
      <p style="margin:0;"><strong>💳 Szacowany koszt:</strong> ${data.totalPricePln} zł</p>
      ${data.studioAddress ? `<p style="margin:8px 0 0;"><strong>📍 Adres:</strong> ${escapeHtml(data.studioAddress)}</p>` : ''}
    </div>
    <p style="margin:18px 0 12px;">
      <a href="${escapeHtml(data.icsUrl)}" style="display:inline-block;background:#c94f7c;color:#ffffff;text-decoration:none;padding:11px 18px;border-radius:10px;font-weight:600;margin-right:8px;">Dodaj do kalendarza (.ics)</a>
      <a href="${escapeHtml(data.manageUrl)}" style="display:inline-block;background:#f7e8ed;color:#7a2847;text-decoration:none;padding:11px 16px;border-radius:10px;font-weight:600;">Szczegóły / Odwołaj</a>
    </p>
    <p style="font-size:13px;color:#7a626b;margin-bottom:0;">
      Jeśli nie możesz dotrzeć, odwołaj wizytę najpóźniej ${data.cancelLimitHours}h przed terminem przez powyższy link.
    </p>
  `;

  const text = [
    `Hej ${data.clientName}! Potwierdzamy wizytę w ${data.studioName}.`,
    `Termin: ${dateLabel}, ${timeLabel}`,
    `Usługa: ${data.serviceName}`,
    `Dodatki: ${addonsLabel}`,
    `Czas: ${data.totalDurationMin} min | Koszt: ${data.totalPricePln} zł`,
    data.studioAddress ? `Adres: ${data.studioAddress}` : '',
    `Dodaj do kalendarza: ${data.icsUrl}`,
    `Szczegóły / odwołanie: ${data.manageUrl}`,
  ]
    .filter(Boolean)
    .join('\n');

  return sendEmail(env, {
    to: data.clientEmail,
    subject: `Potwierdzenie wizyty: ${dateLabel}, ${formatMinutes(data.startMin)} — ${data.studioName}`,
    html: buildEmailLayout(data.studioName, 'Wizyta potwierdzona 💅', bodyHtml),
    text,
  });
}

export async function sendBookingReminderEmail(
  env: Env,
  data: BookingEmailData,
): Promise<EmailSendResult> {
  const dateLabel = formatPolishDate(data.date);
  const timeLabel = `${formatMinutes(data.startMin)} – ${formatMinutes(data.endMin)}`;

  const bodyHtml = `
    <p style="margin-top:0;">Hej <strong>${escapeHtml(data.clientName)}</strong>! Przypominamy o jutrzejszej wizycie na paznokcie 💅</p>
    <div style="background:#fdf7f8;border:1px solid #f3dce3;border-radius:12px;padding:16px;margin:18px 0;">
      <p style="margin:0 0 8px;"><strong>📅 Termin:</strong> ${escapeHtml(dateLabel)}, godz. <strong>${timeLabel}</strong></p>
      <p style="margin:0 0 8px;"><strong>✨ Usługa:</strong> ${escapeHtml(data.serviceName)}</p>
      <p style="margin:0;"><strong>💳 Koszt:</strong> ${data.totalPricePln} zł (${data.totalDurationMin} min)</p>
      ${data.studioAddress ? `<p style="margin:8px 0 0;"><strong>📍 Adres:</strong> ${escapeHtml(data.studioAddress)}</p>` : ''}
    </div>
    <p style="margin:18px 0 0;">
      <a href="${escapeHtml(data.manageUrl)}" style="display:inline-block;background:#f7e8ed;color:#7a2847;text-decoration:none;padding:10px 16px;border-radius:10px;font-weight:600;">Zobacz szczegóły wizyty</a>
    </p>
  `;

  const text = [
    `Hej ${data.clientName}! Przypominamy o wizycie w ${data.studioName}.`,
    `Termin: ${dateLabel}, ${timeLabel}`,
    `Usługa: ${data.serviceName} (${data.totalPricePln} zł)`,
    data.studioAddress ? `Adres: ${data.studioAddress}` : '',
    `Szczegóły: ${data.manageUrl}`,
  ]
    .filter(Boolean)
    .join('\n');

  return sendEmail(env, {
    to: data.clientEmail,
    subject: `Przypomnienie: jutro o ${formatMinutes(data.startMin)} — ${data.studioName}`,
    html: buildEmailLayout(data.studioName, 'Do zobaczenia jutro! 💅', bodyHtml),
    text,
  });
}

export async function sendBookingCancelledEmail(
  env: Env,
  data: Pick<BookingEmailData, 'studioName' | 'clientName' | 'clientEmail' | 'date' | 'startMin' | 'serviceName'>,
  bookingUrl: string,
): Promise<EmailSendResult> {
  const dateLabel = formatPolishDate(data.date);
  const timeLabel = formatMinutes(data.startMin);

  const bodyHtml = `
    <p style="margin-top:0;">Hej <strong>${escapeHtml(data.clientName)}</strong>, Twoja wizyta została odwołana.</p>
    <p><strong>Odwołany termin:</strong> ${escapeHtml(dateLabel)}, godz. ${timeLabel} (${escapeHtml(data.serviceName)}).</p>
    <p style="margin:18px 0 0;">
      <a href="${escapeHtml(bookingUrl)}" style="display:inline-block;background:#c94f7c;color:#ffffff;text-decoration:none;padding:10px 16px;border-radius:10px;font-weight:600;">Wybierz nowy termin</a>
    </p>
  `;

  return sendEmail(env, {
    to: data.clientEmail,
    subject: `Odwołano wizytę: ${dateLabel} — ${data.studioName}`,
    html: buildEmailLayout(data.studioName, 'Wizyta odwołana', bodyHtml),
    text: `Hej ${data.clientName}, Twoja wizyta (${dateLabel}, ${timeLabel} — ${data.serviceName}) w ${data.studioName} została odwołana. Nowy termin: ${bookingUrl}`,
  });
}

export async function sendBookingRescheduledEmail(
  env: Env,
  data: BookingEmailData & { oldDate: string; oldStartMin: number },
): Promise<EmailSendResult> {
  const oldDateLabel = formatPolishDate(data.oldDate);
  const oldTimeLabel = formatMinutes(data.oldStartMin);
  const newDateLabel = formatPolishDate(data.date);
  const newTimeLabel = `${formatMinutes(data.startMin)} – ${formatMinutes(data.endMin)}`;

  const bodyHtml = `
    <p style="margin-top:0;">Hej <strong>${escapeHtml(data.clientName)}</strong>! Termin Twojej wizyty został przełożony 💅</p>
    <p style="font-size:13px;color:#7a626b;margin:0 0 12px;">
      Poprzedni termin: <span style="text-decoration:line-through;">${escapeHtml(oldDateLabel)}, godz. ${oldTimeLabel}</span>
    </p>
    <div style="background:#fdf7f8;border:1px solid #f3dce3;border-radius:12px;padding:16px;margin:14px 0;">
      <p style="margin:0 0 8px;"><strong>📅 Nowy termin:</strong> ${escapeHtml(newDateLabel)}, godz. <strong>${newTimeLabel}</strong></p>
      <p style="margin:0 0 8px;"><strong>✨ Usługa:</strong> ${escapeHtml(data.serviceName)}</p>
      <p style="margin:0;"><strong>💳 Koszt:</strong> ${data.totalPricePln} zł (${data.totalDurationMin} min)</p>
      ${data.studioAddress ? `<p style="margin:8px 0 0;"><strong>📍 Adres:</strong> ${escapeHtml(data.studioAddress)}</p>` : ''}
    </div>
    <p style="margin:18px 0 0;">
      <a href="${escapeHtml(data.icsUrl)}" style="display:inline-block;background:#c94f7c;color:#ffffff;text-decoration:none;padding:11px 18px;border-radius:10px;font-weight:600;margin-right:8px;">Zaktualizuj kalendarz (.ics)</a>
      <a href="${escapeHtml(data.manageUrl)}" style="display:inline-block;background:#f7e8ed;color:#7a2847;text-decoration:none;padding:11px 16px;border-radius:10px;font-weight:600;">Szczegóły wizyty</a>
    </p>
  `;

  const text = [
    `Hej ${data.clientName}! Termin Twojej wizyty w ${data.studioName} został przełożony.`,
    `Poprzedni termin: ${oldDateLabel}, ${oldTimeLabel}`,
    `Nowy termin: ${newDateLabel}, ${newTimeLabel}`,
    `Usługa: ${data.serviceName} (${data.totalPricePln} zł)`,
    data.studioAddress ? `Adres: ${data.studioAddress}` : '',
    `Kalendarz (.ics): ${data.icsUrl}`,
    `Szczegóły wizyty: ${data.manageUrl}`,
  ]
    .filter(Boolean)
    .join('\n');

  return sendEmail(env, {
    to: data.clientEmail,
    subject: `Nowy termin wizyty: ${newDateLabel}, ${formatMinutes(data.startMin)} — ${data.studioName}`,
    html: buildEmailLayout(data.studioName, 'Termin wizyty zmieniony 💅', bodyHtml),
    text,
  });
}
