import { z } from 'zod';
import { isValidDateStr, isValidPhone } from './time';

export const dateSchema = z
  .string()
  .refine(isValidDateStr, 'Nieprawidłowa data (oczekiwany format RRRR-MM-DD)');

export const phoneSchema = z
  .string()
  .trim()
  .min(9, 'Podaj poprawny numer telefonu (9 cyfr)')
  .refine(isValidPhone, 'Nieprawidłowy format numeru telefonu');

export const optionalEmailSchema = z
  .string()
  .trim()
  .refine(
    (v) => v === '' || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v),
    'Nieprawidłowy adres e-mail',
  )
  .default('');

export const optionalImageUrlSchema = z
  .string()
  .trim()
  .max(260_000, 'Zdjęcie jest zbyt duże (maks. ~180 KB po kompresji)')
  .refine(
    (v) =>
      v === '' ||
      /^https?:\/\/.+/i.test(v) ||
      v.startsWith('/') ||
      /^data:image\/(jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=]+$/i.test(v),
    'Podaj poprawny link (https://...) lub wgraj zdjęcie (JPG/PNG/WebP)',
  )
  .default('');

export const createPublicBookingSchema = z.object({
  service_id: z.number().int().positive(),
  addon_ids: z.array(z.number().int().positive()).max(10).default([]),
  date: dateSchema,
  start_min: z.number().int().min(0).max(1425),
  client_name: z.string().trim().min(2, 'Podaj swoje imię').max(80),
  client_phone: phoneSchema,
  client_email: optionalEmailSchema.optional().default(''),
  client_note: z.string().trim().max(400).optional().default(''),
  inspo_image_url: optionalImageUrlSchema.optional().default(''),
  inspo_images: z
    .array(optionalImageUrlSchema.refine((v) => v !== '', 'Pusty adres zdjęcia'))
    .max(4, 'Możesz dodać maksymalnie 4 zdjęcia inspo')
    .optional(),
  /** Pole pułapka na boty — musi być puste */
  website: z.string().max(0).optional().default(''),
});

export const updateBookingInspoSchema = z.object({
  inspo_image_url: optionalImageUrlSchema.optional(),
  inspo_images: z
    .array(optionalImageUrlSchema.refine((v) => v !== '', 'Pusty adres zdjęcia'))
    .max(4, 'Możesz dodać maksymalnie 4 zdjęcia inspo')
    .optional(),
});

export const reschedulePublicBookingSchema = z.object({
  date: dateSchema,
  start_min: z.number().int().min(0).max(1425),
});

export const adminLoginSchema = z.object({
  password: z.string().min(1, 'Podaj hasło'),
});

export const serviceUpsertSchema = z.object({
  name: z.string().trim().min(2).max(100),
  description: z.string().trim().max(300).default(''),
  category: z.string().trim().min(1).max(50).default('Stylizacja'),
  duration_min: z.number().int().min(15).max(480),
  price_pln: z.number().int().min(0).max(10000),
  image_url: optionalImageUrlSchema,
  sort_order: z.number().int().min(0).max(9999).default(50),
  active: z.boolean().default(true),
});

export const addonUpsertSchema = z.object({
  name: z.string().trim().min(2).max(100),
  description: z.string().trim().max(300).default(''),
  duration_min: z.number().int().min(0).max(240),
  price_pln: z.number().int().min(0).max(5000),
  image_url: optionalImageUrlSchema,
  sort_order: z.number().int().min(0).max(9999).default(50),
  active: z.boolean().default(true),
});

export const workingHoursUpdateSchema = z.array(
  z
    .object({
      day_of_week: z.number().int().min(0).max(6),
      is_working: z.boolean(),
      start_min: z.number().int().min(0).max(1440),
      end_min: z.number().int().min(0).max(1440),
    })
    .refine((d) => !d.is_working || d.end_min > d.start_min, {
      message: 'Godzina zakończenia musi być późniejsza niż rozpoczęcia',
    }),
);

