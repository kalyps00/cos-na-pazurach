import { describe, expect, it } from 'vitest';
import { createApp, runScheduledTasks } from '../src/worker/index';
import type { Env } from '../src/worker/types';
import { addDays, getDayOfWeek, getNowInWarsaw, warsawDateTimeToUtcDate } from '../src/worker/domain/time';
import { createTestD1Database } from './d1-mock';

function createTestEnv(): Env {
  return {
    DB: createTestD1Database(),
    ADMIN_PASSWORD: 'super-secret-nails-password',
    SESSION_SECRET: 'test-session-secret-key-at-least-32-chars',
    PUBLIC_URL: 'https://cosnapazurach.pl',
  };
}

/** Znajduje najbliższy roboczy dzień co najmniej `minDaysAhead` dni od dziś (Pon–Pt) */
function findUpcomingWeekday(minDaysAhead = 5): string {
  const today = getNowInWarsaw().date;
  for (let i = minDaysAhead; i < minDaysAhead + 10; i++) {
    const candidate = addDays(today, i);
    const dow = getDayOfWeek(candidate);
    if (dow >= 1 && dow <= 5) return candidate;
  }
  return addDays(today, minDaysAhead);
}

describe('Testy integracyjne API — Coś na pazurach', () => {
  it('zwraca katalog usług paznokciowych w /api/public/bootstrap', async () => {
    const app = createApp();
    const env = createTestEnv();

    const res = await app.request('http://localhost/api/public/bootstrap', {}, env);
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      studio: { studio_name: string };
      services: unknown[];
      addons: unknown[];
    };

    expect(body.studio.studio_name).toBe('Coś na pazurach');
    expect(body.services.length).toBe(6);
    expect(body.addons.length).toBe(4);
  });

  it('tworzy rezerwację z dodatkami, chroni przed podwójną rezerwacją (409) i obsługuje .ics + odwołanie', async () => {
    const app = createApp();
    const env = createTestEnv();
    const targetDate = findUpcomingWeekday(5);

    // 1. Pobierz dostępne sloty dla Hybrydy (75 min) + French (20 min) = 95 min
    const slotsRes = await app.request(
      `http://localhost/api/public/slots?date=${targetDate}&duration_min=95`,
      {},
      env,
    );
    expect(slotsRes.status).toBe(200);
    const slotsBody = (await slotsRes.json()) as {
      slots: Array<{ start_min: number; label: string }>;
    };
    expect(slotsBody.slots.length).toBeGreaterThan(0);
    const firstSlot = slotsBody.slots[0];

    // 2. Zarezerwuj termin (bez e-maila — opcjonalny!)
    const createRes = await app.request(
      'http://localhost/api/public/bookings',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          service_id: 1, // Manicure hybrydowy: 75 min, 110 zł
          addon_ids: [2], // French: +20 min, +25 zł
          date: targetDate,
          start_min: firstSlot.start_min,
          client_name: 'Ania Testowa',
          client_phone: '600 111 222',
          client_email: '',
          client_note: 'Mleczny french',
        }),
      },
      env,
    );
    expect(createRes.status).toBe(201);
    const booking = (await createRes.json()) as {
      total_duration_min: number;
      total_price_pln: number;
      client_phone: string;
      cancel_token: string;
      can_cancel: boolean;
    };
    expect(booking.total_duration_min).toBe(95);
    expect(booking.total_price_pln).toBe(135);
    expect(booking.client_phone).toBe('+48600111222');
    expect(booking.can_cancel).toBe(true);

    // 3. Próba podwójnej rezerwacji tego samego terminu -> 409 Conflict
    const dupRes = await app.request(
      'http://localhost/api/public/bookings',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          service_id: 1,
          addon_ids: [],
          date: targetDate,
          start_min: firstSlot.start_min,
          client_name: 'Druga Klientka',
          client_phone: '600 333 444',
        }),
      },
      env,
    );
    expect(dupRes.status).toBe(409);

    // 4. Pobierz plik kalendarza .ics
    const icsRes = await app.request(
      `http://localhost/api/public/bookings/${booking.cancel_token}/calendar.ics`,
      {},
      env,
    );
    expect(icsRes.status).toBe(200);
    expect(icsRes.headers.get('content-type')).toContain('text/calendar');
    const icsText = await icsRes.text();
    expect(icsText).toContain('Coś na pazurach: Manicure hybrydowy');

    // 5. Odwołaj wizytę przez token -> termin wraca do wolnych
    const cancelRes = await app.request(
      `http://localhost/api/public/bookings/${booking.cancel_token}/cancel`,
      { method: 'POST' },
      env,
    );
    expect(cancelRes.status).toBe(200);

    const slotsAfterCancel = (await (
      await app.request(
        `http://localhost/api/public/slots?date=${targetDate}&duration_min=95`,
        {},
        env,
      )
    ).json()) as { slots: Array<{ start_min: number }> };
    expect(slotsAfterCancel.slots.some((s) => s.start_min === firstSlot.start_min)).toBe(true);
  });

  it('chroni panel /api/admin/* i pozwala stylistce zarządzać dniem, blokami i kartą klientki', async () => {
    const app = createApp();
    const env = createTestEnv();
    const targetDate = findUpcomingWeekday(6);

    // Brak dostępu bez logowania
    const unauth = await app.request(`http://localhost/api/admin/day?date=${targetDate}`, {}, env);
    expect(unauth.status).toBe(401);

    // Złe hasło -> 401
    const badLogin = await app.request(
      'http://localhost/api/admin/login',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password: 'wrong-password' }),
      },
      env,
    );
    expect(badLogin.status).toBe(401);

    // Poprawne logowanie -> ciasteczko sesji
    const loginRes = await app.request(
      'http://localhost/api/admin/login',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password: env.ADMIN_PASSWORD }),
      },
      env,
    );
    expect(loginRes.status).toBe(200);
    const setCookieHeader = loginRes.headers.get('set-cookie') || '';
    const cookiePair = setCookieHeader.split(';')[0];
    expect(cookiePair).toContain('cnp_admin_session=');

    const authHeaders = {
      'Content-Type': 'application/json',
      Cookie: cookiePair,
    };

    // Ręczne wpisanie wizyty przez stylistkę
    const addRes = await app.request(
      'http://localhost/api/admin/appointments',
      {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({
          service_id: 2,
          addon_ids: [3],
          date: targetDate,
          start_min: 540, // 09:00
          client_name: 'Kasia Stała',
          client_phone: '501 202 303',
          stylist_note: 'Z Instagrama',
        }),
      },
      env,
    );
    expect(addRes.status).toBe(201);
    const createdAppt = (await addRes.json()) as { id: number; client_id: number };

    // Dodanie przerwy obiadowej
    const blockRes = await app.request(
      'http://localhost/api/admin/blocks',
      {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({
          date: targetDate,
          start_min: 780,
          end_min: 810,
          reason: 'Obiad',
        }),
      },
      env,
    );
    expect(blockRes.status).toBe(201);

    // Oznaczenie wizyty jako no_show -> podbija licznik u klientki
    const patchRes = await app.request(
      `http://localhost/api/admin/appointments/${createdAppt.id}`,
      {
        method: 'PATCH',
        headers: authHeaders,
        body: JSON.stringify({ status: 'no_show', mark_manual_reminder_sent: true }),
      },
      env,
    );
    expect(patchRes.status).toBe(200);

    // Aktualizacja notatek na karcie klientki
    const clientPatch = await app.request(
      `http://localhost/api/admin/clients/${createdAppt.client_id}`,
      {
        method: 'PATCH',
        headers: authHeaders,
        body: JSON.stringify({ notes: 'Uczulenie na HEMA, lubi krótki migdał' }),
      },
      env,
    );
    expect(clientPatch.status).toBe(200);
    const updatedClient = (await clientPatch.json()) as { notes: string; no_show_count: number };
    expect(updatedClient.no_show_count).toBe(1);
    expect(updatedClient.notes).toContain('HEMA');

    // Podgląd dnia zwraca wizytę, przerwę i statystyki
    const dayRes = await app.request(
      `http://localhost/api/admin/day?date=${targetDate}`,
      { headers: { Cookie: cookiePair } },
      env,
    );
    expect(dayRes.status).toBe(200);
    const dayBody = (await dayRes.json()) as {
      appointments: unknown[];
      blocks: unknown[];
    };
    expect(dayBody.appointments.length).toBe(1);
    expect(dayBody.blocks.length).toBe(1);

    // Zapis i odczyt linku do wyróżnionych relacji IG oraz galerii zdjęć
    const settRes = await app.request(
      'http://localhost/api/admin/settings',
      {
        method: 'PUT',
        headers: authHeaders,
        body: JSON.stringify({
          instagram_highlights_url: 'https://www.instagram.com/stories/highlights/123456789/',
          gallery_urls: [
            'https://example.com/nails-1.jpg',
            'https://example.com/nails-2.jpg',
          ],
        }),
      },
      env,
    );
    expect(settRes.status).toBe(200);

    const bootstrapRes = await app.request('http://localhost/api/public/bootstrap', {}, env);
    expect(bootstrapRes.status).toBe(200);
    const bootstrapBody = (await bootstrapRes.json()) as {
      studio: { instagram_highlights_url: string; gallery_urls: string[] };
    };
    expect(bootstrapBody.studio.instagram_highlights_url).toBe(
      'https://www.instagram.com/stories/highlights/123456789/',
    );
    expect(bootstrapBody.studio.gallery_urls).toEqual([
      'https://example.com/nails-1.jpg',
      'https://example.com/nails-2.jpg',
    ]);

    // Dodanie zdjęcia przykładowego do usługi i dodatku
    const sampleDataUrl =
      'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQH/wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAACf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AVN//2Q==';
    const svcRes = await app.request(
      'http://localhost/api/admin/services/1',
      {
        method: 'PUT',
        headers: authHeaders,
        body: JSON.stringify({
          name: 'Manicure hybrydowy (krótkie)',
          description: 'Naturalna krótka płytka',
          category: 'Hybryda',
          duration_min: 75,
          price_pln: 110,
          image_url: sampleDataUrl,
          sort_order: 10,
          active: true,
        }),
      },
      env,
    );
    expect(svcRes.status).toBe(200);
    const updatedSvc = (await svcRes.json()) as { image_url: string };
    expect(updatedSvc.image_url).toBe(sampleDataUrl);

    // Miesięczne statystyki w /api/admin/stats
    const statsMonth = targetDate.slice(0, 7);
    const statsRes = await app.request(
      `http://localhost/api/admin/stats?month=${statsMonth}`,
      { headers: { Cookie: cookiePair } },
      env,
    );
    expect(statsRes.status).toBe(200);
    const statsBody = (await statsRes.json()) as {
      month: string;
      summary: { no_show_count: number };
    };
    expect(statsBody.month).toBe(statsMonth);
    expect(statsBody.summary.no_show_count).toBe(1);
  });

  it('pozwala klientce przełożyć wizytę przez /api/public/bookings/:token/reschedule', async () => {
    const app = createApp();
    const env = createTestEnv();
    const dateA = findUpcomingWeekday(7);
    const dateB = findUpcomingWeekday(10);

    const slotsA = (await (
      await app.request(`http://localhost/api/public/slots?date=${dateA}&duration_min=75`, {}, env)
    ).json()) as { slots: Array<{ start_min: number }> };
    const slotA = slotsA.slots[0];

    const createRes = await app.request(
      'http://localhost/api/public/bookings',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          service_id: 1,
          addon_ids: [],
          date: dateA,
          start_min: slotA.start_min,
          client_name: 'Maja Zmienna',
          client_phone: '600 555 777',
          client_email: '',
        }),
      },
      env,
    );
    expect(createRes.status).toBe(201);
    const created = (await createRes.json()) as {
      cancel_token: string;
      can_reschedule: boolean;
      date: string;
      start_min: number;
    };
    expect(created.can_reschedule).toBe(true);

    // Próba przełożenia na dokładnie ten sam termin -> 400
    const sameRes = await app.request(
      `http://localhost/api/public/bookings/${created.cancel_token}/reschedule`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ date: dateA, start_min: slotA.start_min }),
      },
      env,
    );
    expect(sameRes.status).toBe(400);

    // Pobierz wolne sloty na inny dzień z exclude_token
    const slotsB = (await (
      await app.request(
        `http://localhost/api/public/slots?date=${dateB}&duration_min=75&exclude_token=${created.cancel_token}`,
        {},
        env,
      )
    ).json()) as { slots: Array<{ start_min: number }> };
    expect(slotsB.slots.length).toBeGreaterThan(0);
    const slotB = slotsB.slots[0];

    // Przełożenie na nowy dzień -> 200
    const rescheduleRes = await app.request(
      `http://localhost/api/public/bookings/${created.cancel_token}/reschedule`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ date: dateB, start_min: slotB.start_min }),
      },
      env,
    );
    expect(rescheduleRes.status).toBe(200);
    const updated = (await rescheduleRes.json()) as {
      date: string;
      start_min: number;
      cancel_token: string;
    };
    expect(updated.date).toBe(dateB);
    expect(updated.start_min).toBe(slotB.start_min);
    expect(updated.cancel_token).toBe(created.cancel_token);

    // Stary termin wrócił do wolnych
    const slotsAAfter = (await (
      await app.request(`http://localhost/api/public/slots?date=${dateA}&duration_min=75`, {}, env)
    ).json()) as { slots: Array<{ start_min: number }> };
    expect(slotsAAfter.slots.some((s) => s.start_min === slotA.start_min)).toBe(true);

    // Klientka dorzuca kilka zdjęć inspo później przez /api/public/bookings/:token/inspo
    const inspoRes = await app.request(
      `http://localhost/api/public/bookings/${created.cancel_token}/inspo`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          inspo_images: [
            'https://example.com/inspo-nails-1.jpg',
            'https://example.com/inspo-nails-2.jpg',
          ],
        }),
      },
      env,
    );
    expect(inspoRes.status).toBe(200);
    const bookingWithInspo = (await (
      await app.request(`http://localhost/api/public/bookings/${created.cancel_token}`, {}, env)
    ).json()) as { inspo_images: string[] };
    expect(bookingWithInspo.inspo_images).toEqual([
      'https://example.com/inspo-nails-1.jpg',
      'https://example.com/inspo-nails-2.jpg',
    ]);

    // Cron po 3+ dniach od wizyty automatycznie kasuje zdjęcia inspo
    const fourDaysAfter = warsawDateTimeToUtcDate(addDays(dateB, 4), 720);
    const cronRes = await runScheduledTasks(env, fourDaysAfter);
    expect(cronRes.inspoCleaned).toBe(1);

    const bookingAfterCleanup = (await (
      await app.request(`http://localhost/api/public/bookings/${created.cancel_token}`, {}, env)
    ).json()) as { inspo_images: string[] };
    expect(bookingAfterCleanup.inspo_images).toEqual([]);
  });
});
