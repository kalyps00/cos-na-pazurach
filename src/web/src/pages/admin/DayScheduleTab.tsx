import { useEffect, useMemo, useState } from 'react';
import {
  Ban,
  CalendarOff,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Coffee,
  Copy,
  Edit3,
  MessageCircle,
  MessageSquare,
  Phone,
  Plus,
  RotateCcw,
  StickyNote,
  Trash2,
  UserX,
  X,
  ZoomIn,
} from 'lucide-react';
import type {
  AddonItem,
  AddonSnapshot,
  AppointmentRow,
  ClientRow,
  ServiceItem,
} from '../../../../shared/types';
import { parseInspoImages } from '../../../../shared/inspo';
import { adminApi, ApiError, type AdminDayResponse } from '../../lib/api';
import {
  addDays,
  formatDayShortLabel,
  formatDuration,
  formatMinutes,
  formatPolishDate,
} from '../../lib/format';
import {
  buildReminderMessage,
  buildSmsHref,
} from '../../lib/reminders';

function parseAddons(json: string): AddonSnapshot[] {
  try {
    const parsed = JSON.parse(json);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function buildTimeOptions(start = 420, end = 1320, step = 15): Array<{ min: number; label: string }> {
  const opts: Array<{ min: number; label: string }> = [];
  for (let m = start; m <= end; m += step) {
    opts.push({ min: m, label: formatMinutes(m) });
  }
  return opts;
}

const TIME_OPTIONS = buildTimeOptions(420, 1320, 15);

type MessagePresetKey = 'reminder' | 'confirm' | 'reschedule_ask';

const MESSAGE_PRESETS: Array<{ key: MessagePresetKey; label: string; template?: string }> = [
  { key: 'reminder', label: 'Przypomnienie' },
  {
    key: 'confirm',
    label: 'Potwierdzenie',
    template:
      'Hej {imie}! Potwierdzam Twoją wizytę w Coś na pazurach: {data} o godz. {godzina} ({usluga}). W razie zmiany planów daj proszę znać minimum 24h wcześniej. Do zobaczenia! 💅',
  },
  {
    key: 'reschedule_ask',
    label: 'Pytanie o potwierdzenie',
    template:
      'Hej {imie}! Przypominam o naszej wizycie {data} o godz. {godzina} ({usluga}) — daj proszę znać krótkim "ok", czy wszystko aktualne 💅',
  },
];

export function DayScheduleTab({
  initialDate,
}: {
  initialDate?: string;
}) {
  const [date, setDate] = useState(initialDate || '');
  const [data, setData] = useState<AdminDayResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Katalog i klientki (do modala dodawania wizyty)
  const [services, setServices] = useState<ServiceItem[]>([]);
  const [addons, setAddons] = useState<AddonItem[]>([]);
  const [clients, setClients] = useState<ClientRow[]>([]);

  // Modale
  const [showAddModal, setShowAddModal] = useState(false);
  const [prefillStartMin, setPrefillStartMin] = useState<number>(540);
  const [showBlockModal, setShowBlockModal] = useState(false);
  const [blockStartMin, setBlockStartMin] = useState(780);
  const [blockEndMin, setBlockEndMin] = useState(810);
  const [blockReason, setBlockReason] = useState('Przerwa obiadowa');
  const [editingAppt, setEditingAppt] = useState<AppointmentRow | null>(null);
  const [openGeneratorId, setOpenGeneratorId] = useState<number | null>(null);
  const [generatorPreset, setGeneratorPreset] = useState<MessagePresetKey>('reminder');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  // Formularz ręcznej wizyty
  const [formServiceId, setFormServiceId] = useState<number | ''>('');
  const [formAddonIds, setFormAddonIds] = useState<number[]>([]);
  const [formStartMin, setFormStartMin] = useState(540);
  const [formDurationMin, setFormDurationMin] = useState(75);
  const [formPricePln, setFormPricePln] = useState(110);
  const [formClientName, setFormClientName] = useState('');
  const [formClientPhone, setFormClientPhone] = useState('');
  const [formClientEmail, setFormClientEmail] = useState('');
  const [formStylistNote, setFormStylistNote] = useState('');
  const [formForceOverlap, setFormForceOverlap] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  // Edycja wizyty
  const [editServiceName, setEditServiceName] = useState('');
  const [editDate, setEditDate] = useState('');
  const [editStartMin, setEditStartMin] = useState(540);
  const [editDurationMin, setEditDurationMin] = useState(75);
  const [editBufferMin, setEditBufferMin] = useState(15);
  const [editPricePln, setEditPricePln] = useState(110);
  const [editClientNote, setEditClientNote] = useState('');
  const [editStylistNote, setEditStylistNote] = useState('');
  const [editStatus, setEditStatus] = useState<'confirmed' | 'completed' | 'cancelled' | 'no_show'>('confirmed');
  const [inspoLightbox, setInspoLightbox] = useState<{ url: string; title: string } | null>(null);

  const loadDay = async (targetDate?: string) => {
    setLoading(true);
    setError(null);
    try {
      const res = await adminApi.day(targetDate || undefined);
      setData(res);
      setDate(res.date);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Nie udało się pobrać terminarza.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadDay(date || undefined);
  }, [date]);

  useEffect(() => {
    Promise.all([adminApi.catalog(), adminApi.clients()])
      .then(([cat, cl]) => {
        setServices(cat.services);
        setAddons(cat.addons);
        setClients(cl.clients);
      })
      .catch(() => {});
  }, []);

  // Chronologiczna lista zdarzeń dnia (wizyty, przerwy oraz wolne okienka między nimi!)
  const timelineItems = useMemo(() => {
    if (!data) return [];
    type Item =
      | { kind: 'appointment'; sortMin: number; appt: AppointmentRow }
      | { kind: 'block'; sortMin: number; block: AdminDayResponse['blocks'][number] }
      | { kind: 'free_gap'; sortMin: number; startMin: number; endMin: number };

    const activeItems: Array<{ start: number; end: number; item: Item }> = [];
    for (const appt of data.appointments) {
      if (appt.status === 'cancelled') continue;
      activeItems.push({
        start: appt.start_min,
        end: appt.end_min + appt.buffer_min,
        item: { kind: 'appointment', sortMin: appt.start_min, appt },
      });
    }
    for (const block of data.blocks) {
      activeItems.push({
        start: block.start_min,
        end: block.end_min,
        item: { kind: 'block', sortMin: block.start_min, block },
      });
    }
    activeItems.sort((a, b) => a.start - b.start);

    const merged: Item[] = [];
    let cursor = data.window.isWorking ? data.window.startMin : 540;

    for (const entry of activeItems) {
      if (data.window.isWorking && entry.start - cursor >= 30) {
        merged.push({
          kind: 'free_gap',
          sortMin: cursor,
          startMin: cursor,
          endMin: entry.start,
        });
      }
      merged.push(entry.item);
      cursor = Math.max(cursor, entry.end);
    }

    if (data.window.isWorking && data.window.endMin - cursor >= 30) {
      merged.push({
        kind: 'free_gap',
        sortMin: cursor,
        startMin: cursor,
        endMin: data.window.endMin,
      });
    }

    return merged;
  }, [data]);

  const cancelledAppts = useMemo(
    () => (data ? data.appointments.filter((a) => a.status === 'cancelled') : []),
    [data],
  );

  const openAddModal = (startMin?: number) => {
    const firstSvc = services.find((s) => s.active === 1) ?? services[0];
    setFormServiceId(firstSvc ? firstSvc.id : '');
    setFormAddonIds([]);
    setFormDurationMin(firstSvc ? firstSvc.duration_min : 75);
    setFormPricePln(firstSvc ? firstSvc.price_pln : 110);
    setFormStartMin(startMin ?? prefillStartMin);
    setFormClientName('');
    setFormClientPhone('');
    setFormClientEmail('');
    setFormStylistNote('');
    setFormForceOverlap(false);
    setFormError(null);
    setShowAddModal(true);
  };

  const recalcManualService = (svcId: number | '', addonIds: number[]) => {
    const svc = services.find((s) => s.id === svcId);
    const selAddons = addons.filter((a) => addonIds.includes(a.id));
    if (svc) {
      setFormDurationMin(
        svc.duration_min + selAddons.reduce((acc, a) => acc + a.duration_min, 0),
      );
      setFormPricePln(svc.price_pln + selAddons.reduce((acc, a) => acc + a.price_pln, 0));
    }
  };

  const handleSaveManualAppt = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!data) return;
    setSaving(true);
    setFormError(null);
    try {
      await adminApi.createAppointment({
        service_id: formServiceId === '' ? null : Number(formServiceId),
        addon_ids: formAddonIds,
        date: data.date,
        start_min: formStartMin,
        duration_min: formDurationMin,
        price_pln: formPricePln,
        client_name: formClientName,
        client_phone: formClientPhone,
        client_email: formClientEmail,
        stylist_note: formStylistNote,
        force_overlap: formForceOverlap,
      });
      setShowAddModal(false);
      await loadDay(data.date);
      adminApi.clients().then((r) => setClients(r.clients)).catch(() => {});
    } catch (err) {
      if (err instanceof ApiError) {
        setFormError(err.message);
      } else {
        setFormError('Nie udało się dodać wizyty.');
      }
    } finally {
      setSaving(false);
    }
  };

  const handleCreateBlock = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!data) return;
    setSaving(true);
    try {
      await adminApi.createBlock({
        date: data.date,
        start_min: blockStartMin,
        end_min: blockEndMin,
        reason: blockReason || 'Przerwa',
      });
      setShowBlockModal(false);
      await loadDay(data.date);
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Błąd podczas zapisu przerwy');
    } finally {
      setSaving(false);
    }
  };

  const handleStatusChange = async (
    id: number,
    status: 'confirmed' | 'completed' | 'cancelled' | 'no_show',
  ) => {
    await adminApi.updateAppointment(id, { status });
    await loadDay(date);
  };

  const handleReminderClick = (appt: AppointmentRow) => {
    // Oznacz w tle, że wysłano przypomnienie ręczne
    adminApi
      .updateAppointment(appt.id, { mark_manual_reminder_sent: true })
      .then(() => loadDay(date))
      .catch(() => {});
  };

  const copyToClipboard = async (text: string, key: string, markAppt?: AppointmentRow) => {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
    }
    setCopiedKey(key);
    setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 2200);
    if (markAppt) {
      handleReminderClick(markAppt);
    }
  };

  const openEditModal = (appt: AppointmentRow) => {
    setEditingAppt(appt);
    setEditServiceName(appt.service_name_snapshot);
    setEditDate(appt.date);
    setEditStartMin(appt.start_min);
    setEditDurationMin(appt.total_duration_min);
    setEditBufferMin(appt.buffer_min);
    setEditPricePln(appt.total_price_pln);
    setEditClientNote(appt.client_note || '');
    setEditStylistNote(appt.stylist_note || '');
    setEditStatus(appt.status);
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingAppt) return;
    setSaving(true);
    try {
      await adminApi.updateAppointment(editingAppt.id, {
        service_name_snapshot: editServiceName.trim() || editingAppt.service_name_snapshot,
        date: editDate,
        start_min: editStartMin,
        total_duration_min: editDurationMin,
        buffer_min: editBufferMin,
        total_price_pln: editPricePln,
        status: editStatus,
        client_note: editClientNote,
        stylist_note: editStylistNote,
      });
      setEditingAppt(null);
      await loadDay(date);
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Błąd zapisu zmian');
    } finally {
      setSaving(false);
    }
  };

  const handleToggleDayOff = async () => {
    if (!data) return;
    if (data.override && data.override.is_working === 0) {
      await adminApi.deleteOverride(data.date);
    } else {
      await adminApi.upsertOverride({
        date: data.date,
        is_working: false,
        start_min: null,
        end_min: null,
        note: 'Dzień wolny',
      });
    }
    await loadDay(data.date);
  };

  const matchingClients = useMemo(() => {
    const q = formClientName.trim().toLowerCase();
    if (q.length < 2) return [];
    return clients
      .filter(
        (c) => c.name.toLowerCase().includes(q) || c.phone.includes(q),
      )
      .slice(0, 4);
  }, [clients, formClientName]);

  return (
    <div className="space-y-4">
      {/* Pasek nawigacji tygodnia */}
      <div className="bg-white rounded-2xl border border-[#f0dde3] p-3 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => data && setDate(addDays(data.date, -7))}
            className="p-2 rounded-xl hover:bg-[#fdf2f5] text-[#5c434d]"
            aria-label="Poprzedni tydzień"
          >
            <ChevronLeft className="w-5 h-5" />
          </button>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => data && setDate(data.today)}
              className="px-3 py-1.5 rounded-lg bg-[#fdf0f4] text-[#b33c69] text-xs font-bold"
            >
              Dziś
            </button>
            <button
              type="button"
              onClick={() => data && setDate(addDays(data.today, 1))}
              className="px-3 py-1.5 rounded-lg bg-[#f7f2f4] text-[#5c434d] text-xs font-semibold"
            >
              Jutro
            </button>
          </div>

          <button
            type="button"
            onClick={() => data && setDate(addDays(data.date, 7))}
            className="p-2 rounded-xl hover:bg-[#fdf2f5] text-[#5c434d]"
            aria-label="Następny tydzień"
          >
            <ChevronRight className="w-5 h-5" />
          </button>
        </div>

        {data && (
          <div className="grid grid-cols-7 gap-1">
            {data.week_days.map((wd) => {
              const { dow, day } = formatDayShortLabel(wd.date);
              const selected = wd.date === data.date;
              const isToday = wd.date === data.today;
              return (
                <button
                  key={wd.date}
                  type="button"
                  onClick={() => setDate(wd.date)}
                  className={`py-2 rounded-xl flex flex-col items-center transition relative ${
                    selected
                      ? 'bg-[#c94f7c] text-white shadow-xs'
                      : wd.is_working
                        ? 'bg-[#fdf7f9] text-[#2b1f24] hover:bg-[#f9e5ec]'
                        : 'bg-slate-50 text-slate-400'
                  }`}
                >
                  <span className="text-[10px] font-semibold uppercase opacity-80">{dow}</span>
                  <span className="text-sm font-bold leading-tight mt-0.5">{day}</span>
                  <span
                    className={`mt-1 text-[10px] font-bold px-1.5 rounded-full ${
                      wd.count > 0
                        ? selected
                          ? 'bg-white/25 text-white'
                          : 'bg-[#c94f7c]/15 text-[#b33c69]'
                        : 'opacity-0'
                    }`}
                  >
                    {wd.count}
                  </span>
                  {isToday && !selected && (
                    <span className="absolute top-1 right-1 w-1.5 h-1.5 rounded-full bg-[#c94f7c]" />
                  )}
                </button>
              );
            })}
          </div>
        )}
      </div>

      {loading && !data && (
        <div className="text-center py-10 text-sm text-[#8d747e]">Ładuję terminarz dnia...</div>
      )}

      {error && (
        <div className="bg-red-50 border border-red-200 text-red-800 rounded-xl p-3.5 text-sm">
          {error}
        </div>
      )}

      {data && (
        <>
          {/* Podsumowanie dnia + akcje */}
          <div className="bg-white rounded-2xl border border-[#f0dde3] p-4 space-y-3">
            <div className="flex items-start justify-between gap-2">
              <div>
                <h2 className="text-base font-bold text-[#2b1f24] capitalize">
                  {formatPolishDate(data.date)}
                </h2>
                <p className="text-xs text-[#7a626b] mt-0.5">
                  {data.window.isWorking
                    ? `Godziny pracy: ${formatMinutes(data.window.startMin)} – ${formatMinutes(
                        data.window.endMin,
                      )}`
                    : `Dzień wolny${data.window.note ? ` (${data.window.note})` : ''}`}
                </p>
              </div>
              <button
                type="button"
                onClick={handleToggleDayOff}
                className="text-xs font-semibold px-2.5 py-1.5 rounded-lg border border-[#ebd6de] text-[#6d505b] hover:bg-[#fdf2f5] inline-flex items-center gap-1"
              >
                <CalendarOff className="w-3.5 h-3.5" />
                {data.override && data.override.is_working === 0 ? 'Przywróć dzień' : 'Dzień wolny'}
              </button>
            </div>

            <div className="grid grid-cols-3 gap-2">
              <div className="bg-[#fdf7f9] rounded-xl p-2.5 text-center">
                <div className="text-lg font-bold text-[#b33c69]">{data.stats.active_count}</div>
                <div className="text-[11px] text-[#7a626b]">Wizyt</div>
              </div>
              <div className="bg-[#fdf7f9] rounded-xl p-2.5 text-center">
                <div className="text-lg font-bold text-[#2b1f24]">
                  {formatDuration(data.stats.total_minutes)}
                </div>
                <div className="text-[11px] text-[#7a626b]">Czas pracy</div>
              </div>
              <div className="bg-[#fdf7f9] rounded-xl p-2.5 text-center">
                <div className="text-lg font-bold text-emerald-700">
                  {data.stats.total_revenue_pln} zł
                </div>
                <div className="text-[11px] text-[#7a626b]">Szac. utarg</div>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => openAddModal(data.window.startMin)}
                className="py-2.5 px-3 rounded-xl bg-[#c94f7c] text-white text-xs font-bold flex items-center justify-center gap-1.5 hover:bg-[#b53e6a]"
              >
                <Plus className="w-4 h-4" />
                Wpisz wizytę
              </button>
              <button
                type="button"
                onClick={() => {
                  setBlockStartMin(780);
                  setBlockEndMin(810);
                  setBlockReason('Przerwa obiadowa');
                  setShowBlockModal(true);
                }}
                className="py-2.5 px-3 rounded-xl bg-[#fdf0f4] text-[#9b2f58] text-xs font-bold flex items-center justify-center gap-1.5 hover:bg-[#f9e1e9]"
              >
                <Coffee className="w-4 h-4" />
                Zablokuj przerwę
              </button>
            </div>
          </div>

          {/* Oś czasu dnia */}
          <div className="space-y-2.5">
            {timelineItems.length === 0 && (
              <div className="bg-white rounded-2xl border border-[#f0dde3] p-6 text-center text-sm text-[#8d747e]">
                Brak zaplanowanych wizyt na ten dzień.
              </div>
            )}

            {timelineItems.map((entry, idx) => {
              if (entry.kind === 'free_gap') {
                const gapMin = entry.endMin - entry.startMin;
                return (
                  <div
                    key={`gap-${idx}`}
                    className="rounded-xl border border-dashed border-[#e2cbd3] bg-white/60 px-3.5 py-2.5 flex items-center justify-between gap-2"
                  >
                    <div className="text-xs text-[#8d747e]">
                      <span className="font-semibold text-[#5c434d]">
                        {formatMinutes(entry.startMin)} – {formatMinutes(entry.endMin)}
                      </span>{' '}
                      · Wolne okienko ({formatDuration(gapMin)})
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => openAddModal(entry.startMin)}
                        className="text-[11px] font-bold text-[#c94f7c] bg-[#fdf0f4] px-2.5 py-1 rounded-lg"
                      >
                        + Wizyta
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setBlockStartMin(entry.startMin);
                          setBlockEndMin(Math.min(entry.endMin, entry.startMin + 30));
                          setBlockReason('Przerwa');
                          setShowBlockModal(true);
                        }}
                        className="text-[11px] font-semibold text-[#7a626b] bg-slate-100 px-2 py-1 rounded-lg"
                      >
                        + Przerwa
                      </button>
                    </div>
                  </div>
                );
              }

              if (entry.kind === 'block') {
                const b = entry.block;
                return (
                  <div
                    key={`block-${b.id}`}
                    className="rounded-2xl bg-slate-100 border border-slate-200 px-4 py-3 flex items-center justify-between gap-3"
                  >
                    <div className="flex items-center gap-2.5">
                      <Coffee className="w-4 h-4 text-slate-500 shrink-0" />
                      <div>
                        <div className="text-xs font-bold text-slate-700">
                          {formatMinutes(b.start_min)} – {formatMinutes(b.end_min)} · {b.reason}
                        </div>
                        <div className="text-[11px] text-slate-500">
                          Zablokowany czas ({formatDuration(b.end_min - b.start_min)})
                        </div>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={async () => {
                        await adminApi.deleteBlock(b.id);
                        await loadDay(date);
                      }}
                      className="p-1.5 rounded-lg text-slate-500 hover:text-rose-600 hover:bg-white"
                      aria-label="Usuń przerwę"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                );
              }

              const a = entry.appt;
              const apptAddons = parseAddons(a.addons_json);
              const reminderMsg = buildReminderMessage(data.sms_template, {
                clientName: a.client_name || 'Klientka',
                date: a.date,
                startMin: a.start_min,
                serviceName: a.service_name_snapshot,
              });

              const borderColor =
                a.status === 'completed'
                  ? 'border-l-emerald-500'
                  : a.status === 'no_show'
                    ? 'border-l-amber-500'
                    : 'border-l-[#c94f7c]';

              return (
                <div
                  key={`appt-${a.id}`}
                  className={`bg-white rounded-2xl border border-[#f0dde3] border-l-4 ${borderColor} p-4 space-y-3 shadow-2xs`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-sm font-extrabold text-[#b33c69]">
                          {formatMinutes(a.start_min)} – {formatMinutes(a.end_min)}
                        </span>
                        <span className="text-xs text-[#8d747e]">
                          ({formatDuration(a.total_duration_min)}
                          {a.buffer_min > 0 ? ` + ${a.buffer_min}m sprząt.` : ''})
                        </span>
                        {a.status === 'completed' && (
                          <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700">
                            Wykonana
                          </span>
                        )}
                        {a.status === 'no_show' && (
                          <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-50 text-amber-800">
                            Nie przyszła
                          </span>
                        )}
                      </div>
                      <div className="text-base font-bold text-[#2b1f24] mt-1">
                        {a.client_name}
                        {(a.client_no_show_count ?? 0) > 0 && (
                          <span className="ml-2 text-[10px] font-bold px-1.5 py-0.5 rounded bg-amber-100 text-amber-800">
                            No-show: {a.client_no_show_count}
                          </span>
                        )}
                      </div>
                      <div className="text-sm text-[#5c434d]">{a.service_name_snapshot}</div>
                      {apptAddons.length > 0 && (
                        <div className="text-xs text-[#8d747e] mt-0.5">
                          + {apptAddons.map((x) => x.name).join(', ')}
                        </div>
                      )}
                    </div>
                    <div className="text-right shrink-0">
                      <div className="font-bold text-[#2b1f24]">{a.total_price_pln} zł</div>
                      <div className="text-[10px] text-[#8d747e] mt-0.5">
                        {a.source === 'manual' ? 'Wpis ręczny' : 'Online'}
                      </div>
                    </div>
                  </div>

                  {/* Notatka klientki, inspo lub prywatna notatka o klientce */}
                  {(() => {
                    const inspoList = parseInspoImages(a.inspo_image_url);
                    if (!a.client_note && !a.stylist_note && !a.client_notes && inspoList.length === 0) {
                      return null;
                    }
                    return (
                    <div className="space-y-1.5 text-xs">
                      {inspoList.length > 0 && (
                        <div className="bg-[#fdf7f9] border border-[#f0d8e0] rounded-xl p-2.5 space-y-2">
                          <div className="font-bold text-[#9b2f58]">
                            Inspo od klientki ({inspoList.length})
                          </div>
                          <div className="flex flex-wrap gap-2">
                            {inspoList.map((imgUrl, idx) => (
                              <button
                                key={`card-inspo-${a.id}-${idx}`}
                                type="button"
                                onClick={() =>
                                  setInspoLightbox({
                                    url: imgUrl,
                                    title: `Inspo ${idx + 1}/${inspoList.length} — ${a.client_name || 'Klientka'} (${formatMinutes(a.start_min)})`,
                                  })
                                }
                                className="relative w-16 h-16 rounded-lg overflow-hidden border border-[#ebd6de] hover:border-[#c94f7c] transition"
                              >
                                <img
                                  src={imgUrl}
                                  alt={`Inspo ${idx + 1}`}
                                  className="w-full h-full object-cover"
                                />
                                <span className="absolute bottom-0.5 right-0.5 w-4 h-4 rounded-full bg-black/60 text-white flex items-center justify-center">
                                  <ZoomIn className="w-2.5 h-2.5" />
                                </span>
                              </button>
                            ))}
                          </div>
                        </div>
                      )}
                      {a.client_notes && (
                        <div className="bg-amber-50 border border-amber-200/80 text-amber-900 rounded-xl px-3 py-2 flex items-start gap-1.5">
                          <StickyNote className="w-3.5 h-3.5 mt-0.5 shrink-0" />
                          <span>
                            <strong>Karta klientki:</strong> {a.client_notes}
                          </span>
                        </div>
                      )}
                      {a.client_note && (
                        <div className="bg-[#fdf7f9] text-[#5c434d] rounded-xl px-3 py-2">
                          <strong>Uwaga od klientki:</strong> {a.client_note}
                        </div>
                      )}
                      {a.stylist_note && (
                        <div className="bg-slate-50 text-slate-700 rounded-xl px-3 py-2">
                          <strong>Notatka do wizyty:</strong> {a.stylist_note}
                        </div>
                      )}
                    </div>
                    );
                  })()}

                  {/* Szybki kontakt i generator wiadomości do skopiowania (0 zł) */}
                  <div className="space-y-2 pt-1 border-t border-[#f6eaee]">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => copyToClipboard(reminderMsg, `msg-${a.id}`, a)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#fdf0f4] text-[#9b2f58] text-xs font-semibold hover:bg-[#f9e1ea]"
                      >
                        {copiedKey === `msg-${a.id}` ? (
                          <>
                            <Check className="w-3.5 h-3.5" />
                            Skopiowano!
                          </>
                        ) : (
                          <>
                            <Copy className="w-3.5 h-3.5" />
                            Kopiuj wiadomość
                          </>
                        )}
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setOpenGeneratorId((prev) => (prev === a.id ? null : a.id));
                          setGeneratorPreset('reminder');
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-100 text-slate-700 text-xs font-semibold hover:bg-slate-200"
                      >
                        <MessageSquare className="w-3.5 h-3.5" />
                        {openGeneratorId === a.id ? 'Ukryj generator' : 'Generator'}
                      </button>

                      {a.client_phone && (
                        <>
                          <a
                            href={buildSmsHref(a.client_phone, reminderMsg)}
                            onClick={() => handleReminderClick(a)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-sky-50 text-sky-800 text-xs font-semibold hover:bg-sky-100"
                          >
                            <MessageCircle className="w-3.5 h-3.5" />
                            Wyślij SMS
                          </a>
                          <a
                            href={`tel:${a.client_phone}`}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-100 text-slate-700 text-xs font-semibold hover:bg-slate-200"
                          >
                            <Phone className="w-3.5 h-3.5" />
                            {a.client_phone}
                          </a>
                        </>
                      )}

                      {a.manual_reminder_sent_at && (
                        <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700 ml-1">
                          <Check className="w-3.5 h-3.5" />
                          Przypomniano
                        </span>
                      )}
                    </div>

                    {a.client_phone && (
                      <div className="flex items-center justify-between gap-2 text-[11px] text-[#7a626b] bg-[#fdf7f9] border border-[#f3dce3] rounded-xl px-3 py-1.5">
                        <span>
                          Wyślij na numer:{' '}
                          <strong className="text-[#2b1f24] select-all">{a.client_phone}</strong>
                        </span>
                        <button
                          type="button"
                          onClick={() => copyToClipboard(a.client_phone || '', `phone-${a.id}`)}
                          className="inline-flex items-center gap-1 text-[#9b2f58] font-semibold hover:underline shrink-0"
                        >
                          {copiedKey === `phone-${a.id}` ? (
                            <>
                              <Check className="w-3 h-3" />
                              Skopiowano
                            </>
                          ) : (
                            <>
                              <Copy className="w-3 h-3" />
                              Kopiuj nr
                            </>
                          )}
                        </button>
                      </div>
                    )}

                    {openGeneratorId === a.id && (() => {
                      const activePreset =
                        MESSAGE_PRESETS.find((p) => p.key === generatorPreset) ??
                        MESSAGE_PRESETS[0];
                      const activeTemplate = activePreset.template ?? data.sms_template;
                      const generatedText = buildReminderMessage(activeTemplate, {
                        clientName: a.client_name || 'Klientka',
                        date: a.date,
                        startMin: a.start_min,
                        serviceName: a.service_name_snapshot,
                      });
                      return (
                        <div className="bg-[#fdf7f9] border border-[#edd4dd] rounded-xl p-3 space-y-2.5">
                          <div className="flex flex-wrap gap-1.5">
                            {MESSAGE_PRESETS.map((preset) => (
                              <button
                                key={preset.key}
                                type="button"
                                onClick={() => setGeneratorPreset(preset.key)}
                                className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold transition ${
                                  generatorPreset === preset.key
                                    ? 'bg-[#c94f7c] text-white'
                                    : 'bg-white border border-[#e6d0d8] text-[#5c434d]'
                                }`}
                              >
                                {preset.label}
                              </button>
                            ))}
                          </div>
                          <textarea
                            readOnly
                            rows={3}
                            value={generatedText}
                            onFocus={(e) => e.currentTarget.select()}
                            className="w-full rounded-lg border border-[#e6d0d8] bg-white p-2 text-xs text-[#2b1f24] leading-relaxed"
                          />
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="text-[11px] text-[#7a626b]">
                              Odbiorca: <strong className="text-[#2b1f24]">{a.client_phone || 'brak numeru'}</strong>
                            </span>
                            <div className="flex items-center gap-1.5">
                              {a.client_phone && (
                                <a
                                  href={buildSmsHref(a.client_phone, generatedText)}
                                  onClick={() => handleReminderClick(a)}
                                  className="px-2.5 py-1.5 rounded-lg bg-sky-600 text-white text-xs font-bold inline-flex items-center gap-1"
                                >
                                  <MessageCircle className="w-3.5 h-3.5" />
                                  Otwórz SMS
                                </a>
                              )}
                              <button
                                type="button"
                                onClick={() =>
                                  copyToClipboard(generatedText, `gen-${a.id}-${generatorPreset}`, a)
                                }
                                className="px-3 py-1.5 rounded-lg bg-[#c94f7c] text-white text-xs font-bold inline-flex items-center gap-1"
                              >
                                {copiedKey === `gen-${a.id}-${generatorPreset}` ? (
                                  <>
                                    <Check className="w-3.5 h-3.5" />
                                    Skopiowano!
                                  </>
                                ) : (
                                  <>
                                    <Copy className="w-3.5 h-3.5" />
                                    Kopiuj treść
                                  </>
                                )}
                              </button>
                            </div>
                          </div>
                        </div>
                      );
                    })()}
                  </div>

                  {/* Akcje statusu */}
                  <div className="flex flex-wrap items-center gap-1.5">
                    {a.status !== 'confirmed' && (
                      <button
                        type="button"
                        onClick={() => handleStatusChange(a.id, 'confirmed')}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-sky-200 text-sky-700 text-xs font-semibold hover:bg-sky-50"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        Cofnij do potwierdzonej
                      </button>
                    )}
                    {a.status !== 'completed' && (
                      <button
                        type="button"
                        onClick={() => handleStatusChange(a.id, 'completed')}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-emerald-200 text-emerald-700 text-xs font-semibold hover:bg-emerald-50"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        Wykonana
                      </button>
                    )}
                    {a.status !== 'no_show' && (
                      <button
                        type="button"
                        onClick={() => handleStatusChange(a.id, 'no_show')}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-amber-200 text-amber-800 text-xs font-semibold hover:bg-amber-50"
                      >
                        <UserX className="w-3.5 h-3.5" />
                        Nie przyszła
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => openEditModal(a)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#ebd6de] text-[#5c434d] text-xs font-semibold hover:bg-[#fdf2f5]"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                      Przełóż / Edytuj
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        if (window.confirm(`Odwołać wizytę klientki ${a.client_name}?`)) {
                          handleStatusChange(a.id, 'cancelled');
                        }
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-rose-200 text-rose-700 text-xs font-semibold hover:bg-rose-50"
                    >
                      <Ban className="w-3.5 h-3.5" />
                      Odwołaj
                    </button>
                  </div>
                </div>
              );
            })}

            {cancelledAppts.length > 0 && (
              <details className="bg-white/70 rounded-2xl border border-[#f0dde3] p-3.5">
                <summary className="text-xs font-semibold text-[#8d747e] cursor-pointer">
                  Odwołane wizyty tego dnia ({cancelledAppts.length})
                </summary>
                <div className="mt-2.5 space-y-2">
                  {cancelledAppts.map((a) => (
                    <div
                      key={a.id}
                      className="text-xs text-[#8d747e] flex items-center justify-between border-t border-[#f5e7ec] pt-2"
                    >
                      <span>
                        {formatMinutes(a.start_min)} · {a.client_name} ({a.service_name_snapshot})
                      </span>
                      <button
                        type="button"
                        onClick={() => handleStatusChange(a.id, 'confirmed')}
                        className="text-[#c94f7c] font-semibold"
                      >
                        Przywróć
                      </button>
                    </div>
                  ))}
                </div>
              </details>
            )}
          </div>
        </>
      )}

      {/* === MODAL: RĘCZNE DODANIE WIZYTY === */}
      {showAddModal && data && (
        <div className="fixed inset-0 z-50 bg-black/40 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4">
          <form
            onSubmit={handleSaveManualAppt}
            className="bg-white w-full sm:max-w-md max-h-[90vh] overflow-y-auto rounded-t-3xl sm:rounded-3xl p-5 space-y-3.5"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-[#2b1f24]">
                Wpisz wizytę — {formatPolishDate(data.date)}
              </h3>
              <button
                type="button"
                onClick={() => setShowAddModal(false)}
                className="p-1.5 rounded-lg hover:bg-slate-100"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {formError && (
              <div className="bg-rose-50 border border-rose-200 text-rose-800 rounded-xl p-3 text-xs">
                {formError}
              </div>
            )}

            <div className="relative">
              <label className="block text-xs font-semibold text-[#5c434d] mb-1">
                Klientka (zacznij pisać, aby wybrać z bazy) *
              </label>
              <input
                type="text"
                required
                value={formClientName}
                onChange={(e) => setFormClientName(e.target.value)}
                placeholder="np. Kasia Nowak"
                className="w-full px-3 py-2 rounded-xl border border-[#e6d0d8] text-sm"
              />
              {matchingClients.length > 0 && (
                <div className="mt-1 bg-white border border-[#ebd6de] rounded-xl shadow-md divide-y divide-[#f5e7ec]">
                  {matchingClients.map((cl) => (
                    <button
                      key={cl.id}
                      type="button"
                      onClick={() => {
                        setFormClientName(cl.name);
                        setFormClientPhone(cl.phone);
                        setFormClientEmail(cl.email || '');
                      }}
                      className="w-full text-left px-3 py-2 text-xs hover:bg-[#fdf2f5] flex justify-between"
                    >
                      <span className="font-semibold">{cl.name}</span>
                      <span className="text-[#8d747e]">{cl.phone}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="block text-xs font-semibold text-[#5c434d] mb-1">Telefon *</label>
                <input
                  type="tel"
                  required
                  value={formClientPhone}
                  onChange={(e) => setFormClientPhone(e.target.value)}
                  placeholder="600 123 456"
                  className="w-full px-3 py-2 rounded-xl border border-[#e6d0d8] text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#5c434d] mb-1">Godzina *</label>
                <select
                  value={formStartMin}
                  onChange={(e) => setFormStartMin(Number(e.target.value))}
                  className="w-full px-3 py-2 rounded-xl border border-[#e6d0d8] text-sm bg-white"
                >
                  {TIME_OPTIONS.map((t) => (
                    <option key={t.min} value={t.min}>
                      {t.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#5c434d] mb-1">Usługa</label>
              <select
                value={formServiceId}
                onChange={(e) => {
                  const val = e.target.value ? Number(e.target.value) : '';
                  setFormServiceId(val);
                  recalcManualService(val, formAddonIds);
                }}
                className="w-full px-3 py-2 rounded-xl border border-[#e6d0d8] text-sm bg-white"
              >
                <option value="">Wizyta indywidualna</option>
                {services.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name} ({s.duration_min} min · {s.price_pln} zł)
                  </option>
                ))}
              </select>
            </div>

            {addons.length > 0 && (
              <div>
                <label className="block text-xs font-semibold text-[#5c434d] mb-1">Dodatki</label>
                <div className="flex flex-wrap gap-1.5">
                  {addons.map((a) => {
                    const checked = formAddonIds.includes(a.id);
                    return (
                      <button
                        key={a.id}
                        type="button"
                        onClick={() => {
                          const next = checked
                            ? formAddonIds.filter((x) => x !== a.id)
                            : [...formAddonIds, a.id];
                          setFormAddonIds(next);
                          recalcManualService(formServiceId, next);
                        }}
                        className={`px-2.5 py-1 rounded-lg text-xs font-medium border ${
                          checked
                            ? 'bg-[#c94f7c] text-white border-[#c94f7c]'
                            : 'bg-white text-[#5c434d] border-[#ebd6de]'
                        }`}
                      >
                        {a.name} (+{a.duration_min}m)
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="block text-xs font-semibold text-[#5c434d] mb-1">Czas (min)</label>
                <input
                  type="number"
                  min={15}
                  max={480}
                  step={5}
                  value={formDurationMin}
                  onChange={(e) => setFormDurationMin(Number(e.target.value))}
                  className="w-full px-3 py-2 rounded-xl border border-[#e6d0d8] text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#5c434d] mb-1">Cena (zł)</label>
                <input
                  type="number"
                  min={0}
                  max={5000}
                  value={formPricePln}
                  onChange={(e) => setFormPricePln(Number(e.target.value))}
                  className="w-full px-3 py-2 rounded-xl border border-[#e6d0d8] text-sm"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#5c434d] mb-1">
                Notatka do wizyty (opcjonalnie)
              </label>
              <input
                type="text"
                value={formStylistNote}
                onChange={(e) => setFormStylistNote(e.target.value)}
                placeholder="np. z Instagrama, chciała ciemne bordo"
                className="w-full px-3 py-2 rounded-xl border border-[#e6d0d8] text-sm"
              />
            </div>

            <label className="flex items-center gap-2 text-xs text-[#5c434d]">
              <input
                type="checkbox"
                checked={formForceOverlap}
                onChange={(e) => setFormForceOverlap(e.target.checked)}
              />
              Zezwól na nałożenie się godzin (pomiń sprawdzanie kolizji)
            </label>

            <button
              type="submit"
              disabled={saving}
              className="w-full py-3 rounded-xl bg-[#c94f7c] text-white text-sm font-bold disabled:opacity-50"
            >
              {saving ? 'Zapisuję...' : 'Zapisz wizytę'}
            </button>
          </form>
        </div>
      )}

      {/* === MODAL: ZABLOKUJ PRZERWĘ === */}
      {showBlockModal && data && (
        <div className="fixed inset-0 z-50 bg-black/40 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4">
          <form
            onSubmit={handleCreateBlock}
            className="bg-white w-full sm:max-w-sm rounded-t-3xl sm:rounded-3xl p-5 space-y-3.5"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-[#2b1f24]">Zablokuj przerwę</h3>
              <button
                type="button"
                onClick={() => setShowBlockModal(false)}
                className="p-1.5 rounded-lg hover:bg-slate-100"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="block text-xs font-semibold text-[#5c434d] mb-1">Od</label>
                <select
                  value={blockStartMin}
                  onChange={(e) => {
                    const next = Number(e.target.value);
                    setBlockStartMin(next);
                    if (blockEndMin <= next) setBlockEndMin(next + 30);
                  }}
                  className="w-full px-3 py-2 rounded-xl border border-[#e6d0d8] text-sm bg-white"
                >
                  {TIME_OPTIONS.map((t) => (
                    <option key={t.min} value={t.min}>
                      {t.label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#5c434d] mb-1">Do</label>
                <select
                  value={blockEndMin}
                  onChange={(e) => setBlockEndMin(Number(e.target.value))}
                  className="w-full px-3 py-2 rounded-xl border border-[#e6d0d8] text-sm bg-white"
                >
                  {TIME_OPTIONS.filter((t) => t.min > blockStartMin).map((t) => (
                    <option key={t.min} value={t.min}>
                      {t.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#5c434d] mb-1">Powód</label>
              <input
                type="text"
                value={blockReason}
                onChange={(e) => setBlockReason(e.target.value)}
                placeholder="np. Przerwa obiadowa / zakupy"
                className="w-full px-3 py-2 rounded-xl border border-[#e6d0d8] text-sm"
              />
            </div>

            <button
              type="submit"
              disabled={saving}
              className="w-full py-3 rounded-xl bg-[#c94f7c] text-white text-sm font-bold disabled:opacity-50"
            >
              Zablokuj czas
            </button>
          </form>
        </div>
      )}

      {/* === MODAL: EDYCJA / PRZEŁOŻENIE WIZYTY === */}
      {editingAppt && (
        <div className="fixed inset-0 z-50 bg-black/40 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4">
          <form
            onSubmit={handleSaveEdit}
            className="bg-white w-full sm:max-w-md max-h-[90vh] overflow-y-auto rounded-t-3xl sm:rounded-3xl p-5 space-y-3.5"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-[#2b1f24]">
                Edytuj wizytę — {editingAppt.client_name}
              </h3>
              <button
                type="button"
                onClick={() => setEditingAppt(null)}
                className="p-1.5 rounded-lg hover:bg-slate-100"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {(() => {
              const editInspoList = parseInspoImages(editingAppt.inspo_image_url);
              if (editInspoList.length === 0) return null;
              return (
                <div className="bg-[#fdf7f9] border border-[#f0d8e0] rounded-xl p-2.5 space-y-2">
                  <div className="text-xs font-bold text-[#9b2f58]">
                    Zdjęcia inspo od klientki ({editInspoList.length})
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {editInspoList.map((imgUrl, idx) => (
                      <button
                        key={`edit-inspo-${idx}`}
                        type="button"
                        onClick={() =>
                          setInspoLightbox({
                            url: imgUrl,
                            title: `Inspo ${idx + 1}/${editInspoList.length} — ${editingAppt.client_name || 'Klientka'}`,
                          })
                        }
                        className="w-14 h-14 rounded-lg overflow-hidden border border-[#ebd6de]"
                      >
                        <img
                          src={imgUrl}
                          alt={`Inspo ${idx + 1}`}
                          className="w-full h-full object-cover"
                        />
                      </button>
                    ))}
                  </div>
                </div>
              );
            })()}

            <div>
              <label className="block text-xs font-semibold text-[#5c434d] mb-1">
                Usługa / opis zabiegu
              </label>
              <input
                type="text"
                required
                value={editServiceName}
                onChange={(e) => setEditServiceName(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-[#e6d0d8] text-sm"
              />
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="block text-xs font-semibold text-[#5c434d] mb-1">Data</label>
                <input
                  type="date"
                  value={editDate}
                  onChange={(e) => setEditDate(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-[#e6d0d8] text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#5c434d] mb-1">Godzina</label>
                <select
                  value={editStartMin}
                  onChange={(e) => setEditStartMin(Number(e.target.value))}
                  className="w-full px-3 py-2 rounded-xl border border-[#e6d0d8] text-sm bg-white"
                >
                  {TIME_OPTIONS.map((t) => (
                    <option key={t.min} value={t.min}>
                      {t.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* Czas trwania + szybkie przyciski przedłużenia / skrócenia */}
            <div className="space-y-1.5">
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-xs font-semibold text-[#5c434d] mb-1">
                    Czas wizyty (min)
                  </label>
                  <input
                    type="number"
                    min={15}
                    max={480}
                    step={5}
                    value={editDurationMin}
                    onChange={(e) => setEditDurationMin(Number(e.target.value))}
                    className="w-full px-3 py-2 rounded-xl border border-[#e6d0d8] text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#5c434d] mb-1">
                    Bufor po wizycie (min)
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={120}
                    step={5}
                    value={editBufferMin}
                    onChange={(e) => setEditBufferMin(Number(e.target.value))}
                    className="w-full px-3 py-2 rounded-xl border border-[#e6d0d8] text-sm"
                  />
                </div>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {[-30, -15, 15, 30, 45].map((delta) => (
                  <button
                    key={delta}
                    type="button"
                    onClick={() =>
                      setEditDurationMin((prev) => Math.max(15, Math.min(480, prev + delta)))
                    }
                    className="px-2.5 py-1 rounded-lg bg-[#fdf0f4] text-[#9b2f58] text-[11px] font-bold hover:bg-[#f9e1ea]"
                  >
                    {delta > 0 ? `+${delta}m` : `${delta}m`}
                  </button>
                ))}
              </div>
            </div>

            {/* Cena + szybkie przyciski korekty */}
            <div className="space-y-1.5">
              <label className="block text-xs font-semibold text-[#5c434d]">Cena (zł)</label>
              <input
                type="number"
                min={0}
                value={editPricePln}
                onChange={(e) => setEditPricePln(Number(e.target.value))}
                className="w-full px-3 py-2 rounded-xl border border-[#e6d0d8] text-sm"
              />
              <div className="flex flex-wrap gap-1.5">
                {[-20, -10, 10, 20, 30, 50].map((delta) => (
                  <button
                    key={delta}
                    type="button"
                    onClick={() => setEditPricePln((prev) => Math.max(0, prev + delta))}
                    className="px-2.5 py-1 rounded-lg bg-slate-100 text-slate-700 text-[11px] font-bold hover:bg-slate-200"
                  >
                    {delta > 0 ? `+${delta} zł` : `${delta} zł`}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#5c434d] mb-1">
                Status wizyty
              </label>
              <select
                value={editStatus}
                onChange={(e) =>
                  setEditStatus(
                    e.target.value as 'confirmed' | 'completed' | 'cancelled' | 'no_show',
                  )
                }
                className="w-full px-3 py-2 rounded-xl border border-[#e6d0d8] text-sm bg-white"
              >
                <option value="confirmed">Potwierdzona</option>
                <option value="completed">Wykonana</option>
                <option value="no_show">Nie przyszła (No-show)</option>
                <option value="cancelled">Odwołana</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#5c434d] mb-1">
                Uwaga od klientki
              </label>
              <textarea
                rows={2}
                value={editClientNote}
                onChange={(e) => setEditClientNote(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-[#e6d0d8] text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#5c434d] mb-1">
                Notatka stylistki
              </label>
              <textarea
                rows={2}
                value={editStylistNote}
                onChange={(e) => setEditStylistNote(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-[#e6d0d8] text-sm"
              />
            </div>

            <button
              type="submit"
              disabled={saving}
              className="w-full py-3 rounded-xl bg-[#c94f7c] text-white text-sm font-bold disabled:opacity-50"
            >
              {saving ? 'Zapisuję...' : 'Zapisz zmiany'}
            </button>
          </form>
        </div>
      )}

      {inspoLightbox && (
        <div
          role="dialog"
          aria-modal="true"
          onClick={() => setInspoLightbox(null)}
          className="fixed inset-0 z-50 bg-black/85 backdrop-blur-xs flex flex-col items-center justify-center p-4 gap-3"
        >
          <button
            type="button"
            onClick={() => setInspoLightbox(null)}
            aria-label="Zamknij podgląd"
            className="absolute top-4 right-4 p-2 rounded-full bg-white/15 text-white hover:bg-white/25"
          >
            <X className="w-5 h-5" />
          </button>
          <img
            src={inspoLightbox.url}
            alt={inspoLightbox.title}
            onClick={(e) => e.stopPropagation()}
            className="max-h-[80vh] max-w-full rounded-2xl object-contain shadow-2xl"
          />
          <div className="text-sm font-bold text-white text-center">{inspoLightbox.title}</div>
        </div>
      )}
    </div>
  );
}
