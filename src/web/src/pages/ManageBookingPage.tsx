import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Calendar,
  CalendarClock,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Download,
  ImagePlus,
  X,
  XCircle,
} from 'lucide-react';
import type {
  BookingConfirmation,
  DayAvailabilitySummary,
  SlotOption,
} from '../../../shared/types';
import { MAX_INSPO_IMAGES } from '../../../shared/inspo';
import { publicApi } from '../lib/api';
import {
  buildMonthGrid,
  formatDuration,
  formatPolishDate,
  getMonthTitle,
} from '../lib/format';
import { compressImageFile } from '../lib/image';

const WEEKDAYS_HEADER = ['Pn', 'Wt', 'Śr', 'Cz', 'Pt', 'Sb', 'Nd'];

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
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [cancelling, setCancelling] = useState(false);
  const [confirmStep, setConfirmStep] = useState(false);

  // Przełożenie terminu
  const [rescheduleOpen, setRescheduleOpen] = useState(false);
  const [availabilityMap, setAvailabilityMap] = useState<Map<string, DayAvailabilitySummary>>(
    new Map(),
  );
  const [loadingAvail, setLoadingAvail] = useState(false);
  const [viewYear, setViewYear] = useState(2026);
  const [viewMonth0, setViewMonth0] = useState(0);
  const [selectedDate, setSelectedDate] = useState<string | null>(null);
  const [slots, setSlots] = useState<SlotOption[]>([]);
  const [loadingSlots, setLoadingSlots] = useState(false);
  const [selectedSlot, setSelectedSlot] = useState<SlotOption | null>(null);
  const [rescheduling, setRescheduling] = useState(false);
  const [savingInspo, setSavingInspo] = useState(false);

  const load = () => {
    setLoading(true);
    setError(null);
    publicApi
      .getBooking(token)
      .then((res) => {
        setBooking(res);
        const [y, m] = (res.date || res.today).split('-').map(Number);
        if (y && m) {
          setViewYear(y);
          setViewMonth0(m - 1);
        }
      })
      .catch((err) =>
        setError(err instanceof Error ? err.message : 'Nie znaleziono wizyty.'),
      )
      .finally(() => setLoading(false));
  };

  useEffect(load, [token]);

  // Ładowanie dostępności po otwarciu panelu przekładania wizyty
  useEffect(() => {
    if (!rescheduleOpen || !booking) return;
    let cancelled = false;
    setLoadingAvail(true);
    setSelectedSlot(null);

    const fromDate = booking.today || new Date().toISOString().slice(0, 10);
    const days = Math.min(62, (booking.max_advance_days || 45) + 1);

    publicApi
      .availability(booking.total_duration_min, fromDate, days, booking.cancel_token)
      .then((res) => {
        if (cancelled) return;
        const map = new Map<string, DayAvailabilitySummary>();
        for (const d of res.days) {
          map.set(d.date, d);
        }
        setAvailabilityMap(map);

        const currentAvail =
          selectedDate && (map.get(selectedDate)?.available_count ?? 0) > 0;
        if (!currentAvail) {
          const preferred =
            (map.get(booking.date)?.available_count ?? 0) > 0
              ? map.get(booking.date)
              : res.days.find((d) => d.available_count > 0);
          if (preferred) {
            setSelectedDate(preferred.date);
            const [y, m] = preferred.date.split('-').map(Number);
            setViewYear(y);
            setViewMonth0(m - 1);
          } else {
            setSelectedDate(null);
            setSlots([]);
          }
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Nie udało się pobrać terminów.');
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingAvail(false);
      });

    return () => {
      cancelled = true;
    };
  }, [rescheduleOpen, booking]);

  // Ładowanie slotów dla wybranego dnia
  useEffect(() => {
    if (!rescheduleOpen || !booking || !selectedDate) return;
    let cancelled = false;
    setLoadingSlots(true);
    setSelectedSlot(null);

    publicApi
      .slots(selectedDate, booking.total_duration_min, booking.cancel_token)
      .then((res) => {
        if (!cancelled) {
          // Odfiltruj identyczny termin (ten sam dzień i godzina co obecna wizyta)
          const filtered = res.slots.filter(
            (s) => !(selectedDate === booking.date && s.start_min === booking.start_min),
          );
          setSlots(filtered);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          console.error(err);
          setSlots([]);
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingSlots(false);
      });

    return () => {
      cancelled = true;
    };
  }, [rescheduleOpen, booking, selectedDate]);

  const monthCells = useMemo(
    () => buildMonthGrid(viewYear, viewMonth0),
    [viewYear, viewMonth0],
  );

  const shiftMonth = (delta: number) => {
    const dt = new Date(Date.UTC(viewYear, viewMonth0 + delta, 1));
    setViewYear(dt.getUTCFullYear());
    setViewMonth0(dt.getUTCMonth());
  };

  const handleCancel = async () => {
    setCancelling(true);
    setError(null);
    setSuccessMsg(null);
    try {
      await publicApi.cancelBooking(token);
      setConfirmStep(false);
      setRescheduleOpen(false);
      load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Nie udało się odwołać wizyty.');
    } finally {
      setCancelling(false);
    }
  };

  const handleReschedule = async () => {
    if (!booking || !selectedDate || !selectedSlot) return;
    setRescheduling(true);
    setError(null);
    setSuccessMsg(null);
    try {
      const updated = await publicApi.rescheduleBooking(token, {
        date: selectedDate,
        start_min: selectedSlot.start_min,
      });
      setBooking(updated);
      setRescheduleOpen(false);
      setSelectedSlot(null);
      setSuccessMsg(
        `Termin został przełożony na ${formatPolishDate(updated.date)}, godz. ${updated.start_label}.`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Nie udało się przełożyć wizyty.');
    } finally {
      setRescheduling(false);
    }
  };

  const handleInspoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    if (files.length === 0 || !booking) return;
    const current = booking.inspo_images ?? [];
    const remaining = MAX_INSPO_IMAGES - current.length;
    if (remaining <= 0) return;

    setSavingInspo(true);
    setError(null);
    setSuccessMsg(null);
    try {
      const compressed: string[] = [];
      for (const f of files.slice(0, remaining)) {
        compressed.push(await compressImageFile(f, 560, 0.75));
      }
      const nextImages = [...current, ...compressed].slice(0, MAX_INSPO_IMAGES);
      const res = await publicApi.updateBookingInspo(token, nextImages);
      setBooking({
        ...booking,
        inspo_image_url: res.inspo_image_url,
        inspo_images: res.inspo_images,
      });
      setSuccessMsg('Zdjęcia inspo zostały zapisane przy Twojej wizycie!');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Nie udało się zapisać zdjęć inspo.');
    } finally {
      setSavingInspo(false);
      e.target.value = '';
    }
  };

  const handleRemoveInspoAt = async (index: number) => {
    if (!booking) return;
    const nextImages = (booking.inspo_images ?? []).filter((_, i) => i !== index);
    setSavingInspo(true);
    setError(null);
    try {
      const res = await publicApi.updateBookingInspo(token, nextImages);
      setBooking({
        ...booking,
        inspo_image_url: res.inspo_image_url,
        inspo_images: res.inspo_images,
      });
      setSuccessMsg('Zaktualizowano zdjęcia inspo.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Nie udało się usunąć zdjęcia.');
    } finally {
      setSavingInspo(false);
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
              {successMsg && (
                <div className="bg-emerald-50 border border-emerald-200 text-emerald-800 rounded-xl p-3 text-xs font-medium flex items-start gap-2">
                  <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{successMsg}</span>
                </div>
              )}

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
                  {/* Zdjęcia inspiracji (inspo) */}
                  <div className="bg-[#fdf7f9] border border-[#f2dce2] rounded-xl p-3.5 space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold text-[#5c434d]">
                        Twoje inspo przed wizytą ({booking.inspo_images?.length ?? 0}/
                        {MAX_INSPO_IMAGES})
                      </span>
                    </div>

                    {(booking.inspo_images?.length ?? 0) > 0 && (
                      <div className="grid grid-cols-2 gap-2">
                        {booking.inspo_images.map((imgUrl, idx) => (
                          <div
                            key={`manage-inspo-${idx}`}
                            className="relative aspect-square rounded-xl overflow-hidden border border-[#ebd6de]"
                          >
                            <img
                              src={imgUrl}
                              alt={`Twoje inspo ${idx + 1}`}
                              className="w-full h-full object-cover"
                            />
                            <button
                              type="button"
                              disabled={savingInspo}
                              aria-label="Usuń zdjęcie"
                              onClick={() => handleRemoveInspoAt(idx)}
                              className="absolute top-1.5 right-1.5 w-6 h-6 rounded-full bg-black/65 text-white flex items-center justify-center"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        ))}
                      </div>
                    )}

                    {(booking.inspo_images?.length ?? 0) < MAX_INSPO_IMAGES && (
                      <label className="w-full py-2 px-3 rounded-xl bg-white border border-[#e6c4d0] text-[#9b2f58] text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer hover:bg-[#fff6f9]">
                        <ImagePlus className="w-4 h-4" />
                        {savingInspo
                          ? 'Zapisuję zdjęcia...'
                          : (booking.inspo_images?.length ?? 0) > 0
                            ? 'Dodaj kolejne zdjęcia inspo'
                            : 'Dodaj zdjęcia inspo (do 4 zdjęć)'}
                        <input
                          type="file"
                          accept="image/*"
                          multiple
                          disabled={savingInspo}
                          onChange={handleInspoUpload}
                          className="hidden"
                        />
                      </label>
                    )}

                    <p className="text-[11px] text-[#8d747e]">
                      Zdjęcia usuwają się automatycznie 3 dni po terminie wizyty.
                    </p>
                  </div>

                  <a
                    href={`/api/public/bookings/${booking.cancel_token}/calendar.ics`}
                    className="w-full py-2.5 px-4 rounded-xl bg-[#fdf0f4] text-[#9b2f58] font-semibold text-sm flex items-center justify-center gap-2"
                  >
                    <Download className="w-4 h-4" />
                    Pobierz do kalendarza (.ics)
                  </a>

                  {booking.can_reschedule ? (
                    <>
                      <button
                        type="button"
                        onClick={() => {
                          setRescheduleOpen((v) => !v);
                          setConfirmStep(false);
                          setError(null);
                        }}
                        className="w-full py-2.5 px-4 rounded-xl border border-[#e6c4d0] bg-white text-[#9b2f58] font-semibold text-sm hover:bg-[#fff6f9] flex items-center justify-center gap-2"
                      >
                        <CalendarClock className="w-4 h-4" />
                        {rescheduleOpen ? 'Ukryj zmianę terminu' : 'Przełóż termin wizyty'}
                      </button>

                      {rescheduleOpen && (
                        <div className="bg-[#fdf7f9] border border-[#f0d8e0] rounded-2xl p-4 space-y-4">
                          <div className="flex items-center justify-between">
                            <button
                              type="button"
                              onClick={() => shiftMonth(-1)}
                              className="p-1.5 rounded-lg bg-white border border-[#ecd5dd] text-[#5c434d]"
                              aria-label="Poprzedni miesiąc"
                            >
                              <ChevronLeft className="w-4 h-4" />
                            </button>
                            <div className="text-sm font-bold text-[#2b1f24] capitalize">
                              {getMonthTitle(viewYear, viewMonth0)}
                            </div>
                            <button
                              type="button"
                              onClick={() => shiftMonth(1)}
                              className="p-1.5 rounded-lg bg-white border border-[#ecd5dd] text-[#5c434d]"
                              aria-label="Następny miesiąc"
                            >
                              <ChevronRight className="w-4 h-4" />
                            </button>
                          </div>

                          <div className="grid grid-cols-7 gap-1 text-center text-[11px] font-semibold text-[#8d747e]">
                            {WEEKDAYS_HEADER.map((d) => (
                              <div key={d}>{d}</div>
                            ))}
                          </div>

                          {loadingAvail ? (
                            <div className="py-6 text-center text-xs text-[#8d747e]">
                              Sprawdzam wolne dni...
                            </div>
                          ) : (
                            <div className="grid grid-cols-7 gap-1">
                              {monthCells.map((cell, idx) => {
                                if (!cell) return <div key={`empty-${idx}`} />;
                                const summary = availabilityMap.get(cell);
                                const availCount = summary?.available_count ?? 0;
                                const isSelected = selectedDate === cell;
                                const disabled = availCount === 0;
                                const dayNum = Number(cell.slice(8, 10));
                                return (
                                  <button
                                    key={cell}
                                    type="button"
                                    disabled={disabled}
                                    onClick={() => setSelectedDate(cell)}
                                    className={`py-2 rounded-xl text-xs font-semibold flex flex-col items-center justify-center transition ${
                                      isSelected
                                        ? 'bg-[#c94f7c] text-white shadow-xs'
                                        : disabled
                                          ? 'text-[#cbb8bf] cursor-not-allowed'
                                          : 'bg-white text-[#2b1f24] border border-[#f0dde3] hover:border-[#c94f7c]'
                                    }`}
                                  >
                                    <span>{dayNum}</span>
                                    <span
                                      className={`w-1 h-1 rounded-full mt-0.5 ${
                                        isSelected
                                          ? 'bg-white'
                                          : availCount > 0
                                            ? 'bg-emerald-500'
                                            : 'bg-transparent'
                                      }`}
                                    />
                                  </button>
                                );
                              })}
                            </div>
                          )}

                          {selectedDate && (
                            <div className="space-y-2 pt-2 border-t border-[#f0d8e0]">
                              <div className="text-xs font-bold text-[#5c434d] flex items-center gap-1.5">
                                <Clock className="w-3.5 h-3.5 text-[#c94f7c]" />
                                Wolne godziny — {formatPolishDate(selectedDate)}
                              </div>

                              {loadingSlots ? (
                                <div className="py-3 text-center text-xs text-[#8d747e]">
                                  Ładuję godziny...
                                </div>
                              ) : slots.length === 0 ? (
                                <div className="py-3 text-center text-xs text-[#8d747e]">
                                  Brak innych wolnych godzin w tym dniu. Wybierz inny dzień.
                                </div>
                              ) : (
                                <div className="grid grid-cols-3 gap-2">
                                  {slots.map((slot) => {
                                    const active = selectedSlot?.start_min === slot.start_min;
                                    return (
                                      <button
                                        key={slot.start_min}
                                        type="button"
                                        onClick={() => setSelectedSlot(slot)}
                                        className={`py-2 px-2 rounded-xl text-xs font-bold border transition ${
                                          active
                                            ? 'bg-[#c94f7c] text-white border-[#c94f7c]'
                                            : 'bg-white text-[#2b1f24] border-[#ecd5dd] hover:border-[#c94f7c]'
                                        }`}
                                      >
                                        {slot.label}
                                      </button>
                                    );
                                  })}
                                </div>
                              )}
                            </div>
                          )}

                          <button
                            type="button"
                            disabled={!selectedDate || !selectedSlot || rescheduling}
                            onClick={handleReschedule}
                            className="w-full py-2.5 rounded-xl bg-[#c94f7c] text-white text-sm font-bold disabled:opacity-40"
                          >
                            {rescheduling
                              ? 'Zapisuję nowy termin...'
                              : selectedDate && selectedSlot
                                ? `Potwierdź: ${selectedSlot.label} (${selectedDate})`
                                : 'Wybierz dzień i godzinę'}
                          </button>
                        </div>
                      )}
                    </>
                  ) : null}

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
                        onClick={() => {
                          setConfirmStep(true);
                          setRescheduleOpen(false);
                        }}
                        className="w-full py-2.5 px-4 rounded-xl border border-rose-200 text-rose-700 font-semibold text-sm hover:bg-rose-50"
                      >
                        Odwołaj wizytę
                      </button>
                    )
                  ) : (
                    <p className="text-xs text-[#8d747e] text-center">
                      Zmiana lub odwołanie online jest możliwe najpóźniej {booking.cancel_limit_hours}h
                      przed wizytą. Jeśli musisz przełożyć termin, napisz proszę bezpośrednio na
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
