# Coś na pazurach — Mini-Booksy (0 zł/mies.)

Lekka, mobilna aplikacja do zapisów online i organizacji terminarza dnia dla jednoosobowego studia stylizacji paznokci **„Coś na pazurach”** (~30 stałych klientek), działająca za **0 zł/mies.** w darmowej chmurze **Cloudflare Workers + Cloudflare D1 (SQLite)** — bez otwierania portów i bez własnego serwera.

> 📘 **Pełna dokumentacja techniczna, architektura, mapa API, opis algorytmu Anti-Gap i checklista dalszych prac:** [docs/ARCHITECTURE_AND_PLAN.md](docs/ARCHITECTURE_AND_PLAN.md)

---

## Dlaczego własna aplikacja zamiast Booksy?

| Rozwiązanie | Koszt miesięczny | Koszt za 2 lata |
| :--- | :--- | :--- |
| **Booksy Biz (1 osoba)** | 178,35 zł brutto *(145 zł netto)* | **4 280 zł** *(+ ew. 45% Boost)* |
| **Coś na pazurach + domena `.pl` (OVH)** | ~1,70 zł (1. rok) / ~6 zł (od 2. roku) | **~93 zł** *(~98% taniej)* |
| **Coś na pazurach (`*.workers.dev`)** | **0 zł** | **0 zł** |

---

## Najważniejsze funkcje
- **Strona zapisów pod Instagram (`/`)**: błyskawiczne ładowanie w przeglądarce Instagrama, wybór usługi głównej + dodatków (automatyczne sumowanie czasu i ceny), kalendarz z zielonymi kropkami wolnych dni, **opcjonalny e-mail**, plik `.ics` + Google Calendar oraz link do odwołania (`/wizyta/:token`).
- **Inteligentny terminarz „Bez dziur” (Anti-Gap)**: dokleja rezerwacje do już zajętych wizyt (z buforem na dezynfekcję) i blokuje bezużyteczne 15–45-minutowe luki. W panelu można też przełączyć na tryb co 30 min lub sztywne godziny startu.
- **Panel stylistki PWA (`/admin`)**: oś czasu dnia z podświetlonymi wolnymi okienkami (`+ Wizyta`, `+ Przerwa`), 1-klik przypomnienia przez **SMS** i **WhatsApp** (0 zł, z telefonu stylistki), baza klientek z prywatnymi notatkami (uczulenia, ulubiona baza, kształt), ręczne wpisywanie wizyt i blokowanie przerw/urlopów.
- **Automatyczne darmowe powiadomienia (0 zł)**:
  - **Telegram** — natychmiastowy alert o nowej wizycie / odwołaniu + poranny plan dnia.
  - **E-mail (Resend lub Brevo)** — potwierdzenie po zapisie + przypomnienie 24h przed wizytą (Cloudflare Cron co 30 min).

---

## Stos technologiczny i skrócona struktura

- **Backend:** Cloudflare Workers + Hono + Zod + Cloudflare D1 (SQLite) + Cron (`*/30 * * * *`)
- **Frontend:** React 19 + Vite 6 + Tailwind CSS v4 + `lucide-react` + PWA
- **Testy:** Vitest (12 testów: Anti-Gap, strefa `Europe/Warsaw` CET/CEST, `.ics`, integracja API na `node:sqlite`)

```text
cos-na-pazurach/
├── docs/ARCHITECTURE_AND_PLAN.md  # Pełna dokumentacja, API, algorytm Anti-Gap i roadmapa
├── migrations/                    # Migracje SQL D1 + startowe usługi paznokciowe
├── src/shared/types.ts            # Wspólne typy TS (backend + frontend)
├── src/worker/                    # API Hono, algorytm slotów, auth, e-mail, Telegram, Cron
├── src/web/                       # Frontend React + PWA (/ , /wizyta/:token , /admin)
├── tests/                         # Testy jednostkowe i integracyjne Vitest
└── wrangler.jsonc                 # Konfiguracja Cloudflare Workers, D1, Assets i Cron
```

---

## 1. Uruchomienie lokalne (WSL / Linux / macOS)

Wymagany **Node.js 20+** (zalecany 22 LTS).

```bash
git clone https://github.com/kalyps00/cos-na-pazurach.git
cd cos-na-pazurach
cp .dev.vars.example .dev.vars
# (zmień ADMIN_PASSWORD w .dev.vars według uznania)

npm install
npm run db:migrate:local
npm run dev
```

