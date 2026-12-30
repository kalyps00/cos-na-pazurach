import { useEffect, useState } from 'react';
import {
  BarChart3,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Clock,
  Sparkles,
  Users,
  Wallet,
} from 'lucide-react';
import { adminApi, type AdminStatsResponse } from '../../lib/api';
import { formatDuration, formatPolishDate, getMonthTitle } from '../../lib/format';

function shiftMonthStr(month: string, delta: number): string {
  const [y, m] = month.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1 + delta, 1));
  const ny = dt.getUTCFullYear();
  const nm = String(dt.getUTCMonth() + 1).padStart(2, '0');
  return `${ny}-${nm}`;
}

export function StatsTab() {
  const [month, setMonth] = useState<string>('');
  const [data, setData] = useState<AdminStatsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    adminApi
      .stats(month || undefined)
      .then((res) => {
        if (!cancelled) {
          setData(res);
          if (!month) setMonth(res.month);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Nie udało się załadować statystyk.');
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [month]);

  const monthTitle = (() => {
    const target = month || data?.month;
    if (!target) return '';
    const [y, m] = target.split('-').map(Number);
    return getMonthTitle(y, m - 1);
  })();

  const maxServiceCount = data?.top_services[0]?.count || 1;

  return (
    <div className="space-y-4">
      {/* Nawigacja miesiąca */}
      <div className="bg-white rounded-2xl border border-[#f0dde3] px-4 py-3 flex items-center justify-between">
        <button
          type="button"
          onClick={() => month && setMonth(shiftMonthStr(month, -1))}
          className="p-2 rounded-xl hover:bg-[#fdf2f5] text-[#5c434d]"
          aria-label="Poprzedni miesiąc"
        >
          <ChevronLeft className="w-5 h-5" />
        </button>
        <div className="text-center">
          <div className="text-xs text-[#8d747e]">Podsumowanie miesiąca</div>
          <div className="text-base font-bold text-[#2b1f24] capitalize">{monthTitle}</div>
        </div>
        <button
          type="button"
          onClick={() => month && setMonth(shiftMonthStr(month, 1))}
          className="p-2 rounded-xl hover:bg-[#fdf2f5] text-[#5c434d]"
          aria-label="Następny miesiąc"
        >
          <ChevronRight className="w-5 h-5" />
        </button>
      </div>

      {error && (
        <div className="bg-rose-50 border border-rose-200 text-rose-800 rounded-xl p-3 text-xs">
          {error}
        </div>
      )}

      {loading && !data ? (
        <div className="text-center py-8 text-sm text-[#8d747e]">Ładuję statystyki...</div>
      ) : (
        data && (
          <>
            {/* 4 główne kafelki KPI */}
            <div className="grid grid-cols-2 gap-2.5">
              <div className="bg-white rounded-2xl border border-[#f0dde3] p-4 space-y-1">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-[#8d747e]">
                  <Wallet className="w-4 h-4 text-[#c94f7c]" />
                  Przychód
                </div>
                <div className="text-xl font-extrabold text-[#b33c69]">
                  {data.summary.total_revenue_pln} zł
                </div>
                <div className="text-[11px] text-[#8d747e]">
                  Wykonane: {data.summary.completed_revenue_pln} zł
                </div>
              </div>

              <div className="bg-white rounded-2xl border border-[#f0dde3] p-4 space-y-1">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-[#8d747e]">
                  <CalendarDays className="w-4 h-4 text-[#c94f7c]" />
                  Wizyty
                </div>
                <div className="text-xl font-extrabold text-[#2b1f24]">
                  {data.summary.active_count}
                </div>
                <div className="text-[11px] text-[#8d747e]">
                  {data.summary.completed_count} wyk. · {data.summary.confirmed_count} zaplan.
                </div>
              </div>

              <div className="bg-white rounded-2xl border border-[#f0dde3] p-4 space-y-1">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-[#8d747e]">
                  <Clock className="w-4 h-4 text-[#c94f7c]" />
                  Czas pracy
                </div>
                <div className="text-xl font-extrabold text-[#2b1f24]">
                  {formatDuration(data.summary.total_minutes)}
                </div>
                <div className="text-[11px] text-[#8d747e]">Łączny czas zabiegów</div>
              </div>

              <div className="bg-white rounded-2xl border border-[#f0dde3] p-4 space-y-1">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-[#8d747e]">
                  <Users className="w-4 h-4 text-[#c94f7c]" />
                  Klientki
                </div>
                <div className="text-xl font-extrabold text-[#2b1f24]">
                  {data.summary.unique_clients}
                </div>
                <div className="text-[11px] text-[#8d747e]">
                  Odwołane: {data.summary.cancelled_count} · No-show: {data.summary.no_show_count}
                </div>
              </div>
            </div>

            {/* Najpopularniejsze usługi */}
            <section className="bg-white rounded-2xl border border-[#f0dde3] p-4 space-y-3">
              <h2 className="text-sm font-bold text-[#2b1f24] flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-[#c94f7c]" />
                Usługi w tym miesiącu
              </h2>
              {data.top_services.length === 0 ? (
                <p className="text-xs text-[#8d747e]">Brak wizyt w wybranym miesiącu.</p>
              ) : (
                <div className="space-y-2.5">
                  {data.top_services.map((svc) => {
                    const pct = Math.max(8, Math.round((svc.count / maxServiceCount) * 100));
                    return (
                      <div key={svc.name} className="space-y-1">
                        <div className="flex items-center justify-between text-xs gap-2">
                          <span className="font-semibold text-[#2b1f24] truncate">{svc.name}</span>
                          <span className="text-[#7a626b] shrink-0">
                            <strong>{svc.count}×</strong> · {svc.revenue_pln} zł
                          </span>
                        </div>
                        <div className="h-2 rounded-full bg-[#fdf0f4] overflow-hidden">
                          <div
                            className="h-full rounded-full bg-gradient-to-r from-[#c94f7c] to-[#e486a5]"
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>

            {/* Rozkład po dniach */}
            <section className="bg-white rounded-2xl border border-[#f0dde3] p-4 space-y-2.5">
              <h2 className="text-sm font-bold text-[#2b1f24] flex items-center gap-2">
                <BarChart3 className="w-4 h-4 text-[#c94f7c]" />
                Dni z wizytami ({data.daily.length})
              </h2>
              {data.daily.length === 0 ? (
                <p className="text-xs text-[#8d747e]">Brak zapisanych dni w tym miesiącu.</p>
              ) : (
                <div className="divide-y divide-[#f6eaee]">
                  {data.daily.map((d) => (
                    <div
                      key={d.date}
                      className="py-2 flex items-center justify-between text-xs gap-2"
                    >
                      <span className="font-medium text-[#2b1f24]">
                        {formatPolishDate(d.date)}
                      </span>
                      <span className="text-[#7a626b] shrink-0">
                        {d.count} {d.count === 1 ? 'wizyta' : d.count < 5 ? 'wizyty' : 'wizyt'} ·{' '}
                        <strong className="text-[#b33c69]">{d.revenue_pln} zł</strong>
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </>
        )
      )}
    </div>
  );
}
