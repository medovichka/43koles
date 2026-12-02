/**
 * Типы контракта API v1. Источник истины — OpenAPI backend: `npm run gen:api` генерирует `schema.d.ts` (openapi-typescript);
 * этот файл — рукописное зеркало для уже реализованных эндпоинтов (до подключения генерации в CI).
 */
export type Role = "athlete" | "organizer" | "admin";
export type Gender = "m" | "f";
export type Phase = "registration_soon" | "registration_open" | "registration_closed" | "in_progress" | "finished" | "cancelled";
export type EventStatus = "draft" | "pending_review" | "published" | "rejected" | "completed" | "cancelled";
export type RegistrationMode = "auto" | "manual" | "external" | "open";
export type RegistrationStatus = "pending" | "confirmed" | "waitlist" | "cancelled" | "rejected";
export type PointKind = "checkpoint" | "feed" | "water" | "danger" | "poi";

export interface Page<T> { items: T[]; next_cursor: string | null; has_more: boolean }
export interface FieldError { field: string; code: string; message: string }

export interface UserOut {
  id: string; email: string; last_name: string; first_name: string; middle_name: string | null; city: string | null;
  birth_year: number | null; gender: Gender | null; role: Role; email_verified: boolean; vk_linked: boolean;
  avatar_url: string | null; profile_public: boolean; created_at: string;
}
export interface AdminUserOut extends UserOut { blocked_at: string | null; deleted_at: string | null }
export interface SessionOut { access_token: string; token_type: "bearer"; expires_in: number; user: UserOut }
/** Аккаунт, сохранённый в этом браузере (список собирается сервером из HttpOnly-cookie). */
export interface SavedAccount { id: string; email: string; last_name: string; first_name: string; role: Role; avatar_url: string | null; active: boolean }

export interface Ref { code: string; title: string; color_token?: string | null; result_kind?: "ranked" | "pass_fail" | "participation" | null; supports_checkpoints?: boolean | null }
export interface Dictionaries { disciplines: Ref[]; event_formats: Ref[] }

export interface RouteSummary { route_id: string; distance_km: number; ascent_m: number; descent_m: number; surface_breakdown: SurfaceBreakdown | null; elevation_source: string | null }
export interface SurfaceBreakdown { asphalt: number; compacted: number; gravel: number }
export interface DistanceOut {
  id: string; title: string; capacity: number | null; registered_count: number; free_slots: number | null; start_at: string | null;
  time_limit_minutes: number | null; sort_order: number; route_id: string | null; route_summary: RouteSummary | null;
}
export interface LatLonObj { lat: number; lon: number }
export interface WeatherBadge { temperature_c: number | null; precipitation_prob: number | null; wind_speed_ms: number | null; weather_code: number | null; icon: string | null; label: string | null }
export interface MyRegistration { id: string; status: RegistrationStatus; distance_id: string; bib_number: number | null }

export interface EventCard {
  id: string; slug: string; title: string; summary: string | null; discipline: Ref; format: Ref; status: EventStatus; phase: Phase;
  start_at: string; end_at: string; timezone: string; start_point: LatLonObj | null; start_point_name: string | null;
  start_address: string | null; cover_url: string | null; registration_mode: RegistrationMode; registration_opens_at: string | null;
  registration_deadline: string | null; waitlist_enabled: boolean; external_url: string | null; fee_note: string | null;
  distances: DistanceOut[]; protocol_status: "final" | "preliminary" | "pending" | null; weather_badge: WeatherBadge | null;
  my_registration_status: RegistrationStatus | null; is_favorite: boolean;
}
export interface EventDetail extends EventCard {
  description_html: string; organizer: { id: string; name: string; city: string | null }; has_results: boolean;
  protocol_pending: boolean; my_registration: MyRegistration | null; announcements_count: number;
}
export interface RegistrationCounters { pending: number; confirmed: number; waitlist: number }
export interface OrganizerEventOut extends EventDetail {
  description_md: string; rejection_reason: string | null; cancel_reason: string | null; counters: RegistrationCounters;
  capabilities: string[]; updated_at: string; organizer_id: string;
}
export interface OrganizerEventListItem {
  id: string; slug: string; title: string; status: EventStatus; phase: Phase; discipline: Ref; start_at: string; end_at: string;
  counters: RegistrationCounters; my_role: "owner" | "co_organizer" | "timer" | "admin"; updated_at: string;
}

