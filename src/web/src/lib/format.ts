const DAYS_SHORT = ['Nd', 'Pn', 'Wt', 'Śr', 'Cz', 'Pt', 'Sb'];
const DAYS_FULL = [
  'niedziela',
  'poniedziałek',
  'wtorek',
  'środa',
  'czwartek',
  'piątek',
  'sobota',
];
const MONTHS_NOM = [
  'Styczeń',
  'Luty',
  'Marzec',
  'Kwiecień',
  'Maj',
  'Czerwiec',
  'Lipiec',
  'Sierpień',
  'Wrzesień',
  'Październik',
  'Listopad',
  'Grudzień',
];
const MONTHS_GEN = [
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

export function formatDuration(min: number): string {
  const h = Math.floor(min / 60);
  const m = min % 60;
  if (h === 0) return `${m} min`;
  if (m === 0) return `${h}h`;
  return `${h}h ${m} min`;
}

export function getDayOfWeek(dateStr: string): number {
  const [y, m, d] = dateStr.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

export function addDays(dateStr: string, days: number): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}-${String(
    dt.getUTCDate(),
  ).padStart(2, '0')}`;
}

export function formatPolishDate(dateStr: string): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dow = getDayOfWeek(dateStr);
  return `${DAYS_FULL[dow]}, ${d} ${MONTHS_GEN[m - 1]} ${y}`;
}

export function formatShortDate(dateStr: string): string {
  const [, m, d] = dateStr.split('-').map(Number);
  const dow = getDayOfWeek(dateStr);
  return `${DAYS_SHORT[dow]} ${String(d).padStart(2, '0')}.${String(m).padStart(2, '0')}`;
}

export function formatDayShortLabel(dateStr: string): { dow: string; day: string } {
  const [, , d] = dateStr.split('-').map(Number);
  return { dow: DAYS_SHORT[getDayOfWeek(dateStr)], day: String(d) };
}

export function getMonthTitle(year: number, monthIndex0: number): string {
  return `${MONTHS_NOM[monthIndex0]} ${year}`;
}

/** Zwraca siatkę kalendarza (poniedziałek -> niedziela) z pustymi polami `null` na początku */
export function buildMonthGrid(year: number, monthIndex0: number): Array<string | null> {
  const firstDayDow = new Date(Date.UTC(year, monthIndex0, 1)).getUTCDay();
  const leadingBlanks = firstDayDow === 0 ? 6 : firstDayDow - 1;
  const daysInMonth = new Date(Date.UTC(year, monthIndex0 + 1, 0)).getUTCDate();
  const cells: Array<string | null> = [];
  for (let i = 0; i < leadingBlanks; i++) cells.push(null);
  for (let d = 1; d <= daysInMonth; d++) {
    cells.push(
      `${year}-${String(monthIndex0 + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`,
    );
  }
  return cells;
}

export function dayNameFromDow(dow: number): string {
  return DAYS_FULL[dow] ? DAYS_FULL[dow][0].toUpperCase() + DAYS_FULL[dow].slice(1) : '';
}
