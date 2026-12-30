import type {
  AddonItem,
  AppointmentRow,
  BookingConfirmation,
  ClientRow,
  DayAvailabilitySummary,
  DayOverrideRow,
  PublicStudioInfo,
  ServiceItem,
  SlotOption,
  StudioSettings,
  TimeBlockRow,
  WorkingHourRow,
} from '../../../shared/types';

export class ApiError extends Error {
  status: number;
  data?: unknown;
  constructor(message: string, status: number, data?: unknown) {
    super(message);
    this.status = status;
    this.data = data;
  }
}

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    ...init,
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
      ...(init?.headers || {}),
    },
  });
  const text = await res.text();
  let json: Record<string, unknown> | undefined;
  try {
    json = text ? JSON.parse(text) : undefined;
  } catch {
    json = undefined;
  }
  if (!res.ok) {
    const msg =
      (json && typeof json.error === 'string' && json.error) ||
      `Błąd serwera (${res.status})`;
    throw new ApiError(msg, res.status, json);
  }
  return json as T;
}

export const publicApi = {
  bootstrap: () =>
    request<{
      studio: PublicStudioInfo;
      services: ServiceItem[];
      addons: AddonItem[];
      today: string;
    }>('/api/public/bootstrap'),

  availability: (durationMin: number, from: string, days = 46, excludeToken?: string) =>
    request<{
      from: string;
      to: string;
      duration_min: number;
      days: DayAvailabilitySummary[];
    }>(
      `/api/public/availability?duration_min=${durationMin}&from=${encodeURIComponent(
        from,
      )}&days=${days}${excludeToken ? `&exclude_token=${encodeURIComponent(excludeToken)}` : ''}`,
    ),

  slots: (date: string, durationMin: number, excludeToken?: string) =>
    request<{
      date: string;
      is_working: boolean;
      note?: string;
      slot_mode: string;
      slots: SlotOption[];
    }>(
      `/api/public/slots?date=${encodeURIComponent(date)}&duration_min=${durationMin}${
        excludeToken ? `&exclude_token=${encodeURIComponent(excludeToken)}` : ''
      }`,
    ),

  createBooking: (payload: {
    service_id: number;
    addon_ids: number[];
    date: string;
    start_min: number;
    client_name: string;
    client_phone: string;
    client_email: string;
    client_note: string;
    inspo_images?: string[];
    website?: string;
  }) =>
    request<BookingConfirmation>('/api/public/bookings', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  getBooking: (token: string) =>
    request<BookingConfirmation>(`/api/public/bookings/${encodeURIComponent(token)}`),

  cancelBooking: (token: string) =>
    request<{ ok: boolean; status: string }>(
      `/api/public/bookings/${encodeURIComponent(token)}/cancel`,
      { method: 'POST' },
    ),

  rescheduleBooking: (token: string, payload: { date: string; start_min: number }) =>
    request<BookingConfirmation>(
      `/api/public/bookings/${encodeURIComponent(token)}/reschedule`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
    ),

  updateBookingInspo: (token: string, inspoImages: string[]) =>
    request<{ ok: boolean; inspo_image_url: string; inspo_images: string[] }>(
      `/api/public/bookings/${encodeURIComponent(token)}/inspo`,
      {
        method: 'POST',
        body: JSON.stringify({ inspo_images: inspoImages }),
      },
    ),
};

export interface AdminStatsResponse {
  month: string;
  summary: {
    active_count: number;
    completed_count: number;
    confirmed_count: number;
    cancelled_count: number;
    no_show_count: number;
    total_revenue_pln: number;
    completed_revenue_pln: number;
    total_minutes: number;
    unique_clients: number;
  };
  top_services: Array<{ name: string; count: number; revenue_pln: number }>;
  daily: Array<{ date: string; count: number; revenue_pln: number }>;
}

export interface AdminDayResponse {
  date: string;
  today: string;
  window: { isWorking: boolean; startMin: number; endMin: number; note?: string };
  override: DayOverrideRow | null;
  appointments: AppointmentRow[];
  blocks: TimeBlockRow[];
  week_days: Array<{ date: string; count: number; is_working: boolean }>;
  sms_template: string;
  buffer_min: number;
  stats: {
    active_count: number;
    total_minutes: number;
    total_revenue_pln: number;
  };
}

export const adminApi = {
  me: () => request<{ authenticated: boolean }>('/api/admin/me'),
  login: (password: string) =>
    request<{ ok: boolean }>('/api/admin/login', {
      method: 'POST',
      body: JSON.stringify({ password }),
    }),
  logout: () => request<{ ok: boolean }>('/api/admin/logout', { method: 'POST' }),

  day: (date?: string) =>
    request<AdminDayResponse>(
      date ? `/api/admin/day?date=${encodeURIComponent(date)}` : '/api/admin/day',
    ),

  createAppointment: (payload: {
    service_id?: number | null;
    custom_service_name?: string;
    addon_ids?: number[];
    date: string;
    start_min: number;
    duration_min?: number;
    price_pln?: number;
    client_name: string;
    client_phone: string;
    client_email?: string;
    client_note?: string;
    stylist_note?: string;
    force_overlap?: boolean;
  }) =>
    request<AppointmentRow>('/api/admin/appointments', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateAppointment: (
    id: number,
    payload: {
      date?: string;
      start_min?: number;
      total_duration_min?: number;
      buffer_min?: number;
      total_price_pln?: number;
      service_name_snapshot?: string;
      status?: 'confirmed' | 'completed' | 'cancelled' | 'no_show';
      client_note?: string;
      stylist_note?: string;
      mark_manual_reminder_sent?: boolean;
    },
  ) =>
    request<AppointmentRow>(`/api/admin/appointments/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  deleteAppointment: (id: number) =>
    request<{ ok: boolean }>(`/api/admin/appointments/${id}`, { method: 'DELETE' }),

  createBlock: (payload: { date: string; start_min: number; end_min: number; reason: string }) =>
    request<TimeBlockRow>('/api/admin/blocks', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  deleteBlock: (id: number) =>
    request<{ ok: boolean }>(`/api/admin/blocks/${id}`, { method: 'DELETE' }),

  catalog: () =>
    request<{ services: ServiceItem[]; addons: AddonItem[] }>('/api/admin/catalog'),

  createService: (payload: Omit<ServiceItem, 'id' | 'active'> & { active: boolean }) =>
    request<ServiceItem>('/api/admin/services', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateService: (id: number, payload: Omit<ServiceItem, 'id' | 'active'> & { active: boolean }) =>
    request<ServiceItem>(`/api/admin/services/${id}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),

  deleteService: (id: number) =>
    request<{ ok: boolean }>(`/api/admin/services/${id}`, { method: 'DELETE' }),

  createAddon: (payload: Omit<AddonItem, 'id' | 'active'> & { active: boolean }) =>
    request<AddonItem>('/api/admin/addons', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateAddon: (id: number, payload: Omit<AddonItem, 'id' | 'active'> & { active: boolean }) =>
    request<AddonItem>(`/api/admin/addons/${id}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),

  deleteAddon: (id: number) =>
    request<{ ok: boolean }>(`/api/admin/addons/${id}`, { method: 'DELETE' }),

  clients: (q = '') =>
    request<{ clients: ClientRow[] }>(
      q ? `/api/admin/clients?q=${encodeURIComponent(q)}` : '/api/admin/clients',
    ),

  clientDetails: (id: number) =>
    request<{ client: ClientRow; appointments: AppointmentRow[] }>(`/api/admin/clients/${id}`),

  updateClient: (id: number, payload: { name?: string; email?: string; notes?: string }) =>
    request<ClientRow>(`/api/admin/clients/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  schedule: () =>
    request<{ working_hours: WorkingHourRow[]; overrides: DayOverrideRow[] }>(
      '/api/admin/schedule',
    ),

  updateWorkingHours: (
    days: Array<{
      day_of_week: number;
      is_working: boolean;
      start_min: number;
      end_min: number;
    }>,
  ) =>
    request<{ working_hours: WorkingHourRow[] }>('/api/admin/working-hours', {
      method: 'PUT',
      body: JSON.stringify(days),
    }),

  upsertOverride: (payload: {
    date: string;
    is_working: boolean;
    start_min?: number | null;
    end_min?: number | null;
    note: string;
  }) =>
    request<DayOverrideRow>('/api/admin/overrides', {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),

  deleteOverride: (date: string) =>
    request<{ ok: boolean }>(`/api/admin/overrides/${encodeURIComponent(date)}`, {
      method: 'DELETE',
    }),

  settings: () =>
    request<{
      settings: StudioSettings;
      integrations: { telegram_configured: boolean; email_provider: string };
    }>('/api/admin/settings'),

  updateSettings: (payload: Partial<StudioSettings>) =>
    request<{ settings: StudioSettings }>('/api/admin/settings', {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),

  testTelegram: () =>
    request<{ ok: boolean }>('/api/admin/test-telegram', { method: 'POST' }),

  stats: (month?: string) =>
    request<AdminStatsResponse>(
      month ? `/api/admin/stats?month=${encodeURIComponent(month)}` : '/api/admin/stats',
    ),
};
