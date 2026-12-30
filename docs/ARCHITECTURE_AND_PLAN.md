# Architektura, Plan i Kontekst Projektu — „Coś na pazurach”

Ten dokument zbiera pełny kontekst biznesowy, decyzje architektoniczne, opis algorytmu terminarza oraz checklistę wdrożenia i rozwoju — tak, aby w dowolnej kolejnej sesji (na WSL, RPi lub z innym narzędziem) można było od razu kontynuować pracę bez tracenia kontekstu.

---

## 1. Kontekst biznesowy i założenia

- **Nazwa studia:** **Coś na pazurach** (jednoosobowe studio stylizacji paznokci).
- **Skala:** ok. **30 stałych klientek**, każda rezerwuje wizytę ~1 raz w miesiącu (~30–60 wizyt miesięcznie).
- **Kanał dystrybucji:** link wrzucany na grupie / w bio na **Instagramie** → kluczowe jest błyskawiczne działanie w wbudowanej przeglądarce Instagrama (*Instagram WebView*) oraz brak zakładania kont przez klientki.
- **Cel kosztowy:** **0 zł/mies.** za infrastrukturę i powiadomienia (opcjonalnie własna domena `.pl` np. `cosnapazurach.pl` w OVHcloud: ~20,50 zł brutto 1. rok / ~72,56 zł odnowienie vs **Booksy Biz: 178,35 zł brutto/mies. = 2 140 zł/rok**).
- **Ograniczenia sieciowe:** brak możliwości otwierania portów na routerze w domu → wdrożenie w chmurze **Cloudflare Workers + Cloudflare D1 (SQLite)** (działa 24/7, darmowy HTTPS, nie usypia się).

### Zatwierdzone decyzje produktowe
1. **Usługi główne + dodatki:** klientka wybiera 1 usługę główną (np. *Manicure hybrydowy 75 min / 110 zł*) oraz opcjonalne dodatki (np. *French +20 min / +25 zł*, *Ściągnięcie po innej stylistce +15 min / +20 zł*). System automatycznie sumuje czas i cenę.
2. **Dane klientki przy rezerwacji:** **Imię i Telefon wymagane**, **E-mail opcjonalny** (dla chętnych na potwierdzenie oraz automatyczne przypomnienie 24h przed wizytą).
3. **Odwołanie wizyty online:** unikalny link `/wizyta/:token`, domyślnie do **24 godzin** przed wizytą (konfigurowalne w `/admin`).
4. **Powiadomienia (0 zł):**
   - E-mail do klientki (potwierdzenie + przypomnienie 24h przed wizytą przez Cron): **Resend** (z własną domeną `wizyty@cosnapazurach.pl`) lub **Brevo** (działa też bez domeny, np. z Gmaila).
   - **Generator wiadomości do skopiowania (0 zł):** przy każdej wizycie w `/admin` gotowy szablon (Przypomnienie / Potwierdzenie / Pytanie o potwierdzenie) z przyciskiem **„Kopiuj wiadomość”** do schowka, widocznym numerem telefonu do wysłania (z przyciskiem „Kopiuj nr”), linkiem WhatsApp oraz znacznikiem „Przypomniano ✓”.
   - Dodanie do kalendarza klientki: plik `.ics` (`/api/public/bookings/:token/calendar.ics`) + link Google Calendar.

---

## 2. Architektura techniczna

```mermaid
flowchart LR
    IG["Klientka z Instagrama (mobile)"] -->|HTTPS| Worker["Cloudflare Worker (Hono API + React SPA/PWA)"]
    Admin["Stylistka (/admin PWA)"] -->|HTTPS + HttpOnly Cookie| Worker
    Worker --> D1["Cloudflare D1 (SQLite)"]
    Cron["Cloudflare Cron (co 30 min)"] --> Worker
    Worker -->|"Potwierdzenie + 24h przed"| Email["Resend / Brevo API (0 zł)"]
    Worker -->|"Nowa wizyta / Odwołanie / Plan dnia"| TG["Telegram Bot API (0 zł)"]
    Admin -->|"1 klik (0 zł)"| Phone["SMS / WhatsApp z telefonu stylistki"]
```

### Stos technologiczny
- **Runtime / Hosting:** Cloudflare Workers z Static Assets (`wrangler.jsonc`, `run_worker_first: true`) + Cron Trigger (`*/30 * * * *`).
- **Backend:** TypeScript + **Hono** + **Zod** + **Cloudflare D1** (SQLite).
- **Frontend:** React 19 + Vite 6 + Tailwind CSS v4 + `lucide-react` + PWA (`manifest.webmanifest`, `icon.svg`).
- **Testy:** Vitest (`npm test`) — testy jednostkowe algorytmu slotów, strefy `Europe/Warsaw`, `.ics` oraz pełne testy integracyjne API na prawdziwym SQLite (`node:sqlite` w `tests/d1-mock.ts`).