export const dayOverrideUpsertSchema = z
  .object({
    date: dateSchema,
    is_working: z.boolean(),
    start_min: z.number().int().min(0).max(1440).nullable().optional(),
    end_min: z.number().int().min(0).max(1440).nullable().optional(),
    note: z.string().trim().max(120).default(''),
  })
  .refine(
    (d) =>
      !d.is_working ||
      (typeof d.start_min === 'number' &&
        typeof d.end_min === 'number' &&
        d.end_min > d.start_min),
    {
      message: 'Dla dnia roboczego podaj poprawne godziny otwarcia i zamknięcia',
    },
  );

export const timeBlockCreateSchema = z
  .object({
    date: dateSchema,
    start_min: z.number().int().min(0).max(1440),
    end_min: z.number().int().min(0).max(1440),
    reason: z.string().trim().min(1).max(100).default('Przerwa'),
  })
  .refine((b) => b.end_min > b.start_min, {
    message: 'Koniec blokady musi być późniejszy niż początek',
  });

export const adminCreateAppointmentSchema = z.object({
  service_id: z.number().int().positive().nullable().optional(),
  custom_service_name: z.string().trim().max(100).optional(),
  addon_ids: z.array(z.number().int().positive()).max(10).default([]),
  date: dateSchema,
  start_min: z.number().int().min(0).max(1425),
  duration_min: z.number().int().min(15).max(480).optional(),
  price_pln: z.number().int().min(0).max(10000).optional(),
  client_name: z.string().trim().min(2).max(80),
  client_phone: phoneSchema,
  client_email: optionalEmailSchema.optional().default(''),
  client_note: z.string().trim().max(400).optional().default(''),
  stylist_note: z.string().trim().max(400).optional().default(''),
  force_overlap: z.boolean().optional().default(false),
});

export const adminUpdateAppointmentSchema = z.object({
  date: dateSchema.optional(),
  start_min: z.number().int().min(0).max(1425).optional(),
  total_duration_min: z.number().int().min(15).max(480).optional(),
  buffer_min: z.number().int().min(0).max(120).optional(),
  total_price_pln: z.number().int().min(0).max(10000).optional(),
  service_name_snapshot: z.string().trim().min(2).max(120).optional(),
  status: z.enum(['confirmed', 'completed', 'cancelled', 'no_show']).optional(),
  client_note: z.string().trim().max(400).optional(),
  stylist_note: z.string().trim().max(400).optional(),
  mark_manual_reminder_sent: z.boolean().optional(),
});

export const clientUpdateSchema = z.object({
  name: z.string().trim().min(2).max(80).optional(),
  email: optionalEmailSchema.optional(),
  notes: z.string().trim().max(1000).optional(),
});

export const settingsUpdateSchema = z.object({
  studio_name: z.string().trim().min(2).max(80).optional(),
  studio_subtitle: z.string().trim().max(120).optional(),
  studio_address: z.string().trim().max(160).optional(),
  studio_phone: z.string().trim().max(30).optional(),
  instagram_handle: z.string().trim().max(60).optional(),
  instagram_highlights_url: z
    .string()
    .trim()
    .max(300)
    .refine(
      (v) => v === '' || /^https?:\/\/.+/i.test(v),
      'Link do relacji musi zaczynać się od http:// lub https://',
    )
    .optional(),
  gallery_urls: z
    .array(
      z
        .string()
        .trim()
        .max(400)
        .refine(
          (v) => /^https?:\/\/.+/i.test(v) || v.startsWith('/'),
          'Adres zdjęcia musi zaczynać się od https:// lub /',
        ),
    )
    .max(8)
    .optional(),
  welcome_message: z.string().trim().max(400).optional(),
  buffer_min: z.number().int().min(0).max(60).optional(),
  slot_mode: z.enum(['anti_gap', 'interval_30', 'fixed']).optional(),
  fixed_slots: z.array(z.string().regex(/^\d{2}:\d{2}$/)).max(16).optional(),
  min_useful_gap_min: z.number().int().min(15).max(180).optional(),
  min_lead_hours: z.number().int().min(0).max(72).optional(),
  max_advance_days: z.number().int().min(7).max(180).optional(),
  cancel_limit_hours: z.number().int().min(0).max(168).optional(),
  daily_brief_hour: z.number().int().min(5).max(12).optional(),
  daily_brief_enabled: z.boolean().optional(),
  sms_template: z.string().trim().min(10).max(500).optional(),
});
