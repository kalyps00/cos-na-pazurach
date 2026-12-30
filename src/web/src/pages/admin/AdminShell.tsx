import { useEffect, useState } from 'react';
import {
  BarChart3,
  CalendarDays,
  ExternalLink,
  Lock,
  LogOut,
  Settings,
  Sparkles,
  Users,
} from 'lucide-react';
import { adminApi } from '../../lib/api';
import { ClientsTab } from './ClientsTab';
import { DayScheduleTab } from './DayScheduleTab';
import { ScheduleSettingsTab } from './ScheduleSettingsTab';
import { ServicesTab } from './ServicesTab';
import { StatsTab } from './StatsTab';

type AdminTab = 'day' | 'services' | 'clients' | 'stats' | 'settings';

export function AdminShell({
  onNavigate,
}: {
  onNavigate: (path: string) => void;
}) {
  const [checking, setChecking] = useState(true);
  const [authenticated, setAuthenticated] = useState(false);
  const [password, setPassword] = useState('');
  const [loginError, setLoginError] = useState<string | null>(null);
  const [loggingIn, setLoggingIn] = useState(false);
  const [tab, setTab] = useState<AdminTab>('day');

  const initialDate =
    typeof window !== 'undefined'
      ? new URLSearchParams(window.location.search).get('date') || undefined
      : undefined;

  useEffect(() => {
    adminApi
      .me()
      .then((res) => setAuthenticated(res.authenticated))
      .catch(() => setAuthenticated(false))
      .finally(() => setChecking(false));
  }, []);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoggingIn(true);
    setLoginError(null);
    try {
      await adminApi.login(password);
      setAuthenticated(true);
      setPassword('');
    } catch (err) {
      setLoginError(err instanceof Error ? err.message : 'Błędne hasło');
    } finally {
      setLoggingIn(false);
    }
  };

  const handleLogout = async () => {
    await adminApi.logout();
    setAuthenticated(false);
  };

  if (checking) {
    return (
      <div className="min-h-screen flex items-center justify-center p-6 text-sm text-[#8d747e]">
        Sprawdzam sesję...
      </div>
    );
  }

  if (!authenticated) {
    return (
      <div className="min-h-screen flex items-center justify-center p-4">
        <div className="max-w-sm w-full bg-white rounded-3xl border border-[#f0dde3] p-6 space-y-5 shadow-xs">
          <div className="text-center space-y-2">
            <div className="w-12 h-12 rounded-2xl bg-[#fdf0f4] text-[#c94f7c] flex items-center justify-center mx-auto">
              <Lock className="w-6 h-6" />
            </div>
            <h1 className="text-xl font-bold text-[#2b1f24]">Coś na pazurach</h1>
            <p className="text-xs text-[#7a626b]">Panel stylistki — logowanie do terminarza</p>
          </div>

          {loginError && (
            <div className="bg-rose-50 border border-rose-200 text-rose-800 rounded-xl p-3 text-xs">
              {loginError}
            </div>
          )}

          <form onSubmit={handleLogin} className="space-y-3">
            <div>
              <label className="block text-xs font-semibold text-[#5c434d] mb-1">
                Hasło do panelu
              </label>
              <input
                type="password"
                required
                autoFocus
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Wpisz hasło..."
                className="w-full px-3.5 py-2.5 rounded-xl border border-[#e6d0d8] text-sm focus:outline-none focus:border-[#c94f7c]"
              />
            </div>
            <button
              type="submit"
              disabled={loggingIn}
              className="w-full py-3 rounded-xl bg-[#c94f7c] text-white text-sm font-bold disabled:opacity-50"
            >
              {loggingIn ? 'Loguję...' : 'Zaloguj się'}
            </button>
          </form>

          <button
            type="button"
            onClick={() => onNavigate('/')}
            className="w-full text-center text-xs font-semibold text-[#9d6c7d] hover:text-[#c94f7c]"
          >
            ← Przejdź do strony zapisów dla klientek
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen pb-24">
      <header className="bg-white border-b border-[#f0dde3] sticky top-0 z-20">
        <div className="max-w-lg mx-auto px-4 py-3 flex items-center justify-between gap-2">
          <div>
            <div className="text-sm font-extrabold text-[#b33c69] leading-tight">
              Coś na pazurach
            </div>
            <div className="text-[11px] text-[#8d747e]">Panel stylistki</div>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => onNavigate('/')}
              className="px-2.5 py-1.5 rounded-lg bg-[#fdf0f4] text-[#9b2f58] text-xs font-semibold inline-flex items-center gap-1"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              Podgląd
            </button>
            <button
              type="button"
              onClick={handleLogout}
              className="p-2 rounded-lg text-[#7a626b] hover:bg-slate-100"
              title="Wyloguj"
              aria-label="Wyloguj"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </div>
      </header>

      <main className="max-w-lg mx-auto px-4 pt-4">
        {tab === 'day' && <DayScheduleTab initialDate={initialDate} />}
        {tab === 'services' && <ServicesTab />}
        {tab === 'clients' && <ClientsTab />}
        {tab === 'stats' && <StatsTab />}
        {tab === 'settings' && <ScheduleSettingsTab />}
      </main>

      {/* Dolna nawigacja mobilna PWA */}
      <nav className="fixed bottom-0 inset-x-0 bg-white/95 backdrop-blur-md border-t border-[#f0dde3] safe-bottom z-20">
        <div className="max-w-lg mx-auto grid grid-cols-5 px-1 pt-2">
          {[
            { id: 'day' as AdminTab, label: 'Terminarz', icon: CalendarDays },
            { id: 'services' as AdminTab, label: 'Usługi', icon: Sparkles },
            { id: 'clients' as AdminTab, label: 'Klientki', icon: Users },
            { id: 'stats' as AdminTab, label: 'Statystyki', icon: BarChart3 },
            { id: 'settings' as AdminTab, label: 'Grafik', icon: Settings },
          ].map((item) => {
            const Icon = item.icon;
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setTab(item.id);
                  window.scrollTo({ top: 0, behavior: 'smooth' });
                }}
                className={`flex flex-col items-center gap-1 py-1.5 rounded-xl transition ${
                  active ? 'text-[#c94f7c] font-bold' : 'text-[#8d747e]'
                }`}
              >
                <Icon className="w-5 h-5" />
                <span className="text-[11px]">{item.label}</span>
              </button>
            );
          })}
        </div>
      </nav>
    </div>
  );
}
