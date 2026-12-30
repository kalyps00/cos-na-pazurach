import { useEffect, useState } from 'react';
import { Bell, Calendar, Check, Plus, Save, Sparkles, Trash2 } from 'lucide-react';
import type { DayOverrideRow, SlotMode, StudioSettings, WorkingHourRow } from '../../../../shared/types';
import { adminApi } from '../../lib/api';
import { dayNameFromDow, formatMinutes } from '../../lib/format';

const DISPLAY_DOW_ORDER = [1, 2, 3, 4, 5, 6, 0]; // Pon -> Nd

const HOUR_OPTIONS: Array<{ min: number; label: string }> = [];
for (let m = 420; m <= 1320; m += 30) {
  HOUR_OPTIONS.push({ min: m, label: formatMinutes(m) });
}

export function ScheduleSettingsTab() {
  const [workingHours, setWorkingHours] = useState<WorkingHourRow[]>([]);
  const [overrides, setOverrides] = useState<DayOverrideRow[]>([]);
  const [settings, setSettings] = useState<StudioSettings | null>(null);
  const [integrations, setIntegrations] = useState<{
    telegram_configured: boolean;
    email_provider: string;
  }>({ telegram_configured: false, email_provider: 'none' });

  const [fixedSlotsText, setFixedSlotsText] = useState('');
  const [galleryUrlsText, setGalleryUrlsText] = useState('');
  const [newOverrideDate, setNewOverrideDate] = useState('');
  const [newOverrideWorking, setNewOverrideWorking] = useState(false);
  const [newOverrideStart, setNewOverrideStart] = useState(540);
  const [newOverrideEnd, setNewOverrideEnd] = useState(840);
  const [newOverrideNote, setNewOverrideNote] = useState('Urlop / dzień wolny');

  const [loading, setLoading] = useState(true);
  const [savedBanner, setSavedBanner] = useState<string | null>(null);
  const [testingTelegram, setTestingTelegram] = useState(false);

  const load = async () => {
    setLoading(true);
    try {
      const [sched, sett] = await Promise.all([adminApi.schedule(), adminApi.settings()]);
      setWorkingHours(sched.working_hours);
      setOverrides(sched.overrides);
      setSettings(sett.settings);
      setIntegrations(sett.integrations);
      setFixedSlotsText(sett.settings.fixed_slots.join(', '));
      setGalleryUrlsText(sett.settings.gallery_urls.join('\n'));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const flashSaved = (msg: string) => {
    setSavedBanner(msg);
    setTimeout(() => setSavedBanner(null), 2600);
  };

  const updateDayRow = (dow: number, patch: Partial<WorkingHourRow>) => {
    setWorkingHours((prev) =>
      prev.map((row) => (row.day_of_week === dow ? { ...row, ...patch } : row)),
    );
  };

  const saveWorkingHours = async () => {
    await adminApi.updateWorkingHours(
      workingHours.map((w) => ({
        day_of_week: w.day_of_week,
        is_working: w.is_working === 1,
        start_min: w.start_min,
        end_min: w.end_min,
      })),
    );
    flashSaved('Zapisano tygodniowy grafik pracy.');
  };

  const addOverride = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newOverrideDate) return;
    await adminApi.upsertOverride({
      date: newOverrideDate,
      is_working: newOverrideWorking,
      start_min: newOverrideWorking ? newOverrideStart : null,
      end_min: newOverrideWorking ? newOverrideEnd : null,
      note: newOverrideNote,
    });
    setNewOverrideDate('');
    await load();
    flashSaved('Dodano wyjątek w grafiku.');
  };

  const saveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!settings) return;
    const fixedSlots = fixedSlotsText
      .split(/[,\s]+/)
      .map((s) => s.trim())
      .filter((s) => /^\d{2}:\d{2}$/.test(s));
    const galleryUrls = galleryUrlsText
      .split(/\r?\n/)
      .map((s) => s.trim())
      .filter(Boolean)
      .slice(0, 8);

    const res = await adminApi.updateSettings({
      ...settings,
      fixed_slots: fixedSlots.length > 0 ? fixedSlots : settings.fixed_slots,
      gallery_urls: galleryUrls,
    });
    setSettings(res.settings);
    setFixedSlotsText(res.settings.fixed_slots.join(', '));
    setGalleryUrlsText(res.settings.gallery_urls.join('\n'));
    flashSaved('Zapisano ustawienia studia i terminarza.');
  };

  const handleTestTelegram = async () => {
    setTestingTelegram(true);
    try {
      await adminApi.testTelegram();
      flashSaved('Wysłano testową wiadomość na Telegram!');
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Błąd testu Telegrama');
    } finally {
      setTestingTelegram(false);
    }
  };

  if (loading || !settings) {
    return <div className="text-center py-8 text-sm text-[#8d747e]">Ładuję ustawienia...</div>;
  }

  return (
    <div className="space-y-5">
      {savedBanner && (
        <div className="bg-emerald-50 border border-emerald-200 text-emerald-800 rounded-xl p-3 text-xs font-semibold flex items-center gap-2">
          <Check className="w-4 h-4" />
          {savedBanner}
        </div>
      )}

      {/* 1. Tygodniowy grafik */}
      <section className="bg-white rounded-2xl border border-[#f0dde3] p-4 space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-bold text-[#2b1f24] flex items-center gap-2">
            <Calendar className="w-4 h-4 text-[#c94f7c]" />
            Stałe godziny pracy
          </h2>
          <button
            type="button"
            onClick={saveWorkingHours}
            className="px-3 py-1.5 rounded-xl bg-[#c94f7c] text-white text-xs font-bold inline-flex items-center gap-1"
          >
            <Save className="w-3.5 h-3.5" />
            Zapisz grafik
          </button>
        </div>

        <div className="space-y-2">
          {DISPLAY_DOW_ORDER.map((dow) => {
            const row = workingHours.find((w) => w.day_of_week === dow);
            if (!row) return null;
            const isWorking = row.is_working === 1;
            return (
              <div
                key={dow}
                className="flex items-center justify-between gap-2 py-1.5 border-b border-[#f7ecf0] last:border-0"
              >
                <label className="flex items-center gap-2 text-xs font-semibold text-[#2b1f24] min-w-[105px]">
                  <input
                    type="checkbox"
                    checked={isWorking}
                    onChange={(e) =>
                      updateDayRow(dow, { is_working: e.target.checked ? 1 : 0 })
                    }
                  />
                  {dayNameFromDow(dow)}
                </label>

                {isWorking ? (
                  <div className="flex items-center gap-1.5">
                    <select
                      value={row.start_min}
                      onChange={(e) => updateDayRow(dow, { start_min: Number(e.target.value) })}
                      className="px-2 py-1 rounded-lg border border-[#e6d0d8] text-xs bg-white"
                    >
                      {HOUR_OPTIONS.map((o) => (
                        <option key={o.min} value={o.min}>
                          {o.label}
                        </option>
                      ))}
                    </select>
                    <span className="text-xs text-[#8d747e]">–</span>
                    <select
                      value={row.end_min}
                      onChange={(e) => updateDayRow(dow, { end_min: Number(e.target.value) })}
                      className="px-2 py-1 rounded-lg border border-[#e6d0d8] text-xs bg-white"
                    >
                      {HOUR_OPTIONS.filter((o) => o.min > row.start_min).map((o) => (
                        <option key={o.min} value={o.min}>
                          {o.label}
                        </option>
                      ))}
                    </select>
                  </div>
                ) : (
                  <span className="text-xs text-[#a58c95]">Dzień wolny</span>
                )}
              </div>
            );
          })}
        </div>
      </section>

      {/* 2. Dni wolne / urlopy / inne godziny */}
      <section className="bg-white rounded-2xl border border-[#f0dde3] p-4 space-y-3">
        <h2 className="text-sm font-bold text-[#2b1f24]">Urlopy i wyjątki dniowe</h2>

        <form onSubmit={addOverride} className="space-y-2.5">
          <div className="grid grid-cols-2 gap-2">
            <input
              type="date"
              required
              value={newOverrideDate}
              onChange={(e) => setNewOverrideDate(e.target.value)}
              className="px-3 py-2 rounded-xl border border-[#e6d0d8] text-xs"
            />
            <input
              type="text"
              value={newOverrideNote}
              onChange={(e) => setNewOverrideNote(e.target.value)}
              placeholder="Notatka (np. Urlop)"
              className="px-3 py-2 rounded-xl border border-[#e6d0d8] text-xs"
            />
          </div>

          <label className="flex items-center gap-2 text-xs text-[#5c434d]">
            <input
              type="checkbox"
              checked={newOverrideWorking}
              onChange={(e) => setNewOverrideWorking(e.target.checked)}
            />
            Pracuję w tym dniu, ale w innych godzinach
          </label>

          {newOverrideWorking && (
            <div className="grid grid-cols-2 gap-2">
              <select
                value={newOverrideStart}
                onChange={(e) => setNewOverrideStart(Number(e.target.value))}
                className="px-2.5 py-2 rounded-xl border border-[#e6d0d8] text-xs bg-white"
              >
                {HOUR_OPTIONS.map((o) => (
                  <option key={o.min} value={o.min}>
                    Od {o.label}
                  </option>
                ))}
              </select>
              <select
                value={newOverrideEnd}
                onChange={(e) => setNewOverrideEnd(Number(e.target.value))}
                className="px-2.5 py-2 rounded-xl border border-[#e6d0d8] text-xs bg-white"
              >
                {HOUR_OPTIONS.filter((o) => o.min > newOverrideStart).map((o) => (
                  <option key={o.min} value={o.min}>
                    Do {o.label}
                  </option>
                ))}
              </select>
            </div>
          )}

          <button
            type="submit"
            className="w-full py-2 rounded-xl bg-[#fdf0f4] text-[#9b2f58] text-xs font-bold inline-flex items-center justify-center gap-1"
          >
            <Plus className="w-3.5 h-3.5" />
            Dodaj wyjątek
          </button>
        </form>

        {overrides.length > 0 && (
          <div className="space-y-1.5 pt-2 border-t border-[#f5e7ec]">
            {overrides.map((o) => (
              <div
                key={o.date}
                className="flex items-center justify-between text-xs bg-[#fdf7f9] rounded-xl px-3 py-2"
              >
                <div>
                  <span className="font-bold text-[#2b1f24]">{o.date}</span>{' '}
                  <span className="text-[#7a626b]">
                    {o.is_working === 1 && o.start_min !== null && o.end_min !== null
                      ? `${formatMinutes(o.start_min)}–${formatMinutes(o.end_min)}`
                      : 'Wolne'}
                    {o.note ? ` · ${o.note}` : ''}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={async () => {
                    await adminApi.deleteOverride(o.date);
                    load();
                  }}
                  className="text-rose-600 p-1"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* 3. Inteligentny terminarz (Anti-Gap) i dane studia */}
      <form
        onSubmit={saveSettings}
        className="bg-white rounded-2xl border border-[#f0dde3] p-4 space-y-4"
      >
        <h2 className="text-sm font-bold text-[#2b1f24] flex items-center gap-2">
          <Sparkles className="w-4 h-4 text-[#c94f7c]" />
          Organizacja dnia (Anti-Gap) i profil studia
        </h2>

        <div>
          <label className="block text-xs font-semibold text-[#5c434d] mb-1">
            Tryb proponowania godzin klientkom
          </label>
          <select
            value={settings.slot_mode}
            onChange={(e) =>
              setSettings({ ...settings, slot_mode: e.target.value as SlotMode })
            }
            className="w-full px-3 py-2 rounded-xl border border-[#e6d0d8] text-xs bg-white"
          >
            <option value="anti_gap">
              Bez dziur (Anti-Gap — zalecany! Dokleja wizyty i blokuje martwe luki)
            </option>
            <option value="interval_30">Klasyczny (wszystkie wolne godziny co 30 min)</option>
            <option value="fixed">Sztywne godziny startu (np. 09:00, 11:00, 13:30, 15:30)</option>
          </select>
        </div>

        {settings.slot_mode === 'fixed' && (
          <div>
            <label className="block text-xs font-semibold text-[#5c434d] mb-1">
              Stałe godziny startu (po przecinku, format HH:MM)
            </label>
            <input
              type="text"
              value={fixedSlotsText}
              onChange={(e) => setFixedSlotsText(e.target.value)}
              placeholder="09:00, 11:00, 13:30, 15:30"
              className="w-full px-3 py-2 rounded-xl border border-[#e6d0d8] text-xs"
            />
          </div>
        )}

        <div className="grid grid-cols-2 gap-2.5">
          <div>
            <label className="block text-xs font-semibold text-[#5c434d] mb-1">
              Bufor na dezynfekcję (min)
            </label>
            <input
              type="number"
              min={0}
              max={60}
              step={5}
              value={settings.buffer_min}
              onChange={(e) =>
                setSettings({ ...settings, buffer_min: Number(e.target.value) })
              }
              className="w-full px-3 py-2 rounded-xl border border-[#e6d0d8] text-xs"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-[#5c434d] mb-1">
              Min. użyteczna luka (min)
            </label>
            <input
              type="number"
              min={30}
              max={150}
              step={15}
              value={settings.min_useful_gap_min}
              onChange={(e) =>
                setSettings({ ...settings, min_useful_gap_min: Number(e.target.value) })
              }
              className="w-full px-3 py-2 rounded-xl border border-[#e6d0d8] text-xs"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-[#5c434d] mb-1">
              Zapisy max dni w przód
            </label>
            <input
              type="number"
              min={7}
              max={180}
              value={settings.max_advance_days}
              onChange={(e) =>
                setSettings({ ...settings, max_advance_days: Number(e.target.value) })
              }
              className="w-full px-3 py-2 rounded-xl border border-[#e6d0d8] text-xs"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-[#5c434d] mb-1">
              Limit odwołania (godz. przed)
            </label>
            <input
              type="number"
              min={0}
              max={168}
              value={settings.cancel_limit_hours}
              onChange={(e) =>
                setSettings({ ...settings, cancel_limit_hours: Number(e.target.value) })
              }
              className="w-full px-3 py-2 rounded-xl border border-[#e6d0d8] text-xs"
            />
          </div>
        </div>

        <hr className="border-[#f5e7ec]" />

        <div className="space-y-2.5">
          <div>
            <label className="block text-xs font-semibold text-[#5c434d] mb-1">Nazwa studia</label>
            <input
              type="text"
              value={settings.studio_name}
              onChange={(e) => setSettings({ ...settings, studio_name: e.target.value })}
              className="w-full px-3 py-2 rounded-xl border border-[#e6d0d8] text-xs"
            />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block text-xs font-semibold text-[#5c434d] mb-1">
                Instagram (bez @)
              </label>
              <input
                type="text"
                value={settings.instagram_handle}
                onChange={(e) =>
                  setSettings({ ...settings, instagram_handle: e.target.value })
                }
                placeholder="cosnapazurach"
                className="w-full px-3 py-2 rounded-xl border border-[#e6d0d8] text-xs"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#5c434d] mb-1">
                Telefon kontaktowy
              </label>
              <input
                type="text"
                value={settings.studio_phone}
                onChange={(e) => setSettings({ ...settings, studio_phone: e.target.value })}
                placeholder="600 123 456"
                className="w-full px-3 py-2 rounded-xl border border-[#e6d0d8] text-xs"
              />
            </div>
          </div>
          <div>
            <label className="block text-xs font-semibold text-[#5c434d] mb-1">
              Link do wyróżnionych relacji IG (przycisk „Zobacz prace” w nagłówku)
            </label>
            <input
              type="url"
              value={settings.instagram_highlights_url}
              onChange={(e) =>
                setSettings({ ...settings, instagram_highlights_url: e.target.value })
              }
              placeholder="https://www.instagram.com/stories/highlights/..."
              className="w-full px-3 py-2 rounded-xl border border-[#e6d0d8] text-xs"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-[#5c434d] mb-1">
              Galeria zdjęć prac (opcjonalnie, 1 link URL w linii, maks. 8 zdjęć)
            </label>
            <textarea
              rows={3}
              value={galleryUrlsText}
              onChange={(e) => setGalleryUrlsText(e.target.value)}
              placeholder={'https://twojadomena.pl/prace/1.jpg\nhttps://twojadomena.pl/prace/2.jpg'}
              className="w-full px-3 py-2 rounded-xl border border-[#e6d0d8] text-xs font-mono"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-[#5c434d] mb-1">
              Adres (wyświetlany na stronie i w pliku kalendarza)
            </label>
            <input
              type="text"
              value={settings.studio_address}
              onChange={(e) => setSettings({ ...settings, studio_address: e.target.value })}
              placeholder="np. ul. Kwiatowa 12, Kraków"
              className="w-full px-3 py-2 rounded-xl border border-[#e6d0d8] text-xs"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-[#5c434d] mb-1">
              Tekst powitalny na górze strony zapisów
            </label>
            <textarea
              rows={2}
              value={settings.welcome_message}
              onChange={(e) => setSettings({ ...settings, welcome_message: e.target.value })}
              className="w-full px-3 py-2 rounded-xl border border-[#e6d0d8] text-xs"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-[#5c434d] mb-1">
              Szablon przypomnienia 1-klik SMS / WhatsApp
            </label>
            <textarea
              rows={2}
              value={settings.sms_template}
              onChange={(e) => setSettings({ ...settings, sms_template: e.target.value })}
              className="w-full px-3 py-2 rounded-xl border border-[#e6d0d8] text-xs"
            />
            <p className="text-[10px] text-[#8d747e] mt-1">
              Dostępne zmienne: {'{imie}'}, {'{data}'}, {'{godzina}'}, {'{usluga}'}
            </p>
          </div>
        </div>

        <button
          type="submit"
          className="w-full py-3 rounded-xl bg-[#c94f7c] text-white text-sm font-bold"
        >
          Zapisz wszystkie ustawienia
        </button>
      </form>

      {/* 4. Status integracji powiadomień */}
      <section className="bg-white rounded-2xl border border-[#f0dde3] p-4 space-y-2.5">
        <h2 className="text-sm font-bold text-[#2b1f24] flex items-center gap-2">
          <Bell className="w-4 h-4 text-[#c94f7c]" />
          Status powiadomień (0 zł)
        </h2>
        <div className="text-xs text-[#5c434d] space-y-1.5">
          <div className="flex justify-between">
            <span>Telegram (powiadomienia stylistki):</span>
            <strong
              className={
                integrations.telegram_configured ? 'text-emerald-700' : 'text-amber-700'
              }
            >
              {integrations.telegram_configured ? 'Aktywny ✓' : 'Nie skonfigurowano'}
            </strong>
          </div>
          <div className="flex justify-between">
            <span>E-mail do klientek (potwierdzenia + 24h):</span>
            <strong
              className={
                integrations.email_provider !== 'none' ? 'text-emerald-700' : 'text-amber-700'
              }
            >
              {integrations.email_provider === 'none'
                ? 'Nie skonfigurowano'
                : `${integrations.email_provider.toUpperCase()} ✓`}
            </strong>
          </div>
        </div>
        {integrations.telegram_configured && (
          <button
            type="button"
            disabled={testingTelegram}
            onClick={handleTestTelegram}
            className="w-full py-2 rounded-xl bg-[#fdf0f4] text-[#9b2f58] text-xs font-bold"
          >
            {testingTelegram ? 'Wysyłam test...' : 'Wyślij testową wiadomość na Telegram'}
          </button>
        )}
      </section>
    </div>
  );
}