### Mapa plików
- `migrations/0001_initial_schema.sql` — schemat 9 tabel D1 + indeksy.
- `migrations/0002_seed_defaults.sql` — 6 usług paznokciowych, 4 dodatki, grafik Pon–Sob, ustawienia domyślne.
- `src/shared/types.ts` — wspólne typy TS dla backendu i frontendu.
- `src/worker/domain/time.ts` — strefa `Europe/Warsaw` (CET/CEST), formatowanie polskich dat, normalizacja telefonów `+48...`.
- `src/worker/domain/slots.ts` — silnik dostępnych godzin + tryb **Anti-Gap („Bez dziur”)** + detekcja kolizji.
- `src/worker/domain/ics.ts` — generator RFC 5545 `.ics` z alarmem `-PT24H`.
- `src/worker/domain/validation.ts` — schematy Zod dla publicznych i adminowych endpointów.
- `src/worker/db/queries.ts` — warstwa SQL (ustawienia, grafik, wyjątki, bloki, klientki, wizyty).
- `src/worker/services/auth.ts` — logowanie admina, HMAC-SHA256 w ciasteczku `cnp_admin_session` (30 dni).
- `src/worker/services/email.ts` — szablony HTML + integracja Resend i Brevo.
- `src/worker/services/telegram.ts` — powiadomienia stylistki + poranny plan dnia.
- `src/worker/routes/public.ts` — endpointy `/api/public/*`.
- `src/worker/routes/admin.ts` — endpointy `/api/admin/*`.
- `src/worker/index.ts` — punkt wejścia Worker (`fetch` + `scheduled` Cron).
- `src/web/src/pages/BookingPage.tsx` — 4-krokowa strona rezerwacji dla klientek.
- `src/web/src/pages/ManageBookingPage.tsx` — podgląd / `.ics` / anulowanie wizyty (`/wizyta/:token`).
- `src/web/src/pages/admin/` — panel stylistki PWA (`AdminShell`, `DayScheduleTab`, `ServicesTab`, `ClientsTab`, `ScheduleSettingsTab`).

---

## 3. Jak działa algorytm organizacji dnia „Bez dziur” (Anti-Gap)

Zaimplementowany w `src/worker/domain/slots.ts`:
1. Daty są przechowywane lokalnie (`YYYY-MM-DD`) + minuty od północy (`start_min`, `end_min`), co eliminuje błędy przesunięć strefowych przy zmianie czasu CET/CEST.
2. Każda aktywna wizyta rezerwuje przedział `[start_min, end_min + buffer_min]` (domyślnie `buffer_min = 15` na dezynfekcję/sprzątanie stanowiska). Na sam koniec zmiany dopuszczalne jest zakończenie usługi równo z końcem dnia pracy.
3. W trybie **`anti_gap`** (domyślny):
   - System wyznacza wolne luki między wizytami i przerwami (`time_blocks`).
   - Odrzuca godziny, które zostawiałyby po lewej lub prawej stronie **martwą dziurę** (`0 < gap < min_useful_gap_min`, domyślnie `< 60 min`).
   - Preferuje i dopuszcza sloty **doklejone bezpośrednio** (`leftGap === 0` lub `rightGap === 0`) do już istniejących wizyt.
   - **Bezpieczny fallback:** jeśli luka mieści wybraną usługę, ale jest niepodzielna na dwie usługi (np. 105 min dla usługi 75 min), algorytm nie ukrywa terminu, tylko proponuje skrajne pozycje (początek/koniec luki), by nie dzielić reszty na dwie mini-dziury.
4. W panelu `/admin` stylistka może przełączyć tryb na `interval_30` (co 30 min) albo `fixed` (sztywne godziny startu np. `09:00, 11:00, 13:30, 15:30`), a przy ręcznym dodawaniu wizyty ma pełną swobodę wyboru dowolnej godziny.

---

## 4. Referencja API

### Publiczne (`/api/public`)
| Metoda | Ścieżka | Opis |
| :--- | :--- | :--- |
| `GET` | `/api/health` | Status aplikacji |
| `GET` | `/api/public/bootstrap` | Dane studia, aktywne usługi, aktywne dodatki i dzisiejsza data PL |
| `GET` | `/api/public/availability?duration_min=90&from=YYYY-MM-DD&days=46` | Liczba wolnych terminów per dzień (pod kropki w kalendarzu) |
| `GET` | `/api/public/slots?date=YYYY-MM-DD&duration_min=90` | Dostępne godziny dla dnia (wg trybu Anti-Gap / 30 min / fixed) |
| `POST` | `/api/public/bookings` | Utworzenie rezerwacji (`201`, atomowe sprawdzenie kolizji → `409 Conflict`, honeypot anty-spam) |
| `GET` | `/api/public/bookings/:token` | Szczegóły wizyty oraz flagi `can_cancel` i `can_reschedule` |
| `POST` | `/api/public/bookings/:token/reschedule` | Przełożenie wizyty na nowy termin (z limitem `cancel_limit_hours`, sprawdzeniem kolizji i powiadomieniem Telegram/E-mail) |
| `POST` | `/api/public/bookings/:token/cancel` | Anulowanie wizyty (z weryfikacją limitu `cancel_limit_hours`) |
| `GET` | `/api/public/bookings/:token/calendar.ics` | Plik kalendarza `.ics` |