export interface MapFeature {
  type: "Feature"; id: string; geometry: { type: "Point"; coordinates: [number, number] };
  properties: { slug: string; title: string; discipline: string; format: string; color_token: string | null; start_at: string; phase: Phase; status: EventStatus };
}
export interface MapOut { type: "FeatureCollection"; features: MapFeature[]; preview_routes: Record<string, { type: "LineString"; coordinates: Array<[number, number]> }>; truncated: boolean }

export interface RoutePointOut { id: string; kind: PointKind; name: string; lat: number; lon: number; distance_km: number | null; open_offset_min: number | null; close_offset_min: number | null }
export interface RouteOut {
  id: string; name: string; source: string; distance_km: number; ascent_m: number; descent_m: number; ele_min_m: number | null; ele_max_m: number | null;
  max_grade_pct: number | null; elevation_source: string | null; surface_breakdown: SurfaceBreakdown | null;
  routing_profile: { profile?: string; mode?: string } | null; previous_route_id: string | null; created_at: string;
  points: RoutePointOut[]; waypoints: Array<{ lat: number; lon: number }> | null; gpx_url: string;
}
export interface CandidatePoint { name: string; lat: number; lon: number; distance_km: number; off_track_m: number }
export interface GpxUploadOut extends RouteOut { candidate_points: CandidatePoint[]; warnings: string[] }
export interface ElevationOut { profile: Array<[number, number]>; grades_100m: number[]; max_grade_pct: number | null; ascent_m: number; descent_m: number; elevation_source: string | null }
export interface RouteListItem { id: string; name: string; source: string; distance_km: number; ascent_m: number; previous_route_id: string | null; created_at: string; used_in_events: number }
export interface GeoJsonRoute { type: "FeatureCollection"; features: Array<{ type: "Feature"; id: string; properties: Record<string, unknown>; geometry: { type: string; coordinates: unknown } }> }

export interface RoutingElevation { ascent_m: number; descent_m: number; ele_min_m: number | null; ele_max_m: number | null; max_grade_pct: number | null; profile: Array<[number, number]>; grades_100m?: number[] }
export interface RoutingRouteOut { coordinates: Array<[number, number]>; distance_km: number; elevation: RoutingElevation | null; cached: boolean }
export interface RoutingProfileOut { key: string; title: string; bicycle_type: string }
export interface AcpWindow { distance_km: number; open_offset_min: number; close_offset_min: number; open_label: string; close_label: string }
export interface AcpOut { brevet_class_km: number | null; windows: AcpWindow[] }

export interface WeatherHour { time: string; temperature_c: number | null; precipitation_mm: number | null; precipitation_prob: number | null; wind_speed_ms: number | null; wind_gust_ms: number | null; wind_dir_deg: number | null; wind_dir: string | null; wind_dir_text: string | null; weather_code: number | null; icon: string | null; label: string | null }
export interface WeatherSummary { temperature_c_start: number | null; temperature_c_min: number | null; temperature_c_max: number | null; precipitation_mm_total: number | null; precipitation_prob_max: number | null; wind_speed_ms_max: number | null; wind_gust_ms_max: number | null; wind_dir_deg: number | null; wind_dir: string | null; wind_dir_text: string | null; weather_code: number | null; icon: string | null; label: string | null }
export type WeatherOut =
  | { available: true; source: "open_meteo" | "snapshot"; stale: boolean; fetched_at: string | null; attribution: { text: string; url: string }; summary: WeatherSummary | null; hourly: WeatherHour[] }
  | { available: false; reason: "too_far" | "unavailable" | "no_data" | "no_location"; available_from?: string; source?: string };

export interface Announcement { id: string; title: string; body_html: string; pinned: boolean; created_at: string }
export interface Collaborator { user_id: string; name: string; email: string | null; role: "co_organizer" | "timer" }

