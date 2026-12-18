import { useEffect, useState } from 'react';
import { Calendar, Phone, Search, StickyNote, X } from 'lucide-react';
import type { AppointmentRow, ClientRow } from '../../../../shared/types';
import { adminApi } from '../../lib/api';
import { formatMinutes, formatPolishDate } from '../../lib/format';

export function ClientsTab() {
  const [clients, setClients] = useState<ClientRow[]>([]);
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(true);

  const [selectedClient, setSelectedClient] = useState<ClientRow | null>(null);
  const [clientHistory, setClientHistory] = useState<AppointmentRow[]>([]);
  const [notesDraft, setNotesDraft] = useState('');
  const [nameDraft, setNameDraft] = useState('');
  const [emailDraft, setEmailDraft] = useState('');
  const [saving, setSaving] = useState(false);

  const load = (q = '') => {
    setLoading(true);
    adminApi
      .clients(q)
      .then((res) => setClients(res.clients))
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    const t = setTimeout(() => load(query), 180);
    return () => clearTimeout(t);
  }, [query]);

  const openClient = async (cl: ClientRow) => {
    setSelectedClient(cl);
    setNameDraft(cl.name);
    setEmailDraft(cl.email || '');
    setNotesDraft(cl.notes || '');
    const details = await adminApi.clientDetails(cl.id);
    setSelectedClient(details.client);
    setClientHistory(details.appointments);
  };

  const handleSaveClient = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedClient) return;
    setSaving(true);
    try {
      const updated = await adminApi.updateClient(selectedClient.id, {
        name: nameDraft,
        email: emailDraft,
        notes: notesDraft,
      });
      setSelectedClient(updated);
      load(query);
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Błąd zapisu');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="relative">
        <Search className="w-4 h-4 text-[#9d6c7d] absolute left-3.5 top-1/2 -translate-y-1/2" />
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Szukaj po imieniu, telefonie lub notatce (np. uczulenie, migdał)..."
          className="w-full pl-10 pr-4 py-2.5 rounded-2xl bg-white border border-[#f0dde3] text-sm focus:outline-none focus:border-[#c94f7c]"
        />
      </div>

      {loading ? (
        <div className="text-center py-8 text-sm text-[#8d747e]">Ładuję bazę klientek...</div>
      ) : clients.length === 0 ? (
        <div className="bg-white rounded-2xl border border-[#f0dde3] p-6 text-center text-sm text-[#8d747e]">
          Brak klientek. Pojawią się automatycznie po pierwszej rezerwacji!
        </div>
      ) : (
        <div className="space-y-2">
          {clients.map((cl) => (
            <button
              key={cl.id}
              type="button"
              onClick={() => openClient(cl)}
              className="w-full text-left bg-white rounded-2xl border border-[#f0dde3] p-4 hover:border-[#dfb8c6] transition space-y-1.5"
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="font-bold text-sm text-[#2b1f24] flex items-center gap-2">
                    {cl.name}
                    {cl.no_show_count > 0 && (
                      <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-amber-100 text-amber-800">
                        No-show: {cl.no_show_count}
                      </span>
                    )}
                  </div>
                  <div className="text-xs text-[#7a626b] flex items-center gap-1.5 mt-0.5">
                    <Phone className="w-3 h-3" />
                    {cl.phone}
                  </div>
                </div>
                <div className="text-right text-xs text-[#8d747e]">
                  <div className="font-semibold text-[#b33c69]">
                    {cl.appointment_count ?? 0} wizyt
                  </div>
                  {cl.last_visit_date && (
                    <div className="text-[11px]">ost. {cl.last_visit_date}</div>
                  )}
                </div>
              </div>
              {cl.notes && (
                <div className="text-xs text-amber-900 bg-amber-50 rounded-xl px-2.5 py-1.5 flex items-start gap-1.5">
                  <StickyNote className="w-3.5 h-3.5 mt-0.5 shrink-0" />
                  <span className="line-clamp-2">{cl.notes}</span>
                </div>
              )}
            </button>
          ))}
        </div>
      )}

      {/* Karta klientki */}
      {selectedClient && (
        <div className="fixed inset-0 z-50 bg-black/40 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="bg-white w-full sm:max-w-md max-h-[90vh] overflow-y-auto rounded-t-3xl sm:rounded-3xl p-5 space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-base font-bold text-[#2b1f24]">{selectedClient.name}</h3>
                <a
                  href={`tel:${selectedClient.phone}`}
                  className="text-xs font-semibold text-[#c94f7c]"
                >
                  {selectedClient.phone}
                </a>
              </div>
              <button
                type="button"
                onClick={() => setSelectedClient(null)}
                className="p-1.5 rounded-lg hover:bg-slate-100"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveClient} className="space-y-3">
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-xs font-semibold text-[#5c434d] mb-1">Imię</label>
                  <input
                    type="text"
                    required
                    value={nameDraft}
                    onChange={(e) => setNameDraft(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-[#e6d0d8] text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#5c434d] mb-1">E-mail</label>
                  <input
                    type="email"
                    value={emailDraft}
                    onChange={(e) => setEmailDraft(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-[#e6d0d8] text-sm"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#5c434d] mb-1">
                  Prywatne notatki stylistki (widoczne przy każdej jej wizycie)
                </label>
                <textarea
                  rows={3}
                  value={notesDraft}
                  onChange={(e) => setNotesDraft(e.target.value)}
                  placeholder="np. baza proteinowa, kształt krótki migdał, uczulenie na HEMA, lubi mleczne beże"
                  className="w-full px-3 py-2 rounded-xl border border-[#e6d0d8] text-sm"
                />
              </div>

              <button
                type="submit"
                disabled={saving}
                className="w-full py-2.5 rounded-xl bg-[#c94f7c] text-white text-sm font-bold disabled:opacity-50"
              >
                {saving ? 'Zapisuję...' : 'Zapisz kartę klientki'}
              </button>
            </form>

            <div className="pt-2 border-t border-[#f5e7ec] space-y-2">
              <h4 className="text-xs font-bold uppercase tracking-wider text-[#9d6c7d]">
                Historia wizyt ({clientHistory.length})
              </h4>
              {clientHistory.length === 0 ? (
                <p className="text-xs text-[#8d747e]">Brak wizyt.</p>
              ) : (
                <div className="space-y-1.5">
                  {clientHistory.map((a) => (
                    <div
                      key={a.id}
                      className="text-xs bg-[#fdf7f9] rounded-xl p-2.5 flex items-center justify-between gap-2"
                    >
                      <div>
                        <div className="font-semibold text-[#2b1f24] flex items-center gap-1.5">
                          <Calendar className="w-3.5 h-3.5 text-[#c94f7c]" />
                          {formatPolishDate(a.date)}, {formatMinutes(a.start_min)}
                        </div>
                        <div className="text-[#6d505b] mt-0.5">{a.service_name_snapshot}</div>
                      </div>
                      <div className="text-right shrink-0">
                        <div className="font-bold">{a.total_price_pln} zł</div>
                        <div className="text-[10px] uppercase text-[#8d747e]">{a.status}</div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
