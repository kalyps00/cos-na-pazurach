import { useEffect, useState } from 'react';
import { AlertTriangle, Calendar, CheckCircle2, Download, XCircle } from 'lucide-react';
import type { BookingConfirmation } from '../../../shared/types';
import { publicApi } from '../lib/api';
import { formatDuration, formatPolishDate } from '../lib/format';

export function ManageBookingPage({
  token,
  onNavigate,
}: {
  token: string;
  onNavigate: (path: string) => void;
}) {
  const [booking, setBooking] = useState<BookingConfirmation | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [cancelling, setCancelling] = useState(false);
  const [confirmStep, setConfirmStep] = useState(false);

  const load = () => {
    setLoading(true);
    setError(null);
    publicApi
      .getBooking(token)
      .then(setBooking)
      .catch((err) =>
        setError(err instanceof Error ? err.message : 'Nie znaleziono wizyty.'),
      )
      .finally(() => setLoading(false));
  };

  useEffect(load, [token]);

  const handleCancel = async () => {
    setCancelling(true);
    setError(null);
    try {
      await publicApi.cancelBooking(token);
      setConfirmStep(false);
      load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Nie udało się odwołać wizyty.');
    } finally {
      setCancelling(false);
    }
  };

  return (
    <div className="min-h-screen px-4 py-8">
      <div className="max-w-md mx-auto space-y-4">
        <div className="text-center">
          <button
            type="button"
            onClick={() => onNavigate('/')}
            className="text-sm font-bold text-[#c94f7c]"
          >
            ← Wróć do zapisów
          </button>
        </div>

        {loading && (
          <div className="bg-white rounded-2xl border border-[#f0dde3] p-8 text-center text-sm text-[#7a626b]">
            Ładuję szczegóły wizyty...
          </div>
        )}

        {!loading && error && !booking && (
          <div className="bg-white rounded-2xl border border-[#f0dde3] p-6 text-center space-y-3">
            <AlertTriangle className="w-8 h-8 text-amber-500 mx-auto" />
            <p className="text-sm text-[#5c434d]">{error}</p>
            <button
              type="button"
              onClick={() => onNavigate('/')}
              className="px-4 py-2.5 rounded-xl bg-[#c94f7c] text-white text-sm font-semibold"
            >
              Zarezerwuj nową wizytę
            </button>
          </div>
        )}

        {booking && (
          <div className="bg-white rounded-2xl border border-[#f0dde3] overflow-hidden">
            <div className="bg-gradient-to-r from-[#c94f7c] to-[#e07a9a] px-5 py-4 text-white">
              <div className="text-xs opacity-90">{booking.studio_name}</div>
              <h1 className="text-lg font-bold mt-0.5">Szczegóły Twojej wizyty</h1>
            </div>

            <div className="p-5 space-y-4">
              {error && (
                <div className="bg-red-50 border border-red-200 text-red-800 rounded-xl p-3 text-xs">
                  {error}
                </div>
              )}

              <div className="flex items-center gap-2">
                {booking.status === 'confirmed' && (
                  <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-50 text-emerald-700 text-xs font-semibold">
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    Potwierdzona
                  </span>
                )}
                {booking.status === 'cancelled' && (
                  <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-rose-50 text-rose-700 text-xs font-semibold">
                    <XCircle className="w-3.5 h-3.5" />
                    Odwołana
                  </span>
                )}
                {booking.status === 'completed' && (
                  <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-slate-100 text-slate-700 text-xs font-semibold">
                    Zakończona
                  </span>
                )}
              </div>

              <div className="bg-[#fdf7f9] border border-[#f3dce3] rounded-xl p-4 space-y-2 text-sm">
                <div className="font-bold text-[#2b1f24] flex items-center gap-2">
                  <Calendar className="w-4 h-4 text-[#c94f7c]" />
                  {formatPolishDate(booking.date)}
                </div>
                <div className="text-[#b33c69] font-bold">
                  Godzina: {booking.start_label} – {booking.end_label}
                </div>
                <div className="text-[#5c434d]">{booking.service_name}</div>
                {booking.addons.length > 0 && (
                  <div className="text-xs text-[#7a626b]">
                    Dodatki: {booking.addons.map((a) => a.name).join(', ')}
                  </div>
                )}
                <div className="pt-2 border-t border-[#f2dce2] flex justify-between text-xs text-[#7a626b]">
                  <span>Czas: {formatDuration(booking.total_duration_min)}</span>
                  <span className="font-bold text-[#2b1f24]">{booking.total_price_pln} zł</span>
                </div>
              </div>

              {booking.status === 'confirmed' && (
                <div className="space-y-2.5">
                  <a
                    href={`/api/public/bookings/${booking.cancel_token}/calendar.ics`}
                    className="w-full py-2.5 px-4 rounded-xl bg-[#fdf0f4] text-[#9b2f58] font-semibold text-sm flex items-center justify-center gap-2"
                  >
                    <Download className="w-4 h-4" />
                    Pobierz do kalendarza (.ics)
                  </a>

                  {booking.can_cancel ? (
                    confirmStep ? (
                      <div className="bg-rose-50 border border-rose-200 rounded-xl p-3.5 space-y-2.5">
                        <p className="text-xs text-rose-900 font-medium">
                          Czy na pewno chcesz odwołać tę wizytę? Termin wróci do wolnych godzin.
                        </p>
                        <div className="flex gap-2">
                          <button
                            type="button"
                            onClick={() => setConfirmStep(false)}
                            className="flex-1 py-2 rounded-lg bg-white border border-rose-200 text-xs font-semibold text-[#5c434d]"
                          >
                            Nie, zostaw
                          </button>
                          <button
                            type="button"
                            disabled={cancelling}
                            onClick={handleCancel}
                            className="flex-1 py-2 rounded-lg bg-rose-600 text-white text-xs font-semibold disabled:opacity-50"
                          >
                            {cancelling ? 'Odwołuję...' : 'Tak, odwołaj'}
                          </button>
                        </div>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmStep(true)}
                        className="w-full py-2.5 px-4 rounded-xl border border-rose-200 text-rose-700 font-semibold text-sm hover:bg-rose-50"
                      >
                        Odwołaj wizytę
                      </button>
                    )
                  ) : (
                    <p className="text-xs text-[#8d747e] text-center">
                      Odwołanie online jest możliwe najpóźniej {booking.cancel_limit_hours}h przed
                      wizytą. Jeśli musisz przełożyć termin, napisz proszę bezpośrednio na
                      Instagramie lub SMS-em.
                    </p>
                  )}
                </div>
              )}

              {booking.status === 'cancelled' && (
                <button
                  type="button"
                  onClick={() => onNavigate('/')}
                  className="w-full py-3 rounded-xl bg-[#c94f7c] text-white text-sm font-bold"
                >
                  Wybierz nowy termin
                </button>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