### Panel stylistki (`/api/admin`, wymagane ciasteczko sesji poza `me`/`login`/`logout`)
| Metoda | Ścieżka | Opis |
| :--- | :--- | :--- |
| `GET` / `POST` | `/api/admin/me`, `/login`, `/logout` | Obsługa sesji stylistki |
| `GET` | `/api/admin/day?date=YYYY-MM-DD` | Pełny pakiet dnia: okno pracy, wizyty, przerwy, 7-dniowy pasek tygodnia, statystyki dnia |
| `POST` / `PATCH` / `DELETE` | `/api/admin/appointments`, `/:id` | Ręczne dodawanie, edycja, zmiana statusu (`confirmed`/`completed`/`cancelled`/`no_show`), oznaczanie ręcznego przypomnienia |
| `POST` / `DELETE` | `/api/admin/blocks`, `/:id` | Dodawanie i usuwanie przerw w ciągu dnia |
| `GET` / `POST` / `PUT` / `DELETE` | `/api/admin/catalog`, `/services`, `/addons` | Pełny CRUD cennika paznokciowego |
| `GET` / `PATCH` | `/api/admin/clients`, `/:id` | Lista ~30 klientek, wyszukiwarka, historia wizyt, prywatne notatki stylistki |
| `GET` / `PUT` / `DELETE` | `/api/admin/schedule`, `/working-hours`, `/overrides` | Tygodniowy grafik i wyjątki (urlopy, dni wolne, niestandardowe godziny) |
| `GET` / `PUT` | `/api/admin/settings` | Konfiguracja Anti-Gap, bufora, limitu odwołań, profilu studia i szablonu SMS |
| `POST` | `/api/admin/test-telegram` | Testowa wiadomość do bota Telegram |

---

## 5. Status prac i checklista dalszych kroków

### Zrobione (MVP kompletne i zweryfikowane)
- [x] Schemat bazy D1 i startowy seed usług paznokciowych dla „Coś na pazurach”.
- [x] Backend Hono + algorytm Anti-Gap + obsługa strefy `Europe/Warsaw` + `.ics`.
- [x] Powiadomienia e-mail (Resend + Brevo), Telegram Bot oraz Cron przypomnień 24h i raportu porannego.
- [x] Frontend dla klientek (mobile-first pod Instagram) + `/wizyta/:token`.
- [x] Panel stylistki PWA (`/admin`) z osią czasu dnia, wolnymi okienkami, 1-klik SMS/WhatsApp, kartami klientek, cennikiem i grafikiem.
- [x] 12/12 testów Vitest + czysty build `vite build && tsc --noEmit` + weryfikacja E2E w lokalnym `wrangler dev`.

### Do zrobienia na produkcji (kolejne sesje)
- [x] Pierwsze wdrożenie na konto Cloudflare (`https://cos-na-pazurach.cosnapazurach.workers.dev`, baza D1 `WEUR`, migracje `0001`–`0003`, `SESSION_SECRET`).
- [ ] Ustawienie hasła `ADMIN_PASSWORD` (`npx wrangler secret put ADMIN_PASSWORD`) oraz dopasowanie realnych usług, zdjęć przykładowych, cen, czasów i godzin pracy stylistki w panelu `/admin`.
- [ ] Zakup i podpięcie własnej domeny `.pl` (np. OVHcloud → DNS Cloudflare) + opcjonalnie Resend (`wizyty@twojadomena.pl`) i reguły Rate Limiting w Cloudflare WAF.
- [ ] Dodanie sekretów `CLOUDFLARE_API_TOKEN` i `CLOUDFLARE_ACCOUNT_ID` w GitHub Actions, aby aktywować cotygodniowy backup bazy D1.

### Pomysły na przyszły rozwój (opcjonalnie)
- [x] Widok miesięcznych statystyk przychodów, liczby wizyt, czasu pracy i popularności usług w `/admin` (zakładka **Statystyki** + `GET /api/admin/stats`).
- [x] Klauzula informacyjna RODO + akceptacja zasad rezerwacji w Kroku 3 formularza.
- [x] Zdjęcia przykładowe dla poszczególnych usług i dodatków (wgrywane z telefonu z automatyczną kompresją w `/admin` + lightbox dla klientek).
- [x] Generator wiadomości z gotowymi szablonami i kopiowaniem do schowka (wraz z numerem telefonu odbiorcy) przy każdej wizycie w `/admin`.
- [x] Możliwość przełożenia terminu przez klientkę bezpośrednio na stronie `/wizyta/:token` (zamiast odwołaj + zarezerwuj ponownie).
- [x] Prosta galeria zdjęć prac lub link do wyróżnionych relacji Instagrama w nagłówku (konfigurowalne w `/admin` → Grafik i ustawienia).
- [x] Automatyczny backup bazy D1 (cotygodniowy zrzut `.sql.gz` przez `.github/workflows/d1-backup.yml` z retencją 90 dni).
