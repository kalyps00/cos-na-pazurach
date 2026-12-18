# Coś na pazurach — Mini-Booksy (0 zł/mies.)

Lekka, mobilna aplikacja do zapisów online i organizacji terminarza dnia dla jednoosobowego studia stylizacji paznokci **„Coś na pazurach”**, działająca w darmowej chmurze **Cloudflare Workers + Cloudflare D1 (SQLite)**.

## Najważniejsze funkcje
- **Strona zapisów pod Instagram (`/`)**: błyskawiczne ładowanie w przeglądarce Instagrama, wybór usługi głównej + dodatków (sumowanie czasu i ceny), kalendarz z zielonymi kropkami wolnych dni, opcjonalny e-mail, pobranie `.ics` / Google Calendar oraz link do odwołania (`/wizyta/:token`).
- **Inteligentny terminarz „Bez dziur” (Anti-Gap)**: dokleja rezerwacje do już zajętych wizyt i blokuje bezużyteczne 15–45-minutowe luki (w panelu można też przełączyć na tryb co 30 min lub sztywne sloty).
- **Panel stylistki PWA (`/admin`)**: oś czasu dnia z podświetlonymi wolnymi okienkami, 1-klik przypomnienia przez **SMS** i **WhatsApp** (0 zł, z telefonu stylistki), baza klientek z prywatnymi notatkami (np. uczulenia, ulubiona baza, kształt), ręczne wpisywanie wizyt i blokowanie przerw.
- **Automatyczne powiadomienia (0 zł)**:
  - **Telegram** — natychmiastowe powiadomienie o nowej wizycie / odwołaniu + poranny plan dnia.
  - **E-mail (Resend lub Brevo)** — potwierdzenie po zapisie + automatyczne przypomnienie 24h przed wizytą (Cloudflare Cron co 30 min).

---

## 1. Uruchomienie lokalne (do testów)

```bash
cd /home/kamil/cos-na-pazurach
cp .dev.vars.example .dev.vars
# (opcjonalnie zmień ADMIN_PASSWORD w .dev.vars — domyślne w dev to admin1234)

npm run db:migrate:local
npm run dev
```

Otwórz w przeglądarce:
- Strona zapisów dla klientek: `http://127.0.0.1:8787/`
- Panel stylistki: `http://127.0.0.1:8787/admin`

Testy automatyczne:
```bash
npm test
npm run build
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
   Skopiuj zwrócone `database_id` i wklej je w pliku `wrangler.jsonc` (zamiast `00000000-0000-0000-0000-000000000000`).
4. Uruchom migracje na bazie produkcyjnej:
   ```bash
   npm run db:migrate:remote
   ```
5. Ustaw sekrety (hasło do panelu i klucz sesji):
   ```bash
   npx wrangler secret put ADMIN_PASSWORD
   npx wrangler secret put SESSION_SECRET
   ```
6. Wdróż aplikację:
   ```bash
   npm run deploy
   ```
   Po ok. 15 sekundach dostaniesz działający link HTTPS `https://cos-na-pazurach.<twoje-konto>.workers.dev` — gotowy do wrzucenia na grupę na Instagramie!

---

## 3. Powiadomienia Telegram dla stylistki (2 minuty, 0 zł)

1. W Telegramie napisz do `@BotFather` → wyślij `/newbot` → nazwij bota (np. `Coś na pazurach Bot`) → skopiuj otrzymany **token**.
2. Napisz dowolną wiadomość do swojego nowego bota (żeby mógł do Ciebie pisać), a swoje **Chat ID** sprawdź pisząc do `@userinfobot`.
3. Zapisz sekrety w Cloudflare:
   ```bash
   npx wrangler secret put TELEGRAM_BOT_TOKEN
   npx wrangler secret put TELEGRAM_CHAT_ID
   ```
4. Wejdź w `/admin` → zakładka **Grafik** → kliknij **„Wyślij testową wiadomość na Telegram”**.

---

## 4. Podpięcie własnej domeny `cosnapazurach.pl` + e-mail `wizyty@cosnapazurach.pl` (opcjonalnie)

1. Kup domenę `.pl` (najbardziej opłacalne odnowienie: **OVHcloud** ~20,50 zł brutto 1. rok / ~73 zł kolejne lata).
2. W panelu Cloudflare kliknij **Add a domain** (plan Free) → przepisz 2 podane serwery DNS (nameservery) w panelu OVH.
3. W Cloudflare: **Workers & Pages → cos-na-pazurach → Settings → Domains & Routes → Add → Custom domain** → wpisz `cosnapazurach.pl` (SSL włączy się sam).
4. Zapisz adres publiczny:
   ```bash
   npx wrangler secret put PUBLIC_URL
   # wpisz: https://cosnapazurach.pl
   ```
5. **Darmowe e-maile do klientek (3 000/mies. za 0 zł przez Resend):**
   - Załóż darmowe konto na [resend.com](https://resend.com) → **Domains → Add Domain** (`cosnapazurach.pl`) → kliknij automatyczną konfigurację DNS w Cloudflare.
   - Wygeneruj klucz API i zapisz:
     ```bash
     npx wrangler secret put RESEND_API_KEY
     npx wrangler secret put SENDER_EMAIL
     # wpisz: wizyty@cosnapazurach.pl
     ```
   *(Jeśli nie kupujesz domeny `.pl`, załóż darmowe konto na [brevo.com](https://brevo.com), zweryfikuj swojego Gmaila jako nadawcę i ustaw `BREVO_API_KEY` oraz `SENDER_EMAIL`.)*
6. **Odbieranie odpowiedzi klientek (0 zł):**
   - W Cloudflare → **Email → Email Routing** → utwórz przekierowanie `wizyty@cosnapazurach.pl` → Twój prywatny Gmail.

---

## 5. Instalacja panelu na telefonie stylistki (PWA)
- **iPhone (Safari):** otwórz `https://cosnapazurach.pl/admin` → ikona **Udostępnij** → **Do ekranu początkowego**.
- **Android (Chrome):** otwórz `/admin` → menu `⋮` → **Dodaj do ekranu głównego / Zainstaluj aplikację**.
