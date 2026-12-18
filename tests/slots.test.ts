import { describe, expect, it } from 'vitest';
import { computeAvailableSlots, hasTimeConflict } from '../src/worker/domain/slots';
import {
  formatMinutes,
  normalizePolishPhone,
  warsawDateTimeToUtcDate,
} from '../src/worker/domain/time';

const FIXED_NOW = new Date('2026-12-18T10:00:00Z'); // piątek

describe('Algorytm terminarza Anti-Gap (bez dziur)', () => {
  it('na pustym dniu blokuje martwą poranną lukę 30 min (np. 09:30 przy starcie 09:00)', () => {
    const slots = computeAvailableSlots({
      date: '2026-12-21', // poniedziałek
      durationMin: 75,
      bufferMin: 15,
      slotMode: 'anti_gap',
      fixedSlots: [],
      minUsefulGapMin: 60,
      minLeadHours: 2,
      maxAdvanceDays: 45,
      window: { isWorking: true, startMin: 540, endMin: 1080 }, // 09:00 - 18:00
      busy: [],
      now: FIXED_NOW,
    });

    const labels = slots.map((s) => s.label);
    expect(labels).toContain('09:00');
    expect(labels).not.toContain('09:30'); // zostawiłoby bezużyteczne 30 min przed wizytą!
    expect(labels).toContain('10:00');
    expect(labels).toContain('16:45'); // kończy równo o 18:00!
    expect(labels).not.toContain('16:30'); // zostawiłoby martwe 15 min na końcu dnia
  });

  it('dokleja kolejną wizytę bezpośrednio po istniejącej wizycie + bufor i nie tworzy dziur', () => {
    // Istniejąca wizyta: 10:00 - 11:15 + 15 min bufor => zajęte [600, 690] (10:00 - 11:30)
    const slots = computeAvailableSlots({
      date: '2026-12-21',
      durationMin: 75,
      bufferMin: 15,
      slotMode: 'anti_gap',
      fixedSlots: [],
      minUsefulGapMin: 60,
      minLeadHours: 2,
      maxAdvanceDays: 45,
      window: { isWorking: true, startMin: 540, endMin: 1080 },
      busy: [{ start_min: 600, end_min: 690, kind: 'appointment' }],
      now: FIXED_NOW,
    });

    const labels = slots.map((s) => s.label);
    // Przed 10:00 jest tylko 60 min (za mało na 75 min + 15 min bufor)
    expect(labels.some((l) => l < '11:30')).toBe(false);
    // Doklejony idealnie o 11:30 (recommended = true)
    const docked = slots.find((s) => s.label === '11:30');
    expect(docked).toBeDefined();
    expect(docked?.recommended).toBe(true);
    // Nie proponuje 12:00 (zostawiłoby martwą 30-minutową lukę 11:30–12:00!)
    expect(labels).not.toContain('12:00');
    // 12:30 jest OK (zostawia pełne 60 min luki 11:30–12:30)
    expect(labels).toContain('12:30');
  });

  it('używa fallbacku krawędziowego gdy luka mieści usługę, ale jest niepodzielna (np. 105 min dla 75 min)', () => {
    // Praca 09:00-14:00, wizyta 10:45-14:00 => luka 09:00-10:45 (105 min).
    // Dla 75 min + 15 min bufor = 90 min -> zostaje 15 min niepodzielnej reszty.
    // Algorytm NIE powinien ukrywać całego slotu, tylko zaproponować 09:00 (i 09:15) przy krawędzi!
    const slots = computeAvailableSlots({
      date: '2026-12-21',
      durationMin: 75,
      bufferMin: 15,
      slotMode: 'anti_gap',
      fixedSlots: [],
      minUsefulGapMin: 60,
      minLeadHours: 2,
      maxAdvanceDays: 45,
      window: { isWorking: true, startMin: 540, endMin: 840 },
      busy: [{ start_min: 645, end_min: 840, kind: 'appointment' }],
      now: FIXED_NOW,
    });

    expect(slots.map((s) => s.label)).toContain('09:00');
  });

  it('respektuje tryb fixed (sztywne godziny startu) oraz blokady przerw', () => {
    const slots = computeAvailableSlots({
      date: '2026-12-21',
      durationMin: 90,
      bufferMin: 15,
      slotMode: 'fixed',
      fixedSlots: ['09:00', '11:00', '13:30', '15:30'],
      minUsefulGapMin: 60,
      minLeadHours: 2,
      maxAdvanceDays: 45,
      window: { isWorking: true, startMin: 540, endMin: 1080 },
      busy: [{ start_min: 780, end_min: 840, kind: 'block' }], // Przerwa 13:00-14:00 blokuje 13:30
      now: FIXED_NOW,
    });

    expect(slots.map((s) => s.label)).toEqual(['09:00', '11:00', '15:30']);
  });

  it('zwraca pustą listę dla dnia wolnego', () => {
    const slots = computeAvailableSlots({
      date: '2026-12-20',
      durationMin: 60,
      bufferMin: 15,
      slotMode: 'anti_gap',
      fixedSlots: [],
      minUsefulGapMin: 60,
      minLeadHours: 2,
      maxAdvanceDays: 45,
      window: { isWorking: false, startMin: 540, endMin: 840 },
      busy: [],
      now: FIXED_NOW,
    });
    expect(slots).toEqual([]);
  });

  it('wykrywa kolizje z uwzględnieniem bufora dezynfekcji', () => {
    const existing = [{ start_min: 600, end_min: 675, buffer_min: 15 }]; // 10:00-11:15 + 15m => do 11:30
    expect(hasTimeConflict(675, 735, 15, existing, [])).toBe(true); // 11:15 wchodzi w bufor
    expect(hasTimeConflict(690, 750, 15, existing, [])).toBe(false); // 11:30 czysto po buforze
    expect(hasTimeConflict(540, 585, 15, existing, [])).toBe(false); // 09:00-09:45 + 15m => 10:00 (OK)
    expect(hasTimeConflict(540, 595, 15, existing, [])).toBe(true); // 09:00-09:55 + 15m => 10:10 (kolizja)
  });
});

describe('Strefa Europe/Warsaw (CET/CEST) i normalizacja telefonów', () => {
  it('poprawnie przelicza czas zimowy (CET +01:00) i letni (CEST +02:00) na UTC', () => {
    const winter = warsawDateTimeToUtcDate('2026-12-22', 600); // 10:00 CET => 09:00 UTC
    expect(winter.toISOString()).toBe('2026-12-22T09:00:00.000Z');

    const summer = warsawDateTimeToUtcDate('2026-07-15', 600); // 10:00 CEST => 08:00 UTC
    expect(summer.toISOString()).toBe('2026-07-15T08:00:00.000Z');
  });

  it('normalizuje polskie numery telefonów', () => {
    expect(normalizePolishPhone('600 123 456')).toBe('+48600123456');
    expect(normalizePolishPhone('600-123-456')).toBe('+48600123456');
    expect(normalizePolishPhone('+48 600 123 456')).toBe('+48600123456');
    expect(normalizePolishPhone('48600123456')).toBe('+48600123456');
    expect(formatMinutes(570)).toBe('09:30');
  });
});
