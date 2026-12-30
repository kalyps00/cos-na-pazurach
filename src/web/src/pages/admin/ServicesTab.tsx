import { useEffect, useState } from 'react';
import { Clock, Edit3, ImagePlus, Plus, Trash2, X } from 'lucide-react';
import type { AddonItem, ServiceItem } from '../../../../shared/types';
import { adminApi } from '../../lib/api';
import { formatDuration } from '../../lib/format';
import { compressImageFile } from '../../lib/image';

export function ServicesTab() {
  const [services, setServices] = useState<ServiceItem[]>([]);
  const [addons, setAddons] = useState<AddonItem[]>([]);
  const [loading, setLoading] = useState(true);

  const [modalMode, setModalMode] = useState<'service' | 'addon' | null>(null);
  const [editId, setEditId] = useState<number | null>(null);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [category, setCategory] = useState('Hybryda');
  const [durationMin, setDurationMin] = useState(75);
  const [pricePln, setPricePln] = useState(110);
  const [imageUrl, setImageUrl] = useState('');
  const [compressingImg, setCompressingImg] = useState(false);
  const [sortOrder, setSortOrder] = useState(50);
  const [active, setActive] = useState(true);
  const [saving, setSaving] = useState(false);

  const load = () => {
    setLoading(true);
    adminApi
      .catalog()
      .then((res) => {
        setServices(res.services);
        setAddons(res.addons);
      })
      .finally(() => setLoading(false));
  };

  useEffect(load, []);

  const openServiceModal = (svc?: ServiceItem) => {
    setModalMode('service');
    setEditId(svc?.id ?? null);
    setName(svc?.name ?? '');
    setDescription(svc?.description ?? '');
    setCategory(svc?.category ?? 'Hybryda');
    setDurationMin(svc?.duration_min ?? 75);
    setPricePln(svc?.price_pln ?? 110);
    setImageUrl(svc?.image_url ?? '');
    setSortOrder(svc?.sort_order ?? 50);
    setActive(svc ? svc.active === 1 : true);
  };

  const openAddonModal = (addon?: AddonItem) => {
    setModalMode('addon');
    setEditId(addon?.id ?? null);
    setName(addon?.name ?? '');
    setDescription(addon?.description ?? '');
    setDurationMin(addon?.duration_min ?? 15);
    setPricePln(addon?.price_pln ?? 20);
    setImageUrl(addon?.image_url ?? '');
    setSortOrder(addon?.sort_order ?? 50);
    setActive(addon ? addon.active === 1 : true);
  };

  const handleImageFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setCompressingImg(true);
    try {
      const compressed = await compressImageFile(file);
      setImageUrl(compressed);
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Nie udało się wgrać zdjęcia');
    } finally {
      setCompressingImg(false);
      e.target.value = '';
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      if (modalMode === 'service') {
        const payload = {
          name,
          description,
          category,
          duration_min: durationMin,
          price_pln: pricePln,
          image_url: imageUrl,
          sort_order: sortOrder,
          active,
        };
        if (editId) {
          await adminApi.updateService(editId, payload);
        } else {
          await adminApi.createService(payload);
        }
      } else if (modalMode === 'addon') {
        const payload = {
          name,
          description,
          duration_min: durationMin,
          price_pln: pricePln,
          image_url: imageUrl,
          sort_order: sortOrder,
          active,
        };
        if (editId) {
          await adminApi.updateAddon(editId, payload);
        } else {
          await adminApi.createAddon(payload);
        }
      }
      setModalMode(null);
      load();
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Błąd podczas zapisu');
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return <div className="text-center py-8 text-sm text-[#8d747e]">Ładuję cennik...</div>;
  }

  return (
    <div className="space-y-6">
      {/* Usługi główne */}
      <section className="space-y-2.5">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-base font-bold text-[#2b1f24]">Usługi główne</h2>
            <p className="text-xs text-[#8d747e]">Widoczne na stronie zapisów dla klientek</p>
          </div>
          <button
            type="button"
            onClick={() => openServiceModal()}
            className="px-3 py-2 rounded-xl bg-[#c94f7c] text-white text-xs font-bold inline-flex items-center gap-1"
          >
            <Plus className="w-4 h-4" />
            Dodaj usługę
          </button>
        </div>

        <div className="space-y-2">
          {services.map((s) => (
            <div
              key={s.id}
              className={`bg-white rounded-2xl border border-[#f0dde3] p-4 flex items-center justify-between gap-3 ${
                s.active === 0 ? 'opacity-55' : ''
              }`}
            >
              <div className="flex items-center gap-3 min-w-0">
                {s.image_url && (
                  <img
                    src={s.image_url}
                    alt={s.name}
                    className="w-12 h-12 rounded-xl object-cover border border-[#f0dde3] shrink-0"
                  />
                )}
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded-full bg-[#fdf0f4] text-[#b33c69]">
                      {s.category}
                    </span>
                    {s.active === 0 && (
                      <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-slate-100 text-slate-500">
                        Ukryta
                      </span>
                    )}
                  </div>
                  <div className="font-bold text-sm text-[#2b1f24] mt-1">{s.name}</div>
                  <div className="text-xs text-[#7a626b] mt-0.5 flex items-center gap-2">
                    <span className="inline-flex items-center gap-1">
                      <Clock className="w-3 h-3" />
                      {formatDuration(s.duration_min)}
                    </span>
                    <span>·</span>
                    <span className="font-bold text-[#b33c69]">{s.price_pln} zł</span>
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => openServiceModal(s)}
                  className="p-2 rounded-xl hover:bg-[#fdf2f5] text-[#5c434d]"
                >
                  <Edit3 className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    if (window.confirm(`Usunąć usługę „${s.name}”?`)) {
                      await adminApi.deleteService(s.id);
                      load();
                    }
                  }}
                  className="p-2 rounded-xl hover:bg-rose-50 text-rose-600"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Dodatki */}
      <section className="space-y-2.5">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-base font-bold text-[#2b1f24]">Dodatki do usług</h2>
            <p className="text-xs text-[#8d747e]">
              Doliczają czas i cenę do wybranej usługi głównej
            </p>
          </div>
          <button
            type="button"
            onClick={() => openAddonModal()}
            className="px-3 py-2 rounded-xl bg-[#fdf0f4] text-[#9b2f58] text-xs font-bold inline-flex items-center gap-1"
          >
            <Plus className="w-4 h-4" />
            Dodaj dodatek
          </button>
        </div>

        <div className="space-y-2">
          {addons.map((a) => (
            <div
              key={a.id}
              className={`bg-white rounded-2xl border border-[#f0dde3] p-3.5 flex items-center justify-between gap-3 ${
                a.active === 0 ? 'opacity-55' : ''
              }`}
            >
              <div className="flex items-center gap-3 min-w-0">
                {a.image_url && (
                  <img
                    src={a.image_url}
                    alt={a.name}
                    className="w-10 h-10 rounded-xl object-cover border border-[#f0dde3] shrink-0"
                  />
                )}
                <div className="min-w-0">
                  <div className="font-semibold text-sm text-[#2b1f24]">{a.name}</div>
                  <div className="text-xs text-[#7a626b]">
                    +{a.duration_min} min · +{a.price_pln} zł
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => openAddonModal(a)}
                  className="p-2 rounded-xl hover:bg-[#fdf2f5] text-[#5c434d]"
                >
                  <Edit3 className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    if (window.confirm(`Usunąć dodatek „${a.name}”?`)) {
                      await adminApi.deleteAddon(a.id);
                      load();
                    }
                  }}
                  className="p-2 rounded-xl hover:bg-rose-50 text-rose-600"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Modal usługi / dodatku */}
      {modalMode && (
        <div className="fixed inset-0 z-50 bg-black/40 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4">
          <form
            onSubmit={handleSave}
            className="bg-white w-full sm:max-w-md rounded-t-3xl sm:rounded-3xl p-5 space-y-3.5"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-[#2b1f24]">
                {editId ? 'Edytuj' : 'Nowy'}{' '}
                {modalMode === 'service' ? 'element cennika' : 'dodatek'}
              </h3>
              <button
                type="button"
                onClick={() => setModalMode(null)}
                className="p-1.5 rounded-lg hover:bg-slate-100"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#5c434d] mb-1">Nazwa *</label>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-[#e6d0d8] text-sm"
              />
            </div>

            {modalMode === 'service' && (
              <div>
                <label className="block text-xs font-semibold text-[#5c434d] mb-1">
                  Kategoria
                </label>
                <input
                  type="text"
                  required
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                  placeholder="np. Hybryda / Żel / Pielęgnacja"
                  className="w-full px-3 py-2 rounded-xl border border-[#e6d0d8] text-sm"
                />
              </div>
            )}

            <div>
              <label className="block text-xs font-semibold text-[#5c434d] mb-1">
                Krótki opis (opcjonalnie)
              </label>
              <textarea
                rows={2}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-[#e6d0d8] text-sm"
              />
            </div>

            <div className="grid grid-cols-3 gap-2">
              <div>
                <label className="block text-xs font-semibold text-[#5c434d] mb-1">
                  Czas (min)
                </label>
                <input
                  type="number"
                  min={modalMode === 'service' ? 15 : 0}
                  max={480}
                  step={5}
                  value={durationMin}
                  onChange={(e) => setDurationMin(Number(e.target.value))}
                  className="w-full px-3 py-2 rounded-xl border border-[#e6d0d8] text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#5c434d] mb-1">Cena (zł)</label>
                <input
                  type="number"
                  min={0}
                  value={pricePln}
                  onChange={(e) => setPricePln(Number(e.target.value))}
                  className="w-full px-3 py-2 rounded-xl border border-[#e6d0d8] text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#5c434d] mb-1">Kolejność</label>
                <input
                  type="number"
                  min={0}
                  value={sortOrder}
                  onChange={(e) => setSortOrder(Number(e.target.value))}
                  className="w-full px-3 py-2 rounded-xl border border-[#e6d0d8] text-sm"
                />
              </div>
            </div>

            <div className="space-y-2">
              <label className="block text-xs font-semibold text-[#5c434d]">
                Zdjęcie przykładowe (np. długie / krótkie / french / migdał)
              </label>

              <div className="flex items-center gap-3">
                {imageUrl ? (
                  <img
                    src={imageUrl}
                    alt="Podgląd usługi"
                    className="w-16 h-16 rounded-xl object-cover border border-[#e6d0d8] shrink-0"
                  />
                ) : (
                  <div className="w-16 h-16 rounded-xl border border-dashed border-[#dfc4ce] bg-[#fdf7f9] flex items-center justify-center text-[#b897a4] shrink-0">
                    <ImagePlus className="w-5 h-5" />
                  </div>
                )}

                <div className="flex-1 space-y-1.5">
                  <div className="flex flex-wrap gap-1.5">
                    <label className="px-3 py-1.5 rounded-xl bg-[#fdf0f4] text-[#9b2f58] text-xs font-bold cursor-pointer inline-flex items-center gap-1 hover:bg-[#f9e1ea]">
                      <ImagePlus className="w-3.5 h-3.5" />
                      {compressingImg ? 'Przetwarzam...' : 'Wybierz z telefonu / dysku'}
                      <input
                        type="file"
                        accept="image/*"
                        disabled={compressingImg}
                        onChange={handleImageFileChange}
                        className="hidden"
                      />
                    </label>
                    {imageUrl && (
                      <button
                        type="button"
                        onClick={() => setImageUrl('')}
                        className="px-2.5 py-1.5 rounded-xl border border-rose-200 text-rose-700 text-xs font-semibold"
                      >
                        Usuń
                      </button>
                    )}
                  </div>
                  <input
                    type="text"
                    value={imageUrl.startsWith('data:') ? '' : imageUrl}
                    onChange={(e) => setImageUrl(e.target.value)}
                    placeholder={
                      imageUrl.startsWith('data:')
                        ? 'Wgrano zdjęcie z pliku (skompresowane)'
                        : 'lub wklej link https://...'
                    }
                    className="w-full px-2.5 py-1.5 rounded-lg border border-[#e6d0d8] text-xs"
                  />
                </div>
              </div>
            </div>

            <label className="flex items-center gap-2 text-xs text-[#5c434d]">
              <input
                type="checkbox"
                checked={active}
                onChange={(e) => setActive(e.target.checked)}
              />
              Widoczne dla klientek na stronie zapisów
            </label>

            <button
              type="submit"
              disabled={saving}
              className="w-full py-3 rounded-xl bg-[#c94f7c] text-white text-sm font-bold disabled:opacity-50"
            >
              {saving ? 'Zapisuję...' : 'Zapisz'}
            </button>
          </form>
        </div>
      )}
    </div>
  );
}
