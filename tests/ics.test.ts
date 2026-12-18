import { describe, expect, it } from 'vitest';
import { generateIcsEvent } from '../src/worker/domain/ics';

describe('Generator pliku kalendarza (.ics)', () => {
  it('generuje poprawny plik RFC 5545 z konwersją do UTC i przypomnieniem 24h', () => {
    const ics = generateIcsEvent(
      {
        uid: 'wizyta-42',
        date: '2026-12-22',
        startMin: 630, // 10:30 CET => 09:30 UTC
        endMin: 720, // 12:00 CET => 11:00 UTC
        summary: 'Coś na pazurach: Manicure hybrydowy',
        description: 'Usługa: Manicure hybrydowy\nKoszt: 110 zł',
        location: 'ul. Kwiatowa 12, Kraków',
      },
      new Date('2026-12-18T12:00:00Z'),
    );

    expect(ics).toContain('BEGIN:VCALENDAR');
    expect(ics).toContain('BEGIN:VEVENT');
    expect(ics).toContain('DTSTART:20261222T093000Z');
    expect(ics).toContain('DTEND:20261222T110000Z');
    expect(ics).toContain('SUMMARY:Coś na pazurach: Manicure hybrydowy');
    expect(ics).toContain('LOCATION:ul. Kwiatowa 12\\, Kraków');
    expect(ics).toContain('TRIGGER:-PT24H');
    expect(ics).toContain('END:VCALENDAR');
  });
});
