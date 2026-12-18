import type { SlotMode, SlotOption } from '../../shared/types';
import {
  addDays,
  diffDays,
  formatMinutes,
  getNowInWarsaw,
  parseTimeToMinutes,
  warsawDateTimeToUtcDate,
} from './time';

export interface BusyInterval {
  start_min: number;
  end_min: number;
  /** Czy po tym bloku istnieje bufor techniczny już wliczony w end_min (np. wizyta) */
  kind: 'appointment' | 'block';
}

export interface DayScheduleWindow {
  isWorking: boolean;
  startMin: number;
  endMin: number;
  note?: string;
}

export interface ComputeSlotsInput {
  date: string;
  durationMin: number;
  bufferMin: number;
  slotMode: SlotMode;
  fixedSlots: string[];
  minUsefulGapMin: number;
  minLeadHours: number;
  maxAdvanceDays: number;
  window: DayScheduleWindow;
  busy: BusyInterval[];
  now?: Date;
}

interface FreeGap {
  start: number;
  end: number;
  touchesWorkStart: boolean;
  touchesWorkEnd: boolean;
  /** Czy koniec luki to początek innej wizyty (wtedy przed nią potrzebujemy bufora dezynfekcji) */
  followedByAppointment: boolean;
}

function mergeBusyIntervals(
  intervals: BusyInterval[],
  workStart: number,
  workEnd: number,
): BusyInterval[] {
  const clipped = intervals
    .map((b) => ({
      start_min: Math.max(workStart, b.start_min),
      end_min: Math.min(workEnd, b.end_min),
      kind: b.kind,
    }))
    .filter((b) => b.end_min > b.start_min)
    .sort((a, b) => a.start_min - b.start_min || a.end_min - b.end_min);

  const merged: BusyInterval[] = [];
  for (const item of clipped) {
    const prev = merged[merged.length - 1];
    if (!prev || item.start_min > prev.end_min) {
      merged.push({ ...item });
    } else {
      prev.end_min = Math.max(prev.end_min, item.end_min);
      if (item.kind === 'appointment') {
        prev.kind = 'appointment';
      }
    }
  }
  return merged;
}

function computeFreeGaps(
  workStart: number,
  workEnd: number,
  mergedBusy: BusyInterval[],
): FreeGap[] {
  const gaps: FreeGap[] = [];
  let cursor = workStart;

  for (const b of mergedBusy) {
    if (b.start_min > cursor) {
      gaps.push({
        start: cursor,
        end: b.start_min,
        touchesWorkStart: cursor === workStart,
        touchesWorkEnd: false,
        followedByAppointment: b.kind === 'appointment',
      });
    }
    cursor = Math.max(cursor, b.end_min);
  }

  if (cursor < workEnd) {
    gaps.push({
      start: cursor,
      end: workEnd,
      touchesWorkStart: cursor === workStart,
      touchesWorkEnd: true,
      followedByAppointment: false,
    });
  }

  return gaps;
}

/**
 * Wyznacza dostępne godziny rozpoczęcia wizyty dla zadanego dnia.
 * Tryb `anti_gap` dba o to, aby nie powstawały bezużyteczne dziury (< minUsefulGapMin) w terminarzu dnia.
 */
