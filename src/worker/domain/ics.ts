import { warsawDateTimeToUtcDate } from './time';

export interface IcsEventInput {
  uid: string;
  date: string;
  startMin: number;
  endMin: number;
  summary: string;
  description: string;
  location?: string;
}

function formatIcsUtc(dt: Date): string {
  const yyyy = dt.getUTCFullYear();
  const mm = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(dt.getUTCDate()).padStart(2, '0');
  const hh = String(dt.getUTCHours()).padStart(2, '0');
  const mi = String(dt.getUTCMinutes()).padStart(2, '0');
  const ss = String(dt.getUTCSeconds()).padStart(2, '0');
  return `${yyyy}${mm}${dd}T${hh}${mi}${ss}Z`;
}

function escapeIcsText(text: string): string {
  return text
    .replace(/\\/g, '\\\\')
    .replace(/\r\n/g, '\\n')
    .replace(/\n/g, '\\n')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,');
}

export function generateIcsEvent(input: IcsEventInput, now: Date = new Date()): string {
  const dtStart = warsawDateTimeToUtcDate(input.date, input.startMin);
  const dtEnd = warsawDateTimeToUtcDate(input.date, input.endMin);

  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Cos na pazurach//Mini-Booksy//PL',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'BEGIN:VEVENT',
    `UID:${escapeIcsText(input.uid)}@cosnapazurach.pl`,
    `DTSTAMP:${formatIcsUtc(now)}`,
    `DTSTART:${formatIcsUtc(dtStart)}`,
    `DTEND:${formatIcsUtc(dtEnd)}`,
    `SUMMARY:${escapeIcsText(input.summary)}`,
    `DESCRIPTION:${escapeIcsText(input.description)}`,
  ];

  if (input.location && input.location.trim().length > 0) {
    lines.push(`LOCATION:${escapeIcsText(input.location.trim())}`);
  }

  lines.push(
    'BEGIN:VALARM',
    'TRIGGER:-PT24H',
    'ACTION:DISPLAY',
    `DESCRIPTION:${escapeIcsText('Przypomnienie o wizycie: ' + input.summary)}`,
    'END:VALARM',
    'END:VEVENT',
    'END:VCALENDAR',
    '',
  );

  return lines.join('\r\n');
}