Otwórz w przeglądarce:
- **Strona zapisów (klientki):** `http://localhost:8787/`
- **Panel stylistki:** `http://localhost:8787/admin` *(hasło z `.dev.vars`, bez `.dev.vars` domyślnie `admin1234`)*

### Przydatne komendy deweloperskie
```bash
npm test              # Uruchamia testy jednostkowe i integracyjne (Vitest)
npm run build         # Buduje frontend (Vite) i sprawdza typy TypeScript (tsc --noEmit)
npm run dev:web       # Sam serwer dev Vite z HMR (port 5173, proxy /api -> 8787)
```

---

## 2. Wdrożenie produkcyjne na Cloudflare (0 zł/mies., bez otwierania portów)

1. Załóż darmowe konto na [dash.cloudflare.com](https://dash.cloudflare.com).
2. Zaloguj CLI:
   ```bash
   npx wrangler login
   ```
3. Utwórz bazę danych D1 w chmurze:
   ```bash
   npx wrangler d1 create cos-na-pazurach-db
   ```
   Skopiuj zwrócone `database_id` i wklej je w `wrangler.jsonc` (zamiast `00000000-0000-0000-0000-000000000000`).
4. Uruchom migracje na bazie produkcyjnej:
   ```bash
   npm run db:migrate:remote
   ```
5. Ustaw sekrety (hasło do `/admin` i losowy klucz sesji min. 32 znaki):
   ```bash
   npx wrangler secret put ADMIN_PASSWORD
   npx wrangler secret put SESSION_SECRET
   ```
6. Wdróż aplikację:
   ```bash
   npm run deploy
   ```
   Po ok. 15 sekundach dostaniesz gotowy link HTTPS `https://cos-na-pazurach.<twoje-konto>.workers.dev` do wrzucenia na grupę na Instagramie.

---

## 3. Powiadomienia Telegram dla stylistki (2 minuty, 0 zł)

1. W Telegramie napisz do `@BotFather` → `/newbot` → nazwij bota (np. `Coś na pazurach Bot`) → skopiuj **token**.
2. Wyślij dowolną wiadomość do nowego bota, a swoje **Chat ID** sprawdź u `@userinfobot`.
3. Zapisz sekrety:
   ```bash
   npx wrangler secret put TELEGRAM_BOT_TOKEN
   npx wrangler secret put TELEGRAM_CHAT_ID
   ```
4. W `/admin` → zakładka **Grafik** → kliknij **„Wyślij testową wiadomość na Telegram”**.

---

## 4. Podpięcie własnej domeny `cosnapazurach.pl` + e-mail `wizyty@cosnapazurach.pl` (opcjonalnie)

1. Kup domenę `.pl` (najbardziej opłacalne odnowienie: **OVHcloud** ~20,50 zł brutto 1. rok / ~72,56 zł odnowienie).
2. W panelu Cloudflare dodaj domenę (plan Free) → przepisz 2 podane serwery DNS (nameservery) w panelu OVH.
3. W Cloudflare: **Workers & Pages → cos-na-pazurach → Settings → Domains & Routes → Add → Custom domain** → `cosnapazurach.pl` (darmowy SSL aktywuje się sam).
4. Zapisz publiczny adres:
   ```bash
   npx wrangler secret put PUBLIC_URL
   # wpisz: https://cosnapazurach.pl
   ```
5. **Darmowe e-maile do klientek (0 zł):**
   - **Z własną domeną (zalecane):** darmowe konto na [resend.com](https://resend.com) (3 000 maili/mies.) → **Domains → Add Domain** (`cosnapazurach.pl`) → ustaw:
     ```bash
     npx wrangler secret put RESEND_API_KEY
     npx wrangler secret put SENDER_EMAIL
     # wpisz: wizyty@cosnapazurach.pl
     ```
   - **Bez własnej domeny:** darmowe konto na [brevo.com](https://brevo.com) (300 maili/dzień) → zweryfikuj swój adres Gmail jako nadawcę → ustaw `BREVO_API_KEY` i `SENDER_EMAIL`.
6. **Odbieranie odpowiedzi klientek (0 zł):**
   - W Cloudflare → **Email → Email Routing** → przekierowanie `wizyty@cosnapazurach.pl` → Twój prywatny Gmail.

---

## 5. Instalacja panelu na telefonie stylistki (PWA)
- **iPhone (Safari):** otwórz `/admin` → **Udostępnij** → **Do ekranu początkowego**.
- **Android (Chrome):** otwórz `/admin` → menu `⋮` → **Dodaj do ekranu głównego / Zainstaluj aplikację**.