export function computeAvailableSlots(input: ComputeSlotsInput): SlotOption[] {
  const {
    date,
    durationMin,
    bufferMin,
    slotMode,
    fixedSlots,
    minUsefulGapMin,
    minLeadHours,
    maxAdvanceDays,
    window,
    busy,
    now = new Date(),
  } = input;

  if (!window.isWorking || window.endMin <= window.startMin) {
    return [];
  }

  const warsawNow = getNowInWarsaw(now);
  const daysAhead = diffDays(date, warsawNow.date);
  if (daysAhead < 0 || daysAhead > maxAdvanceDays) {
    return [];
  }

  const minAllowedUtcMs = now.getTime() + Math.max(0, minLeadHours) * 3_600_000;
  const hasAppointments = busy.some((b) => b.kind === 'appointment');
  const mergedBusy = mergeBusyIntervals(busy, window.startMin, window.endMin);
  const gaps = computeFreeGaps(window.startMin, window.endMin, mergedBusy);

  const candidates = new Map<number, { recommended: boolean }>();

  const isAfterLeadTime = (startMin: number): boolean => {
    const slotUtc = warsawDateTimeToUtcDate(date, startMin);
    return slotUtc.getTime() >= minAllowedUtcMs;
  };

  for (const gap of gaps) {
    // Jeżeli po luce jest kolejna wizyta, musimy zostawić bufor na dezynfekcję przed nią.
    // Na sam koniec dnia pracy (touchesWorkEnd) pozwalamy, by usługa kończyła się równo z końcem zmiany.
    const requiredSpan = gap.followedByAppointment ? durationMin + bufferMin : durationMin;
    if (gap.end - gap.start < requiredSpan) {
      continue;
    }

    const maxStart = gap.end - requiredSpan;

    if (slotMode === 'fixed') {
      for (const hhmm of fixedSlots) {
        let startMin: number;
        try {
          startMin = parseTimeToMinutes(hhmm);
        } catch {
          continue;
        }
        if (startMin >= gap.start && startMin <= maxStart && isAfterLeadTime(startMin)) {
          candidates.set(startMin, { recommended: startMin === gap.start });
        }
      }
      continue;
    }

    if (slotMode === 'interval_30') {
      const firstGrid = Math.ceil(gap.start / 30) * 30;
      const gridStarts = new Set<number>();
      // Zawsze uwzględnij dokładny początek luki jeśli nie leży na siatce 30-min (np. 10:15 po wizycie 75 min + 15 min)
      if (gap.start % 30 !== 0) {
        gridStarts.add(gap.start);
      }
      for (let t = firstGrid; t <= maxStart; t += 30) {
        gridStarts.add(t);
      }
      for (const t of gridStarts) {
        if (t >= gap.start && t <= maxStart && isAfterLeadTime(t)) {
          candidates.set(t, { recommended: t === gap.start || t === maxStart });
        }
      }
      continue;
    }

    // === TRYB ANTI_GAP („Bez dziur”) ===
    // Budujemy zbiór sensownych kandydatów: krawędzie luki (idealne doklejenie) + siatka co 30 min
    const rawStarts = new Set<number>();
    rawStarts.add(gap.start);
    rawStarts.add(maxStart);
    const firstGrid = Math.ceil(gap.start / 30) * 30;
    for (let t = firstGrid; t <= maxStart; t += 30) {
      rawStarts.add(t);
    }

    const sortedStarts = Array.from(rawStarts)
      .filter((t) => t >= gap.start && t <= maxStart && isAfterLeadTime(t))
      .sort((a, b) => a - b);

    if (sortedStarts.length === 0) {
      continue;
    }

    const strictValid: Array<{ t: number; recommended: boolean }> = [];

    for (const t of sortedStarts) {
      const leftGap = t - gap.start;
      // Luka po prawej uwzględnia bufor po nowej wizycie, jeśli przed końcem luki zmieściłaby się jeszcze kolejna wizyta
      const rightGap = gap.followedByAppointment
        ? gap.end - (t + durationMin + bufferMin)
        : gap.end - (t + durationMin);

      const leftOk = leftGap === 0 || leftGap >= minUsefulGapMin;
      const rightOk = rightGap === 0 || rightGap >= minUsefulGapMin;

      // Gdy dzień ma już wizyty, wymagamy braku martwych luk z obu stron.
      // Gdy dzień jest pusty, też unikamy bezsensownej 30-min przerwy od początku zmiany lub na sam koniec.
      if (leftOk && rightOk) {
        const isDocked =
          (hasAppointments && (leftGap === 0 || rightGap === 0)) ||
          (!hasAppointments && t === window.startMin);
        strictValid.push({ t, recommended: isDocked });
      }
    }

    if (strictValid.length > 0) {
      for (const item of strictValid) {
        candidates.set(item.t, { recommended: item.recommended });
      }
    } else {
      // Fallback: luka jest wystarczająca na usługę, ale niepodzielna na dwie usługi (np. 105 min dla usługi 75 min).
      // Zamiast ukrywać cały wolny czas, proponujemy skrajne pozycje (początek / koniec luki), by nie rozbijać reszty na dwie mini-dziury.
      const fallbackEdge = new Set<number>();
      if (isAfterLeadTime(gap.start)) fallbackEdge.add(gap.start);
      if (isAfterLeadTime(maxStart)) fallbackEdge.add(maxStart);
      for (const t of fallbackEdge) {
        candidates.set(t, { recommended: true });
      }
    }
  }

  return Array.from(candidates.entries())
    .sort((a, b) => a[0] - b[0])
    .map(([startMin, meta]) => ({
      start_min: startMin,
      end_min: startMin + durationMin,
      label: formatMinutes(startMin),
      end_label: formatMinutes(startMin + durationMin),
      recommended: meta.recommended,
    }));
}

/** Sprawdza, czy nowa wizyta [startMin, endMin] (z buforem) koliduje z istniejącymi blokami */
export function hasTimeConflict(
  startMin: number,
  endMin: number,
  bufferMin: number,
  existingAppointments: Array<{ start_min: number; end_min: number; buffer_min: number }>,
  existingBlocks: Array<{ start_min: number; end_min: number }>,
): boolean {
  const newEndWithBuffer = endMin + bufferMin;
  for (const appt of existingAppointments) {
    const existingEndWithBuffer = appt.end_min + appt.buffer_min;
    // Konflikt gdy nowy przedział (z buforem po sobie) nachodzi na początek starego
    // LUB stary przedział (z buforem po sobie) nachodzi na początek nowego
    if (startMin < existingEndWithBuffer && newEndWithBuffer > appt.start_min) {
      return true;
    }
  }
  for (const block of existingBlocks) {
    if (startMin < block.end_min && endMin > block.start_min) {
      return true;
    }
  }
  return false;
}

export function listDateRange(startDate: string, daysCount: number): string[] {
  const result: string[] = [];
  for (let i = 0; i < daysCount; i++) {
    result.push(addDays(startDate, i));
  }
  return result;
}
