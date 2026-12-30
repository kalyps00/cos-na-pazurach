export type SlotMode = 'anti_gap' | 'interval_30' | 'fixed';
export type AppointmentStatus = 'confirmed' | 'completed' | 'cancelled' | 'no_show';
export type AppointmentSource = 'online' | 'manual';

export interface ServiceItem {
  id: number;
  name: string;
  description: string;
  category: string;
  duration_min: number;
  price_pln: number;
  image_url: string;
  sort_order: number;
  active: number;
}

export interface AddonItem {
  id: number;
  name: string;
  description: string;
  duration_min: number;
  price_pln: number;
  image_url: string;
  sort_order: number;
  active: number;
}

export interface WorkingHourRow {
  day_of_week: number; // 0 = Niedziela, 1 = Poniedziałek, ..., 6 = Sobota
  is_working: number;
  start_min: number;
  end_min: number;
}

export interface DayOverrideRow {
  date: string; // YYYY-MM-DD
  is_working: number;
  start_min: number | null;
  end_min: number | null;
  note: string;
}

export interface TimeBlockRow {
  id: number;
  date: string;
  start_min: number;
  end_min: number;
  reason: string;
  created_at: string;
}

export interface ClientRow {
  id: number;
  phone: string;
  name: string;
  email: string;
  notes: string;
  no_show_count: number;
  created_at: string;
  updated_at: string;
  appointment_count?: number;
  last_visit_date?: string | null;
}

export interface AddonSnapshot {
  id: number;
  name: string;
  duration_min: number;
  price_pln: number;
}

export interface AppointmentRow {
  id: number;
  client_id: number;
  date: string;
  start_min: number;
  end_min: number;
  buffer_min: number;
  service_id: number | null;
  service_name_snapshot: string;
  addons_json: string;
  total_duration_min: number;
  total_price_pln: number;
  status: AppointmentStatus;
  client_note: string;
  stylist_note: string;
  inspo_image_url: string;
  source: AppointmentSource;
  cancel_token: string;
  reminder_email_sent_at: string | null;
  manual_reminder_sent_at: string | null;
  created_at: string;
  updated_at: string;
  // Joined client fields
  client_name?: string;
  client_phone?: string;
  client_email?: string;
  client_notes?: string;
  client_no_show_count?: number;
}

export interface StudioSettings {
  studio_name: string;
  studio_subtitle: string;
  studio_address: string;
  studio_phone: string;
  instagram_handle: string;
  instagram_highlights_url: string;
  gallery_urls: string[];
  welcome_message: string;
  buffer_min: number;
  slot_mode: SlotMode;
  fixed_slots: string[];
  min_useful_gap_min: number;
  min_lead_hours: number;
  max_advance_days: number;
  cancel_limit_hours: number;
  daily_brief_hour: number;
  daily_brief_enabled: boolean;
  sms_template: string;
}

export interface PublicStudioInfo {
  studio_name: string;
  studio_subtitle: string;
  studio_address: string;
  studio_phone: string;
  instagram_handle: string;
  instagram_highlights_url: string;
  gallery_urls: string[];
  welcome_message: string;
  max_advance_days: number;
  cancel_limit_hours: number;
  slot_mode: SlotMode;
}

export interface SlotOption {
  start_min: number;
  end_min: number;
  label: string;
  end_label: string;
  recommended: boolean;
}

export interface DayAvailabilitySummary {
  date: string;
  available_count: number;
  is_working: boolean;
  note?: string;
}

export interface BookingConfirmation {
  id: number;
  date: string;
  start_min: number;
  end_min: number;
  start_label: string;
  end_label: string;
  service_name: string;
  addons: AddonSnapshot[];
  total_duration_min: number;
  total_price_pln: number;
  status: AppointmentStatus;
  client_name: string;
  client_phone: string;
  client_email: string;
  client_note: string;
  inspo_image_url: string;
  inspo_images: string[];
  cancel_token: string;
  can_cancel: boolean;
  can_reschedule: boolean;
  cancel_limit_hours: number;
  max_advance_days: number;
  today: string;
  studio_name: string;
  studio_address: string;
}