// ───────── регистрации ─────────
export interface RegistrationOut { id: string; event_id: string; distance_id: string; status: RegistrationStatus; bib_number: number | null; note: string | null; created_at: string; status_changed_at: string }
export interface EventBrief { id: string; slug: string; title: string; start_at: string; end_at: string; timezone: string; status: string; phase: Phase }
export interface MyRegistrationItem extends RegistrationOut { event: EventBrief; distance_title: string; waitlist_position: number | null }
export interface ParticipantUser { id: string; last_name: string; first_name: string; middle_name: string | null; email: string; city: string | null; birth_year: number | null; gender: Gender | null; vk_linked: boolean }
export interface OrganizerRegistrationItem { id: string; event_id: string; distance_id: string; distance_title: string; status: RegistrationStatus; bib_number: number | null; note: string | null; waiver_accepted_at: string | null; created_at: string; status_changed_at: string; user: ParticipantUser }
export interface ParticipantItem { distance_id: string; distance_title: string; bib_number: number | null; name: string | null; city: string | null; hidden: boolean }
export interface ParticipantsOut { total_confirmed: number; total_waitlist: number; items: ParticipantItem[]; next_cursor: string | null; has_more: boolean }

// ───────── статистика профиля ─────────
export interface StatsTotals { starts: number; finishes: number; total_km: number; total_ascent_m: number; avg_distance_km: number | null }
export interface StatsOut {
  year: number | null; totals: StatsTotals; starts_per_month: number;
  monthly: Array<{ month: number; starts: number; finishes: number; km: number }>;
  by_year: Array<StatsTotals & { season_year: number }>; by_discipline: Array<StatsTotals & { discipline_id: string; title: string }>;
}

// ───────── результаты (контракт принят по ТЗ §6.3; фактические поля сверить с OpenAPI после реализации модуля results в backend) ─────────
export type ResultStatus = "finished" | "dnf" | "dns" | "dsq" | "otl";
export interface ResultRow {
  id: string; distance_id: string; rank_overall: number | null; rank_gender: number | null; participant_name: string; bib_number: number | null;
  gender: Gender | null; category: string | null; status: ResultStatus; finish_time_ms: number | null; splits: Array<{ name: string; time_ms: number }> | null; user_id?: string | null;
}
export interface ResultsOut {
  result_kind: "ranked" | "pass_fail" | "participation"; protocol_status: "final" | "preliminary" | null;
  distances: Array<{ id: string; title: string; distance_km: number | null; finishers: number }>; items: ResultRow[]; next_cursor?: string | null; has_more?: boolean;
}
export interface ProtocolFile { id: string; kind: "final" | "preliminary"; url: string; published_at: string }

// ───────── уведомления (контракт принят по ТЗ §6.3; сверить с OpenAPI после реализации модуля notifications) ─────────
export interface InAppNotification { id: string; type: string; title: string; body: string; link_url: string | null; read_at: string | null; created_at: string }
export interface VkLinkCode { code: string; expires_at: string; bot_url?: string | null }
export interface NotificationSetting { channel: "vk" | "email" | "in_app"; type: string; enabled: boolean }

// ───────── результаты организатора (предпросмотр CSV / публикация) ─────────
export interface PreviewMatch { registration_id: string; name: string; method: string; score: number }
export interface ResultsPreviewRow {
  row: number; bib: number | null; name: string; distance: string | null; distance_id: string | null;
  gender: Gender | null; category: string | null; status: ResultStatus; finish_time_ms: number | null;
  splits: Array<{ name: string; time_ms: number }>; errors: string[]; warnings: string[];
  matched: PreviewMatch | null;
}
export interface ResultsPreviewSummary { total: number; matched: number; unmatched: number; with_errors: number; finished: number }
export interface UnmatchedRegistration { registration_id: string; name: string; bib: number | null; distance_id: string; distance_title: string }
export interface ResultsPreviewOut {
  preview_id: string; filename: string | null; result_kind: "ranked" | "pass_fail" | "participation";
  summary: ResultsPreviewSummary; rows: ResultsPreviewRow[];
  distances: Array<{ id: string; title: string }>; unmatched_registrations: UnmatchedRegistration[]; unknown_columns: string[];
}
export interface ResultsCommitOut { kind: string; results_count: number; matched_count: number }

// ───────── заявки на статус организатора и журнал аудита ─────────
export interface OrganizerApplicationOut {
  id: string; user_id: string; motivation: string; status: "pending" | "approved" | "rejected";
  reviewed_by: string | null; reviewed_at: string | null; created_at: string; updated_at: string;
}
export interface OrganizerApplicationAdminOut extends OrganizerApplicationOut {
  user: { id: string; email: string; last_name: string; first_name: string; city: string | null };
}
export interface AuditLogOut {
  id: number; actor_id: string | null; actor_name: string | null; actor_email: string | null;
  action: string; entity_type: string; entity_id: string | null; data: Record<string, unknown>;
  ip: string | null; created_at: string;
}
