import { formatMinutes, formatPolishDate } from './format';

export function buildReminderMessage(
  template: string,
  params: {
    clientName: string;
    date: string;
    startMin: number;
    serviceName: string;
  },
): string {
  const firstName = params.clientName.trim().split(/\s+/)[0] || params.clientName;
  return template
    .replaceAll('{imie}', firstName)
    .replaceAll('{data}', formatPolishDate(params.date))
    .replaceAll('{godzina}', formatMinutes(params.startMin))
    .replaceAll('{usluga}', params.serviceName);
}

function cleanPhoneDigits(phone: string): string {
  return phone.replace(/[^\d+]/g, '');
}

export function buildSmsHref(phone: string, message: string): string {
  const clean = cleanPhoneDigits(phone);
  const isIos =
    typeof navigator !== 'undefined' && /iPad|iPhone|iPod/i.test(navigator.userAgent);
  const sep = isIos ? '&' : '?';
  return `sms:${clean}${sep}body=${encodeURIComponent(message)}`;
}

export function buildWhatsAppHref(phone: string, message: string): string {
  const digits = phone.replace(/\D/g, '');
  const withPrefix = digits.length === 9 ? `48${digits}` : digits;
  return `https://wa.me/${withPrefix}?text=${encodeURIComponent(message)}`;
}

export function buildGoogleCalendarHref(params: {
  title: string;
  date: string;
  startMin: number;
  endMin: number;
  details: string;
  location?: string;
}): string {
  const compactDate = params.date.replace(/-/g, '');
  const startHh = String(Math.floor(params.startMin / 60)).padStart(2, '0');
  const startMm = String(params.startMin % 60).padStart(2, '0');
  const endHh = String(Math.floor(params.endMin / 60)).padStart(2, '0');
  const endMm = String(params.endMin % 60).padStart(2, '0');

  const query = new URLSearchParams({
    action: 'TEMPLATE',
    text: params.title,
    dates: `${compactDate}T${startHh}${startMm}00/${compactDate}T${endHh}${endMm}00`,
    ctz: 'Europe/Warsaw',
    details: params.details,
  });
  if (params.location) {
    query.set('location', params.location);
  }
  return `https://calendar.google.com/calendar/render?${query.toString()}`;
}
