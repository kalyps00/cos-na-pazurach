import { useEffect, useMemo, useState } from 'react';
import {
  Calendar,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock,
  Copy,
  Download,
  ExternalLink,
  ImagePlus,
  Images,
  Instagram,
  MapPin,
  Phone,
  Sparkles,
  User,
  X,
  ZoomIn,
} from 'lucide-react';
import type {
  AddonItem,
  BookingConfirmation,
  DayAvailabilitySummary,
  PublicStudioInfo,
  ServiceItem,
  SlotOption,
} from '../../../shared/types';
import { ApiError, publicApi } from '../lib/api';
import {
  buildMonthGrid,
  formatDuration,
  formatPolishDate,
  getMonthTitle,
} from '../lib/format';
import { buildGoogleCalendarHref } from '../lib/reminders';
import { compressImageFile } from '../lib/image';
import { MAX_INSPO_IMAGES } from '../../../shared/inspo';

const STORAGE_CLIENT_KEY = 'cnp_client_prefill_v1';
const WEEKDAYS_HEADER = ['Pn', 'Wt', 'Śr', 'Cz', 'Pt', 'Sb', 'Nd'];

type Step = 1 | 2 | 3 | 4;

export function BookingPage({ onNavigate }: { onNavigate: (path: string) => void }) {
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [studio, setStudio] = useState<PublicStudioInfo | null>(null);
  const [services, setServices] = useState<ServiceItem[]>([]);
  const [addons, setAddons] = useState<AddonItem[]>([]);
  const [today, setToday] = useState('');

  const [step, setStep] = useState<Step>(1);
  const [selectedServiceId, setSelectedServiceId] = useState<number | null>(null);
  const [selectedAddonIds, setSelectedAddonIds] = useState<number[]>([]);

  // Kalendarz i sloty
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

  // Dane klientki
  const [clientName, setClientName] = useState('');
  const [clientPhone, setClientPhone] = useState('');
  const [clientEmail, setClientEmail] = useState('');
  const [clientNote, setClientNote] = useState('');
  const [inspoImages, setInspoImages] = useState<string[]>([]);
  const [compressingInspo, setCompressingInspo] = useState(false);
  const [rodoAccepted, setRodoAccepted] = useState(false);
  const [websiteHoneypot, setWebsiteHoneypot] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [confirmation, setConfirmation] = useState<BookingConfirmation | null>(null);
  const [copiedLink, setCopiedLink] = useState(false);
  const [lightboxItem, setLightboxItem] = useState<{
    url: string;
    title: string;
    subtitle?: string;
  } | null>(null);

  // Wczytanie katalogu i zapamiętanych danych klientki
  useEffect(() => {
    try {
      const saved = localStorage.getItem(STORAGE_CLIENT_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed.name) setClientName(parsed.name);
        if (parsed.phone) setClientPhone(parsed.phone);
        if (parsed.email) setClientEmail(parsed.email);
      }
    } catch {
      // ignoruj błędy localStorage w trybie prywatnym
    }

    publicApi
      .bootstrap()
      .then((res) => {
        setStudio(res.studio);
        setServices(res.services);
        setAddons(res.addons);
        setToday(res.today);
        const [y, m] = res.today.split('-').map(Number);
        setViewYear(y);
        setViewMonth0(m - 1);
      })
      .catch((err) => {
        setLoadError(err instanceof Error ? err.message : 'Nie udało się załadować oferty.');
      })
      .finally(() => setLoading(false));
  }, []);

  const selectedService = useMemo(
    () => services.find((s) => s.id === selectedServiceId) ?? null,
    [services, selectedServiceId],
  );

  const selectedAddons = useMemo(
    () => addons.filter((a) => selectedAddonIds.includes(a.id)),
    [addons, selectedAddonIds],
  );

  const totalDuration = useMemo(() => {
    if (!selectedService) return 0;
    return (
      selectedService.duration_min +
      selectedAddons.reduce((acc, a) => acc + a.duration_min, 0)
    );
  }, [selectedService, selectedAddons]);

  const totalPrice = useMemo(() => {
    if (!selectedService) return 0;
    return (
      selectedService.price_pln + selectedAddons.reduce((acc, a) => acc + a.price_pln, 0)
    );
  }, [selectedService, selectedAddons]);

  const groupedServices = useMemo(() => {
    const groups = new Map<string, ServiceItem[]>();
    for (const s of services) {
      const cat = s.category || 'Stylizacja';
      const list = groups.get(cat) ?? [];
      list.push(s);
      groups.set(cat, list);
    }
    return Array.from(groups.entries());
  }, [services]);

  // Ładowanie dostępności dni po wejściu do kroku 2
  useEffect(() => {
    if (step !== 2 || !totalDuration || !today || !studio) return;
    let cancelled = false;
    setLoadingAvail(true);
    setSelectedSlot(null);

    publicApi
      .availability(totalDuration, today, Math.min(62, studio.max_advance_days + 1))
      .then((res) => {
        if (cancelled) return;
        const map = new Map<string, DayAvailabilitySummary>();
        for (const d of res.days) {
          map.set(d.date, d);
        }
        setAvailabilityMap(map);

        // Automatycznie zaznacz najbliższy dostępny dzień (chyba że wybrany nadal ma wolne)
        const currentOk =
          selectedDate && (map.get(selectedDate)?.available_count ?? 0) > 0;
        if (!currentOk) {
          const firstAvail = res.days.find((d) => d.available_count > 0);
          if (firstAvail) {
            setSelectedDate(firstAvail.date);
            const [y, m] = firstAvail.date.split('-').map(Number);
            setViewYear(y);
            setViewMonth0(m - 1);
          } else {
            setSelectedDate(null);
            setSlots([]);
          }
        }
      })
      .catch((err) => {
        if (!cancelled) console.error(err);
      })
      .finally(() => {
        if (!cancelled) setLoadingAvail(false);
      });

    return () => {
      cancelled = true;
    };
  }, [step, totalDuration, today, studio]);

  // Ładowanie slotów dla wybranego dnia
  useEffect(() => {
    if (step !== 2 || !selectedDate || !totalDuration) return;
    let cancelled = false;
    setLoadingSlots(true);
    setSelectedSlot(null);

    publicApi
      .slots(selectedDate, totalDuration)
      .then((res) => {
        if (!cancelled) setSlots(res.slots);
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
  }, [step, selectedDate, totalDuration]);

  const toggleAddon = (id: number) => {
    setSelectedAddonIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    );
  };

  const monthCells = useMemo(
    () => buildMonthGrid(viewYear, viewMonth0),
    [viewYear, viewMonth0],
  );

  const shiftMonth = (delta: number) => {
    const dt = new Date(Date.UTC(viewYear, viewMonth0 + delta, 1));
    setViewYear(dt.getUTCFullYear());
    setViewMonth0(dt.getUTCMonth());
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedService || !selectedDate || !selectedSlot) return;

    setSubmitting(true);
    setSubmitError(null);
    try {
      const res = await publicApi.createBooking({
        service_id: selectedService.id,
        addon_ids: selectedAddonIds,
        date: selectedDate,
        start_min: selectedSlot.start_min,
        client_name: clientName,
        client_phone: clientPhone,
        client_email: clientEmail,
        client_note: clientNote,
        inspo_images: inspoImages,
        website: websiteHoneypot,
      });

      try {
        localStorage.setItem(
          STORAGE_CLIENT_KEY,
          JSON.stringify({
            name: clientName.trim(),
            phone: clientPhone.trim(),
            email: clientEmail.trim(),
          }),
        );
      } catch {
        // ignoruj
      }

      setConfirmation(res);
      setStep(4);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) {
        setSubmitError(err.message);
        setStep(2);
      } else {
        setSubmitError(
          err instanceof Error ? err.message : 'Nie udało się zapisać rezerwacji.',
        );
      }
    } finally {
      setSubmitting(false);
    }
  };

  const copyManageLink = async () => {
    if (!confirmation) return;
    const url = `${window.location.origin}/wizyta/${confirmation.cancel_token}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 2500);
    } catch {
      // fallback ignorowany
    }
  };

  const resetBooking = () => {
    setConfirmation(null);
    setSelectedSlot(null);
    setClientNote('');
    setInspoImages([]);
    setSubmitError(null);
    setStep(1);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center p-6">
        <div className="text-center space-y-3">
          <div className="w-10 h-10 rounded-full border-3 border-[#f1cfd9] border-t-[#c94f7c] animate-spin mx-auto" />
          <p className="text-sm text-[#7a626b]">Ładuję ofertę i wolne terminy...</p>
        </div>
      </div>
    );
  }

  if (loadError || !studio) {
    return (
      <div className="min-h-screen flex items-center justify-center p-6">
        <div className="max-w-sm w-full bg-white rounded-2xl border border-[#f2dce2] p-6 text-center space-y-3">
          <p className="font-semibold text-[#2b1f24]">Nie udało się otworzyć zapisów</p>
          <p className="text-sm text-[#7a626b]">{loadError || 'Spróbuj odświeżyć stronę.'}</p>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="px-4 py-2.5 rounded-xl bg-[#c94f7c] text-white text-sm font-semibold"
          >
            Odśwież
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen pb-28">
      {/* Nagłówek studia */}
      <header className="bg-gradient-to-br from-[#c94f7c] via-[#d5638b] to-[#e486a5] text-white">
        <div className="max-w-lg mx-auto px-4 pt-6 pb-5">
          <div className="flex items-start justify-between gap-3">
            <div>
              {studio.studio_subtitle && (
                <div className="inline-flex items-center gap-1.5 text-xs font-medium bg-white/20 backdrop-blur-xs px-2.5 py-1 rounded-full mb-2">
                  <Sparkles className="w-3.5 h-3.5" />
                  {studio.studio_subtitle}
                </div>
              )}
              <h1 className="text-2xl font-bold tracking-tight">{studio.studio_name}</h1>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('/admin')}
              className="text-xs font-medium text-white/85 hover:text-white bg-white/15 px-2.5 py-1.5 rounded-lg"
            >
              Panel
            </button>
          </div>

          {step === 1 && studio.welcome_message && (
            <p className="mt-2.5 text-sm text-white/90 leading-relaxed">
              {studio.welcome_message}
            </p>
          )}

          {(studio.studio_address ||
            studio.instagram_handle ||
            studio.instagram_highlights_url ||
            studio.studio_phone) && (
            <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-white/90">
              {studio.studio_address && (
                <span className="inline-flex items-center gap-1">
                  <MapPin className="w-3.5 h-3.5" />
                  {studio.studio_address}
                </span>
              )}
              {studio.instagram_handle && (
                <a
                  href={`https://instagram.com/${studio.instagram_handle.replace(/^@/, '')}`}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 underline underline-offset-2"
                >
                  <Instagram className="w-3.5 h-3.5" />@{studio.instagram_handle.replace(/^@/, '')}
                </a>
              )}
              {studio.instagram_highlights_url && (
                <a
                  href={studio.instagram_highlights_url}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 bg-white/20 hover:bg-white/30 px-2.5 py-1 rounded-full font-semibold transition"
                >
                  <Images className="w-3.5 h-3.5" />
                  Zobacz prace
                  <ExternalLink className="w-3 h-3 opacity-80" />
                </a>
              )}
              {studio.studio_phone && (
                <a
                  href={`tel:${studio.studio_phone.replace(/\s+/g, '')}`}
                  className="inline-flex items-center gap-1 underline underline-offset-2"
                >
                  <Phone className="w-3.5 h-3.5" />
                  {studio.studio_phone}
                </a>
              )}
            </div>
          )}

          {/* Pasek kroków */}
          {step < 4 && (
            <div className="mt-4 grid grid-cols-3 gap-2">
              {[
                { num: 1 as Step, label: '1. Usługa' },
                { num: 2 as Step, label: '2. Termin' },
                { num: 3 as Step, label: '3. Dane' },
              ].map((item) => {
                const active = step === item.num;
                const done = step > item.num;
                const clickable = done;
                return (
                  <button
                    key={item.num}
                    type="button"
                    disabled={!clickable}
                    onClick={() => clickable && setStep(item.num)}
                    className={`py-1.5 px-2 rounded-lg text-xs font-semibold transition text-center ${
                      active
                        ? 'bg-white text-[#b33c69] shadow-xs'
                        : done
                          ? 'bg-white/25 text-white hover:bg-white/35'
                          : 'bg-white/10 text-white/65'
                    }`}
                  >
                    {done ? '✓ ' : ''}
                    {item.label}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </header>

      <main className="max-w-lg mx-auto px-4 pt-5 space-y-5">
        {submitError && (
          <div className="bg-red-50 border border-red-200 text-red-800 rounded-xl p-3.5 text-sm">
            {submitError}
          </div>
        )}

        {/* === KROK 1: USŁUGA + DODATKI === */}
        {step === 1 && (
          <>
            {studio.gallery_urls.length > 0 && (
              <section className="space-y-2">
                <div className="flex items-center justify-between px-1">
                  <h2 className="text-xs font-bold uppercase tracking-wider text-[#9d6c7d]">
                    Ostatnie stylizacje
                  </h2>
                  {studio.instagram_highlights_url && (
                    <a
                      href={studio.instagram_highlights_url}
                      target="_blank"
                      rel="noreferrer"
                      className="text-xs font-semibold text-[#c94f7c] inline-flex items-center gap-1"
                    >
                      Więcej na IG <ExternalLink className="w-3 h-3" />
                    </a>
                  )}
                </div>
                <div className="flex gap-2.5 overflow-x-auto pb-1 -mx-1 px-1">
                  {studio.gallery_urls.map((url, idx) => (
                    <button
                      key={`${url}-${idx}`}
                      type="button"
                      onClick={() =>
                        setLightboxItem({
                          url,
                          title: `Stylizacja ${idx + 1}`,
                          subtitle: studio.studio_name,
                        })
                      }
                      className="shrink-0 w-24 h-24 rounded-2xl overflow-hidden border border-[#f0dde3] bg-[#fdf7f9] focus:outline-none focus:ring-2 focus:ring-[#c94f7c]"
                    >
                      <img
                        src={url}
                        alt={`Stylizacja ${idx + 1} — ${studio.studio_name}`}
                        loading="lazy"
                        className="w-full h-full object-cover"
                      />
                    </button>
                  ))}
                </div>
              </section>
            )}

            {groupedServices.map(([category, list]) => (
              <section key={category} className="space-y-2.5">
                <h2 className="text-xs font-bold uppercase tracking-wider text-[#9d6c7d] px-1">
                  {category}
                </h2>
                <div className="space-y-2">
                  {list.map((service) => {
                    const selected = service.id === selectedServiceId;
                    return (
                      <button
                        key={service.id}
                        type="button"
                        onClick={() => setSelectedServiceId(service.id)}
                        className={`w-full text-left p-4 rounded-2xl border transition ${
                          selected
                            ? 'bg-[#fff5f8] border-[#c94f7c] ring-2 ring-[#c94f7c]/20 shadow-xs'
                            : 'bg-white border-[#f0dde3] hover:border-[#dfb8c6]'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-3">
                          <div className="flex items-start gap-3 min-w-0">
                            {service.image_url && (
                              <div
                                role="button"
                                tabIndex={0}
                                aria-label={`Powiększ zdjęcie: ${service.name}`}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setLightboxItem({
                                    url: service.image_url,
                                    title: service.name,
                                    subtitle: `${formatDuration(service.duration_min)} · ${service.price_pln} zł${
                                      service.description ? ` — ${service.description}` : ''
                                    }`,
                                  });
                                }}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter' || e.key === ' ') {
                                    e.preventDefault();
                                    e.stopPropagation();
                                    setLightboxItem({
                                      url: service.image_url,
                                      title: service.name,
                                      subtitle: `${formatDuration(service.duration_min)} · ${service.price_pln} zł`,
                                    });
                                  }
                                }}
                                className="relative shrink-0 w-16 h-16 rounded-xl overflow-hidden border border-[#f0dde3] bg-[#fdf7f9] group"
                              >
                                <img
                                  src={service.image_url}
                                  alt={service.name}
                                  loading="lazy"
                                  className="w-full h-full object-cover"
                                />
                                <span className="absolute bottom-1 right-1 w-5 h-5 rounded-full bg-black/55 text-white flex items-center justify-center">
                                  <ZoomIn className="w-3 h-3" />
                                </span>
                              </div>
                            )}
                            <div className="min-w-0">
                              <div className="font-semibold text-[15px] text-[#2b1f24] flex items-center gap-2">
                                <span>{service.name}</span>
                                {selected && (
                                  <span className="inline-flex items-center justify-center w-5 h-5 rounded-full bg-[#c94f7c] text-white shrink-0">
                                    <Check className="w-3.5 h-3.5" />
                                  </span>
                                )}
                              </div>
                              {service.description && (
                                <p className="mt-1 text-xs text-[#7a626b] leading-relaxed">
                                  {service.description}
                                </p>
                              )}
                            </div>
                          </div>
                          <div className="text-right shrink-0">
                            <div className="font-bold text-[#b33c69]">{service.price_pln} zł</div>
                            <div className="text-xs text-[#8d747e] mt-0.5 flex items-center justify-end gap-1">
                              <Clock className="w-3 h-3" />
                              {formatDuration(service.duration_min)}
                            </div>
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </section>
            ))}

            {selectedService && addons.length > 0 && (
              <section className="space-y-2.5 pt-2">
                <div className="px-1">
                  <h2 className="text-xs font-bold uppercase tracking-wider text-[#9d6c7d]">
                    Dodatki do stylizacji (opcjonalne)
                  </h2>
                  <p className="text-xs text-[#8d747e] mt-0.5">
                    Zaznacz, jeśli potrzebujesz dodatkowego czasu — doliczy się automatycznie.
                  </p>
                </div>
                <div className="space-y-2">
                  {addons.map((addon) => {
                    const checked = selectedAddonIds.includes(addon.id);
                    return (
                      <button
                        key={addon.id}
                        type="button"
                        onClick={() => toggleAddon(addon.id)}
                        className={`w-full text-left p-3.5 rounded-2xl border transition flex items-center justify-between gap-3 ${
                          checked
                            ? 'bg-[#fff5f8] border-[#c94f7c]'
                            : 'bg-white border-[#f0dde3] hover:border-[#dfb8c6]'
                        }`}
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <span
                            className={`w-5 h-5 rounded-md border flex items-center justify-center shrink-0 transition ${
                              checked
                                ? 'bg-[#c94f7c] border-[#c94f7c] text-white'
                                : 'border-[#d6bcc5] bg-white'
                            }`}
                          >
                            {checked && <Check className="w-3.5 h-3.5" />}
                          </span>
                          {addon.image_url && (
                            <div
                              role="button"
                              tabIndex={0}
                              aria-label={`Powiększ zdjęcie: ${addon.name}`}
                              onClick={(e) => {
                                e.stopPropagation();
                                setLightboxItem({
                                  url: addon.image_url,
                                  title: addon.name,
                                  subtitle: `+${addon.duration_min} min · +${addon.price_pln} zł${
                                    addon.description ? ` — ${addon.description}` : ''
                                  }`,
                                });
                              }}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter' || e.key === ' ') {
                                  e.preventDefault();
                                  e.stopPropagation();
                                  setLightboxItem({
                                    url: addon.image_url,
                                    title: addon.name,
                                    subtitle: `+${addon.duration_min} min · +${addon.price_pln} zł`,
                                  });
                                }
                              }}
                              className="relative shrink-0 w-12 h-12 rounded-xl overflow-hidden border border-[#f0dde3] bg-[#fdf7f9]"
                            >
                              <img
                                src={addon.image_url}
                                alt={addon.name}
                                loading="lazy"
                                className="w-full h-full object-cover"
                              />
                              <span className="absolute bottom-0.5 right-0.5 w-4 h-4 rounded-full bg-black/55 text-white flex items-center justify-center">
                                <ZoomIn className="w-2.5 h-2.5" />
                              </span>
                            </div>
                          )}
                          <div className="min-w-0">
                            <div className="text-sm font-medium text-[#2b1f24]">{addon.name}</div>
                            {addon.description && (
                              <div className="text-xs text-[#8d747e] mt-0.5">
                                {addon.description}
                              </div>
                            )}
                          </div>
                        </div>
                        <div className="text-right shrink-0">
                          <div className="text-sm font-semibold text-[#b33c69]">
                            +{addon.price_pln} zł
                          </div>
                          {addon.duration_min > 0 && (
                            <div className="text-xs text-[#8d747e]">+{addon.duration_min} min</div>
                          )}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </section>
            )}
          </>
        )}

        {/* === KROK 2: KALENDARZ I GODZINA === */}
        {step === 2 && selectedService && (
          <div className="space-y-4">
            <div className="bg-white rounded-2xl border border-[#f0dde3] p-3.5 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="text-sm font-semibold text-[#2b1f24] truncate">
                  {selectedService.name}
                  {selectedAddons.length > 0 ? ` + ${selectedAddons.length} dod.` : ''}
                </div>
                <div className="text-xs text-[#7a626b]">
                  {formatDuration(totalDuration)} · {totalPrice} zł
                </div>
              </div>
              <button
                type="button"
                onClick={() => setStep(1)}
                className="text-xs font-semibold text-[#c94f7c] px-2.5 py-1.5 rounded-lg bg-[#fdf0f4]"
              >
                Zmień
              </button>
            </div>

            {/* Kalendarz miesiąca */}
            <div className="bg-white rounded-2xl border border-[#f0dde3] p-4">
              <div className="flex items-center justify-between mb-3">
                <button
                  type="button"
                  onClick={() => shiftMonth(-1)}
                  className="p-2 rounded-xl hover:bg-[#fdf2f5] text-[#5c434d]"
                  aria-label="Poprzedni miesiąc"
                >
                  <ChevronLeft className="w-5 h-5" />
                </button>
                <div className="font-bold text-sm text-[#2b1f24]">
                  {getMonthTitle(viewYear, viewMonth0)}
                </div>
                <button
                  type="button"
                  onClick={() => shiftMonth(1)}
                  className="p-2 rounded-xl hover:bg-[#fdf2f5] text-[#5c434d]"
                  aria-label="Następny miesiąc"
                >
                  <ChevronRight className="w-5 h-5" />
                </button>
              </div>

              <div className="grid grid-cols-7 gap-1 text-center text-[11px] font-semibold text-[#9d6c7d] mb-1.5">
                {WEEKDAYS_HEADER.map((w) => (
                  <div key={w} className="py-1">
                    {w}
                  </div>
                ))}
              </div>

              {loadingAvail ? (
                <div className="py-10 text-center text-xs text-[#8d747e]">
                  Sprawdzam wolne dni...
                </div>
              ) : (
                <div className="grid grid-cols-7 gap-1">
                  {monthCells.map((dateStr, idx) => {
                    if (!dateStr) return <div key={`b-${idx}`} />;
                    const info = availabilityMap.get(dateStr);
                    const hasSlots = (info?.available_count ?? 0) > 0;
                    const isSelected = dateStr === selectedDate;
                    const dayNum = Number(dateStr.slice(-2));
                    const isToday = dateStr === today;

                    return (
                      <button
                        key={dateStr}
                        type="button"
                        disabled={!hasSlots}
                        onClick={() => setSelectedDate(dateStr)}
                        className={`relative h-11 rounded-xl flex flex-col items-center justify-center text-sm transition ${
                          isSelected
                            ? 'bg-[#c94f7c] text-white font-bold shadow-xs'
                            : hasSlots
                              ? 'bg-[#fdf5f8] text-[#2b1f24] font-semibold hover:bg-[#f9e4ec]'
                              : 'text-[#cbbcc2] cursor-not-allowed'
                        }`}
                      >
                        <span>{dayNum}</span>
                        {hasSlots && (
                          <span
                            className={`w-1.5 h-1.5 rounded-full mt-0.5 ${
                              isSelected ? 'bg-white' : 'bg-emerald-500'
                            }`}
                          />
                        )}
                        {isToday && !isSelected && (
                          <span className="absolute top-1 right-1 w-1 h-1 rounded-full bg-[#c94f7c]" />
                        )}
                      </button>
                    );
                  })}
                </div>
              )}

              <div className="mt-3 pt-3 border-t border-[#f5e7ec] flex items-center justify-center gap-4 text-[11px] text-[#8d747e]">
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2 h-2 rounded-full bg-emerald-500" />
                  Wolne terminy
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2 h-2 rounded-full bg-[#dcd1d5]" />
                  Brak / dzień wolny
                </span>
              </div>
            </div>

            {/* Wybór godziny */}
            <div className="bg-white rounded-2xl border border-[#f0dde3] p-4 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold text-[#2b1f24]">
                  {selectedDate ? `Godziny — ${formatPolishDate(selectedDate)}` : 'Wybierz dzień'}
                </h3>
              </div>

              {loadingSlots ? (
                <p className="text-xs text-[#8d747e] py-4 text-center">
                  Szukam najlepszych godzin...
                </p>
              ) : !selectedDate ? (
                <p className="text-sm text-[#8d747e] py-4 text-center">
                  Brak wolnych terminów w najbliższym zakresie dla wybranego czasu usługi.
                </p>
              ) : slots.length === 0 ? (
                <p className="text-sm text-[#8d747e] py-4 text-center">
                  W tym dniu brak wolnych godzin. Wybierz inny dzień z zieloną kropką.
                </p>
              ) : (
                <div className="grid grid-cols-3 gap-2">
                  {slots.map((slot) => {
                    const active = selectedSlot?.start_min === slot.start_min;
                    return (
                      <button
                        key={slot.start_min}
                        type="button"
                        onClick={() => setSelectedSlot(slot)}
                        className={`py-2.5 px-2 rounded-xl border text-center transition ${
                          active
                            ? 'bg-[#c94f7c] border-[#c94f7c] text-white font-bold shadow-xs'
                            : 'bg-white border-[#ebd6de] text-[#2b1f24] font-semibold hover:border-[#c94f7c]'
                        }`}
                      >
                        <div className="text-sm">{slot.label}</div>
                        <div
                          className={`text-[10px] mt-0.5 ${
                            active ? 'text-white/85' : 'text-[#8d747e]'
                          }`}
                        >
                          do {slot.end_label}
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        )}

        {/* === KROK 3: DANE KLIENTKI === */}
        {step === 3 && selectedService && selectedDate && selectedSlot && (
          <form id="booking-form" onSubmit={handleSubmit} className="space-y-4">
            {/* Podsumowanie wybranego terminu */}
            <div className="bg-white rounded-2xl border border-[#f0dde3] p-4 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold uppercase tracking-wider text-[#9d6c7d]">
                  Podsumowanie wizyty
                </span>
                <button
                  type="button"
                  onClick={() => setStep(2)}
                  className="text-xs font-semibold text-[#c94f7c]"
                >
                  Zmień termin
                </button>
              </div>
              <div className="text-sm font-bold text-[#2b1f24] flex items-center gap-2">
                <Calendar className="w-4 h-4 text-[#c94f7c]" />
                {formatPolishDate(selectedDate)}, {selectedSlot.label} – {selectedSlot.end_label}
              </div>
              <div className="text-sm text-[#5c434d]">{selectedService.name}</div>
              {selectedAddons.length > 0 && (
                <div className="text-xs text-[#7a626b]">
                  Dodatki: {selectedAddons.map((a) => a.name).join(', ')}
                </div>
              )}
              <div className="pt-2 border-t border-[#f5e7ec] flex items-center justify-between text-sm">
                <span className="text-[#7a626b]">Czas: {formatDuration(totalDuration)}</span>
                <span className="font-bold text-[#b33c69]">{totalPrice} zł</span>
              </div>
            </div>

            {/* Formularz */}
            <div className="bg-white rounded-2xl border border-[#f0dde3] p-4 space-y-3.5">
              <h2 className="text-sm font-bold text-[#2b1f24] flex items-center gap-2">
                <User className="w-4 h-4 text-[#c94f7c]" />
                Twoje dane kontaktowe
              </h2>

              {/* Ukryte pole anty-spamowe */}
              <input
                type="text"
                tabIndex={-1}
                autoComplete="off"
                value={websiteHoneypot}
                onChange={(e) => setWebsiteHoneypot(e.target.value)}
                className="hidden"
                aria-hidden="true"
              />

              <div>
                <label className="block text-xs font-semibold text-[#5c434d] mb-1">
                  Imię (lub imię i nazwisko) *
                </label>
                <input
                  type="text"
                  required
                  minLength={2}
                  maxLength={80}
                  value={clientName}
                  onChange={(e) => setClientName(e.target.value)}
                  placeholder="np. Ania Kowalska"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-[#e6d0d8] bg-[#fffdfd] text-sm focus:outline-none focus:border-[#c94f7c] focus:ring-2 focus:ring-[#c94f7c]/15"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#5c434d] mb-1">
                  Numer telefonu *
                </label>
                <input
                  type="tel"
                  required
                  value={clientPhone}
                  onChange={(e) => setClientPhone(e.target.value)}
                  placeholder="np. 600 123 456"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-[#e6d0d8] bg-[#fffdfd] text-sm focus:outline-none focus:border-[#c94f7c] focus:ring-2 focus:ring-[#c94f7c]/15"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#5c434d] mb-1">
                  E-mail <span className="font-normal text-[#8d747e]">(opcjonalnie)</span>
                </label>
                <input
                  type="email"
                  value={clientEmail}
                  onChange={(e) => setClientEmail(e.target.value)}
                  placeholder="np. ania@gmail.com"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-[#e6d0d8] bg-[#fffdfd] text-sm focus:outline-none focus:border-[#c94f7c] focus:ring-2 focus:ring-[#c94f7c]/15"
                />
                <p className="text-[11px] text-[#8d747e] mt-1">
                  Podaj, jeśli chcesz otrzymać potwierdzenie oraz przypomnienie 24h przed wizytą.
                </p>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#5c434d] mb-1">
                  Uwagi / pomysł na paznokcie{' '}
                  <span className="font-normal text-[#8d747e]">(opcjonalnie)</span>
                </label>
                <textarea
                  rows={2}
                  maxLength={400}
                  value={clientNote}
                  onChange={(e) => setClientNote(e.target.value)}
                  placeholder="np. krótki migdał, mleczny róż, złamany jeden paznokieć"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-[#e6d0d8] bg-[#fffdfd] text-sm focus:outline-none focus:border-[#c94f7c] focus:ring-2 focus:ring-[#c94f7c]/15"
                />
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <label className="block text-xs font-semibold text-[#5c434d]">
                    Zdjęcia inspiracji (inspo){' '}
                    <span className="font-normal text-[#8d747e]">
                      (opcjonalnie, maks. {MAX_INSPO_IMAGES})
                    </span>
                  </label>
                  {inspoImages.length > 0 && (
                    <span className="text-[11px] font-semibold text-[#9b2f58]">
                      {inspoImages.length}/{MAX_INSPO_IMAGES}
                    </span>
                  )}
                </div>

                {inspoImages.length > 0 && (
                  <div className="grid grid-cols-4 gap-2">
                    {inspoImages.map((imgUrl, idx) => (
                      <div
                        key={`inspo-${idx}`}
                        className="relative aspect-square rounded-xl overflow-hidden border border-[#e6d0d8]"
                      >
                        <img
                          src={imgUrl}
                          alt={`Inspo ${idx + 1}`}
                          className="w-full h-full object-cover"
                        />
                        <button
                          type="button"
                          aria-label="Usuń zdjęcie"
                          onClick={() =>
                            setInspoImages((prev) => prev.filter((_, i) => i !== idx))
                          }
                          className="absolute top-1 right-1 w-5 h-5 rounded-full bg-black/65 text-white flex items-center justify-center"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}

                {inspoImages.length < MAX_INSPO_IMAGES && (
                  <label className="w-full py-2.5 px-3 rounded-xl bg-[#fdf0f4] border border-dashed border-[#e2b8c7] text-[#9b2f58] text-xs font-bold cursor-pointer flex items-center justify-center gap-1.5 hover:bg-[#f9e1ea]">
                    <ImagePlus className="w-4 h-4" />
                    {compressingInspo
                      ? 'Przetwarzam zdjęcia...'
                      : inspoImages.length > 0
                        ? `Dodaj kolejne zdjęcia (${inspoImages.length}/${MAX_INSPO_IMAGES})`
                        : 'Dodaj zdjęcia inspo z telefonu'}
                    <input
                      type="file"
                      accept="image/*"
                      multiple
                      disabled={compressingInspo}
                      onChange={async (e) => {
                        const files = Array.from(e.target.files || []);
                        if (files.length === 0) return;
                        const remaining = MAX_INSPO_IMAGES - inspoImages.length;
                        const toProcess = files.slice(0, remaining);
                        setCompressingInspo(true);
                        try {
                          const compressed: string[] = [];
                          for (const f of toProcess) {
                            compressed.push(await compressImageFile(f, 560, 0.75));
                          }
                          setInspoImages((prev) => [...prev, ...compressed].slice(0, MAX_INSPO_IMAGES));
                        } catch (err) {
                          setSubmitError(
                            err instanceof Error
                              ? err.message
                              : 'Nie udało się wczytać zdjęcia inspo.',
                          );
                        } finally {
                          setCompressingInspo(false);
                          e.target.value = '';
                        }
                      }}
                      className="hidden"
                    />
                  </label>
                )}

                <p className="text-[11px] text-[#8d747e]">
                  Możesz dodać lub zmienić zdjęcia inspo również później przez link do wizyty.
                  Zdjęcia usuwają się automatycznie 3 dni po wizycie.
                </p>
              </div>

              <div className="pt-2 border-t border-[#f5e7ec] space-y-2.5">
                <label className="flex items-start gap-2.5 text-xs text-[#5c434d] leading-relaxed cursor-pointer">
                  <input
                    type="checkbox"
                    required
                    checked={rodoAccepted}
                    onChange={(e) => setRodoAccepted(e.target.checked)}
                    className="mt-0.5 rounded border-[#d6bcc5] accent-[#c94f7c]"
                  />
                  <span>
                    Akceptuję zasady rezerwacji (bezpłatne odwołanie lub przełożenie do{' '}
                    <strong>{studio.cancel_limit_hours}h</strong> przed wizytą) oraz zapoznałam się
                    z informacją o przetwarzaniu danych osobowych (RODO). *
                  </span>
                </label>

                <details className="bg-[#fdf7f9] border border-[#f2dce2] rounded-xl px-3 py-2 text-[11px] text-[#7a626b] leading-relaxed">
                  <summary className="font-semibold text-[#5c434d] cursor-pointer">
                    Informacja o przetwarzaniu danych osobowych (RODO)
                  </summary>
                  <div className="mt-2 space-y-1.5">
                    <p>
                      <strong>Administrator danych:</strong> {studio.studio_name}
                      {studio.studio_address ? `, ${studio.studio_address}` : ''}
                      {studio.studio_phone ? `, tel. ${studio.studio_phone}` : ''}.
                    </p>
                    <p>
                      <strong>Cel i podstawa prawna:</strong> podane dane (imię, numer telefonu oraz
                      opcjonalnie adres e-mail i uwagi) przetwarzane są wyłącznie w celu rezerwacji,
                      realizacji i ewentualnego kontaktu w sprawie wizyty (art. 6 ust. 1 lit. b
                      RODO).
                    </p>
                    <p>
                      <strong>Prawa i przechowywanie:</strong> dane nie są wykorzystywane w celach
                      marketingowych ani przekazywane podmiotom trzecim. Masz prawo do wglądu,
                      poprawienia lub usunięcia swoich danych — wystarczy skontaktować się ze studiem
                      telefonicznie lub przez Instagram.
                    </p>
                  </div>
                </details>
              </div>
            </div>
          </form>
        )}

        {/* === KROK 4: POTWIERDZENIE === */}
        {step === 4 && confirmation && (
          <div className="space-y-4">
            <div className="bg-white rounded-2xl border border-[#f0dde3] p-6 text-center space-y-3">
              <div className="w-14 h-14 rounded-full bg-emerald-50 text-emerald-600 flex items-center justify-center mx-auto">
                <Check className="w-8 h-8" />
              </div>
              <h2 className="text-xl font-bold text-[#2b1f24]">Wizyta zarezerwowana!</h2>
              <p className="text-sm text-[#7a626b]">
                Do zobaczenia w <strong>{confirmation.studio_name}</strong>,{' '}
                {confirmation.client_name}!
              </p>

              <div className="bg-[#fdf7f9] border border-[#f3dce3] rounded-xl p-4 text-left space-y-2 text-sm">
                <div className="flex justify-between gap-2">
                  <span className="text-[#7a626b]">Termin:</span>
                  <span className="font-semibold text-right">
                    {formatPolishDate(confirmation.date)}
                  </span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-[#7a626b]">Godzina:</span>
                  <span className="font-bold text-[#b33c69]">
                    {confirmation.start_label} – {confirmation.end_label}
                  </span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-[#7a626b]">Usługa:</span>
                  <span className="font-medium text-right">{confirmation.service_name}</span>
                </div>
                {confirmation.addons.length > 0 && (
                  <div className="flex justify-between gap-2">
                    <span className="text-[#7a626b]">Dodatki:</span>
                    <span className="text-right">
                      {confirmation.addons.map((a) => a.name).join(', ')}
                    </span>
                  </div>
                )}
                <div className="flex justify-between gap-2 pt-2 border-t border-[#f2dce2]">
                  <span className="text-[#7a626b]">
                    Czas: {formatDuration(confirmation.total_duration_min)}
                  </span>
                  <span className="font-bold">{confirmation.total_price_pln} zł</span>
                </div>
              </div>

              <div className="pt-2 space-y-2.5">
                <a
                  href={`/api/public/bookings/${confirmation.cancel_token}/calendar.ics`}
                  className="w-full py-3 px-4 rounded-xl bg-[#c94f7c] text-white font-semibold text-sm flex items-center justify-center gap-2 hover:bg-[#b53e6a]"
                >
                  <Download className="w-4 h-4" />
                  Dodaj do kalendarza (iPhone / Android)
                </a>

                <a
                  href={buildGoogleCalendarHref({
                    title: `${confirmation.studio_name}: ${confirmation.service_name}`,
                    date: confirmation.date,
                    startMin: confirmation.start_min,
                    endMin: confirmation.end_min,
                    details: `Usługa: ${confirmation.service_name} (${confirmation.total_price_pln} zł)`,
                    location: confirmation.studio_address,
                  })}
                  target="_blank"
                  rel="noreferrer"
                  className="w-full py-2.5 px-4 rounded-xl bg-[#fdf0f4] text-[#9b2f58] font-semibold text-sm flex items-center justify-center gap-2 hover:bg-[#f9e1e9]"
                >
                  <ExternalLink className="w-4 h-4" />
                  Dodaj do Google Calendar
                </a>

                <div className="grid grid-cols-2 gap-2 pt-1">
                  <button
                    type="button"
                    onClick={copyManageLink}
                    className="py-2.5 px-3 rounded-xl border border-[#ebd6de] text-xs font-semibold text-[#5c434d] flex items-center justify-center gap-1.5 hover:bg-[#fdf7f9]"
                  >
                    <Copy className="w-3.5 h-3.5" />
                    {copiedLink ? 'Skopiowano!' : 'Kopiuj link wizyty'}
                  </button>
                  <button
                    type="button"
                    onClick={() => onNavigate(`/wizyta/${confirmation.cancel_token}`)}
                    className="py-2.5 px-3 rounded-xl border border-[#ebd6de] text-xs font-semibold text-[#5c434d] hover:bg-[#fdf7f9]"
                  >
                    Szczegóły / Odwołaj
                  </button>
                </div>
              </div>
            </div>

            <button
              type="button"
              onClick={resetBooking}
              className="w-full py-3 rounded-xl text-sm font-semibold text-[#9d6c7d] hover:text-[#c94f7c]"
            >
              Zarezerwuj kolejną wizytę
            </button>
          </div>
        )}
      </main>

      {/* Dolny pasek akcji (sticky) */}
      {step < 4 && (
        <div className="fixed bottom-0 inset-x-0 bg-white/95 backdrop-blur-md border-t border-[#f0dde3] safe-bottom z-20">
          <div className="max-w-lg mx-auto px-4 pt-3 flex items-center justify-between gap-3">
            {step === 1 && (
              <>
                <div>
                  {selectedService ? (
                    <>
                      <div className="text-base font-bold text-[#2b1f24]">{totalPrice} zł</div>
                      <div className="text-xs text-[#7a626b]">
                        {formatDuration(totalDuration)}
                        {selectedAddons.length > 0 ? ` · +${selectedAddons.length} dod.` : ''}
                      </div>
                    </>
                  ) : (
                    <div className="text-xs text-[#8d747e]">Wybierz usługę z listy powyżej</div>
                  )}
                </div>
                <button
                  type="button"
                  disabled={!selectedService}
                  onClick={() => {
                    setStep(2);
                    window.scrollTo({ top: 0, behavior: 'smooth' });
                  }}
                  className="px-5 py-3 rounded-xl bg-[#c94f7c] text-white text-sm font-bold disabled:opacity-40 hover:bg-[#b53e6a] transition"
                >
                  Wybierz termin →
                </button>
              </>
            )}

            {step === 2 && (
              <>
                <button
                  type="button"
                  onClick={() => setStep(1)}
                  className="px-4 py-3 rounded-xl border border-[#ebd6de] text-sm font-semibold text-[#5c434d]"
                >
                  ← Wstecz
                </button>
                <button
                  type="button"
                  disabled={!selectedDate || !selectedSlot}
                  onClick={() => {
                    setStep(3);
                    window.scrollTo({ top: 0, behavior: 'smooth' });
                  }}
                  className="flex-1 py-3 rounded-xl bg-[#c94f7c] text-white text-sm font-bold disabled:opacity-40 hover:bg-[#b53e6a] transition"
                >
                  {selectedSlot ? `Dalej (${selectedSlot.label}) →` : 'Wybierz godzinę'}
                </button>
              </>
            )}

            {step === 3 && (
              <>
                <button
                  type="button"
                  onClick={() => setStep(2)}
                  className="px-4 py-3 rounded-xl border border-[#ebd6de] text-sm font-semibold text-[#5c434d]"
                >
                  ← Wstecz
                </button>
                <button
                  type="submit"
                  form="booking-form"
                  disabled={submitting}
                  className="flex-1 py-3 rounded-xl bg-[#c94f7c] text-white text-sm font-bold disabled:opacity-50 hover:bg-[#b53e6a] transition"
                >
                  {submitting ? 'Rezerwuję...' : `Zarezerwuj (${totalPrice} zł)`}
                </button>
              </>
            )}
          </div>
        </div>
      )}

      {lightboxItem && (
        <div
          role="dialog"
          aria-modal="true"
          onClick={() => setLightboxItem(null)}
          className="fixed inset-0 z-50 bg-black/85 backdrop-blur-xs flex flex-col items-center justify-center p-4 gap-3"
        >
          <button
            type="button"
            onClick={() => setLightboxItem(null)}
            aria-label="Zamknij podgląd"
            className="absolute top-4 right-4 p-2 rounded-full bg-white/15 text-white hover:bg-white/25"
          >
            <X className="w-5 h-5" />
          </button>
          <img
            src={lightboxItem.url}
            alt={lightboxItem.title}
            onClick={(e) => e.stopPropagation()}
            className="max-h-[75vh] max-w-full rounded-2xl object-contain shadow-2xl"
          />
          <div
            onClick={(e) => e.stopPropagation()}
            className="text-center text-white max-w-md px-2 space-y-1"
          >
            <div className="text-base font-bold">{lightboxItem.title}</div>
            {lightboxItem.subtitle && (
              <div className="text-xs text-white/80 leading-relaxed">{lightboxItem.subtitle}</div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
