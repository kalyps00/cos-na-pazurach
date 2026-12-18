export const WARSAW_TZ = 'Europe/Warsaw';

const POLISH_DAYS = [
  'niedziela',
  'poniedziałek',
  'wtorek',
  'środa',
  'czwartek',
  'piątek',
  'sobota',
];

const POLISH_MONTHS_GENITIVE = [
  'stycznia',
  'lutego',
  'marca',
  'kwietnia',
  'maja',
  'czerwca',
  'lipca',
  'sierpnia',
  'września',
  'października',
  'listopada',
  'grudnia',
];

export function formatMinutes(totalMin: number): string {
  const clamped = Math.max(0, Math.min(1440, Math.round(totalMin)));
  const h = Math.floor(clamped / 60);
  const m = clamped % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

export function parseTimeToMinutes(hhmm: string): number {
  const match = /^(\d{1,2}):(\d{2})$/.exec(hhmm.trim());
  if (!match) {
    throw new Error(`Nieprawidłowy format godziny: ${hhmm}`);
  }
  const h = Number(match[1]);
  const m = Number(match[2]);
  if (h < 0 || h > 24 || m < 0 || m > 59 || (h === 24 && m > 0)) {
    throw new Error(`Godzina poza zakresem: ${hhmm}`);
  }
  return h * 60 + m;
}

export function isValidDateStr(date: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return false;
  const [y, m, d] = date.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return (
    dt.getUTCFullYear() === y &&
    dt.getUTCMonth() === m - 1 &&
    dt.getUTCDate() === d
  );
}

/** Zwraca dzień tygodnia 0 (Niedziela) .. 6 (Sobota) bez zależności od lokalnej strefy */
export function getDayOfWeek(dateStr: string): number {
  const [y, m, d] = dateStr.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

export function addDays(dateStr: string, days: number): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  const yy = dt.getUTCFullYear();
  const mm = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(dt.getUTCDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

export function diffDays(dateA: string, dateB: string): number {
  const [ya, ma, da] = dateA.split('-').map(Number);
  const [yb, mb, db] = dateB.split('-').map(Number);
  const msA = Date.UTC(ya, ma - 1, da);
  const msB = Date.UTC(yb, mb - 1, db);
  return Math.round((msA - msB) / 86_400_000);
}

export interface WarsawNow {
  date: string;
  minutes: number;
  hour: number;
  minute: number;
  dayOfWeek: number;
}

export function getNowInWarsaw(now: Date = new Date()): WarsawNow {
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: WARSAW_TZ,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  });
  const parts = formatter.formatToParts(now);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '00';
  const year = get('year');
  const month = get('month');
  const day = get('day');
  const hour = Number(get('hour')) % 24;
  const minute = Number(get('minute'));
  const date = `${year}-${month}-${day}`;
  return {
    date,
    minutes: hour * 60 + minute,
    hour,
    minute,
    dayOfWeek: getDayOfWeek(date),
  };
}

/**
 * Konwertuje datę i minuty w strefie Europe/Warsaw na dokładny timestamp UTC (obsługuje CET/CEST).
 */
export function warsawDateTimeToUtcDate(dateStr: string, minutesFromMidnight: number): Date {
  const [y, m, d] = dateStr.split('-').map(Number);
  const hour = Math.floor(minutesFromMidnight / 60);
  const minute = minutesFromMidnight % 60;

  // Pierwsze przybliżenie: traktuj jako UTC, potem wylicz offset strefy Europe/Warsaw
  const utcGuess = new Date(Date.UTC(y, m - 1, d, hour, minute, 0));
  const offset1 = getTimezoneOffsetMinutes(utcGuess, WARSAW_TZ);
  const candidate = new Date(utcGuess.getTime() - offset1 * 60_000);
  // Drugie przejście dla dokładności dokładnie na granicy zmiany czasu DST
  const offset2 = getTimezoneOffsetMinutes(candidate, WARSAW_TZ);
  if (offset2 !== offset1) {
    return new Date(utcGuess.getTime() - offset2 * 60_000);
  }
  return candidate;
}

function getTimezoneOffsetMinutes(date: Date, timeZone: string): number {
  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  });
  const parts = formatter.formatToParts(date);
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value ?? '0');
  const asUtc = Date.UTC(
    get('year'),
    get('month') - 1,
    get('day'),
    get('hour') % 24,
    get('minute'),
    get('second'),
  );
  return Math.round((asUtc - date.getTime()) / 60_000);
}

export function formatPolishDate(dateStr: string): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dow = getDayOfWeek(dateStr);
  return `${POLISH_DAYS[dow]}, ${d} ${POLISH_MONTHS_GENITIVE[m - 1]} ${y}`;
}

export function formatShortPolishDate(dateStr: string): string {
  const [, m, d] = dateStr.split('-').map(Number);
  const dow = POLISH_DAYS[getDayOfWeek(dateStr)];
  return `${dow.slice(0, 3)}, ${String(d).padStart(2, '0')}.${String(m).padStart(2, '0')}`;
}

export function normalizePolishPhone(raw: string): string {
  const cleaned = raw.replace(/[\s\-().]/g, '');
  if (/^\+48\d{9}$/.test(cleaned)) return cleaned;
  if (/^0048\d{9}$/.test(cleaned)) return `+48${cleaned.slice(4)}`;
  if (/^48\d{9}$/.test(cleaned)) return `+${cleaned}`;
  if (/^\d{9}$/.test(cleaned)) return `+48${cleaned}`;
  if (/^\+\d{9,15}$/.test(cleaned)) return cleaned;
  return cleaned;
}

export function isValidPhone(raw: string): boolean {
  const normalized = normalizePolishPhone(raw);
  return /^\+\d{9,15}$/.test(normalized);
}
