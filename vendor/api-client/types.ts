/* Wire types of the Waqti core API (/v1). Minutes are integers; dates are
   "YYYY-MM-DD"; times are local to the company (Africa/Tunis). Keep in step
   with services/core-api. */

export type Uuid = string;
export type Role = "owner" | "admin" | "manager" | "accountant" | "employee";

export interface Tenant {
  id: Uuid;
  name: string;
  slug: string;
  edition: "essentiel" | "entreprise";
  timezone: string;
  locale: "fr" | "ar";
  external_org_id: string | null;
  created_at: string;
  /** How time is clocked: fingerprint clocks, the app ("trust" mode), or both. */
  clock_mode: ClockMode;
}

export type ClockMode = "devices" | "self_service" | "both";

export interface Me {
  user_id: Uuid;
  provider: string;
  email: string | null;
  tenant: Tenant | null;
  role: Role | null;
  employee_id: Uuid | null;
  /** A line manager's reporting line; null = company-wide scope. */
  team_ids?: Uuid[] | null;
}

export interface Site {
  id: Uuid;
  name: string;
  address: string | null;
  latitude: number | null;
  longitude: number | null;
  geofence_m: number | null;
}

export interface Employee {
  id: Uuid;
  site_id: Uuid | null;
  rule_set_id: Uuid | null;
  matricule: string;
  first_name: string;
  last_name: string;
  badge_pin: string | null;
  email: string | null;
  phone: string | null;
  job_title: string | null;
  team: string | null;
  hire_date: string | null;
  contract_type: string;
  status: "active" | "suspended" | "left";
  left_on: string | null;
  manager_id: Uuid | null;
  birth_date: string | null;
  gender: "f" | "m" | null;
  cin: string | null;
  cnss_number: string | null;
  address: string | null;
  city: string | null;
  category: string | null;
  /** Monthly gross base salary, TND. */
  base_salary: number | null;
  contract_end: string | null;
  probation_end?: string | null;
  emergency_contact: string | null;
  /** Job from the job catalogue (set with PUT /employees/{id}/job). */
  job_id: Uuid | null;
  career_wish: string | null;
  mobility_ok: boolean;
  created_at: string;
  updated_at: string;
}

export type EmployeeInput = Partial<Omit<Employee, "id" | "created_at" | "updated_at" | "job_id" | "career_wish" | "mobility_ok">> & {
  /** Fields to empty (a PATCH cannot send null). */
  clear?: (keyof Employee)[];
};

export interface Member {
  user_id: Uuid;
  email: string | null;
  display_name: string | null;
  role: Role;
  employee_id: Uuid | null;
  last_seen_at: string | null;
}

export interface Invitation {
  id: Uuid;
  email: string;
  role: Role;
  employee_id: Uuid | null;
  created_at: string;
  accepted_at: string | null;
}

export type DocKind = "contract" | "cin" | "consent" | "certificate" | "medical" | "payslip" | "other";

export interface EmployeeDocument {
  id: Uuid;
  employee_id: Uuid;
  kind: DocKind;
  name: string;
  mime: string;
  size_bytes: number;
  uploaded_by: Uuid | null;
  checked_at: string | null;
  created_at: string;
}

export interface FixRequest {
  id: Uuid;
  employee_id: Uuid;
  day: string;
  minute: number;
  direction: Direction | null;
  reason: string;
  status: "pending" | "approved" | "rejected" | "cancelled";
  punch_id: Uuid | null;
  decided_at: string | null;
  decision_note: string | null;
  created_at: string;
}

export interface Band {
  up_to: number | null;
  premium_pct: number;
}

export interface RuleSet {
  id: Uuid;
  name: string;
  weekly_regime_min: number;
  overtime_bands: Band[];
  weekly_overtime_cap_min: number;
  double_tap_window_min: number;
  break_threshold_min: number;
  unpaid_break_min: number;
  grace_min: number;
  is_default: boolean;
}

export interface Holiday {
  day: string;
  name_fr: string;
  name_ar: string;
  confirmed: boolean;
}

export interface Device {
  id: Uuid;
  site_id: Uuid | null;
  serial_number: string;
  name: string;
  model: string | null;
  firmware: string | null;
  ip: string | null;
  user_count: number | null;
  last_seen_at: string | null;
  enabled: boolean;
  online: boolean;
  punches_today: number;
}

export interface DeviceSetup {
  device: Device;
  setup: { server_address: string; server_port: number; https: boolean; path: string };
}

/** break_start ends a work period, break_end opens the next one. */
export type Direction = "in" | "out" | "break_start" | "break_end";

export interface Punch {
  id: Uuid;
  employee_id: Uuid | null;
  badge_pin: string | null;
  device_id: Uuid | null;
  occurred_at: string;
  local_date: string;
  local_min: number;
  direction: Direction | null;
  source: "device" | "mobile" | "manual" | "import";
  verify_mode: string | null;
  voided_at: string | null;
  void_reason: string | null;
  note: string | null;
  /** The app's idempotency key (punches made on the phone). */
  client_id: string | null;
  /** When the server got the punch; `occurred_at` is when it happened. */
  received_at: string;
  /** The phone's time when it was not believed (`clock_skew`, `time_adjusted`). */
  claimed_at: string | null;
  flags: PunchFlag[];
  accuracy_m: number | null;
  mocked: boolean | null;
  /** A voided phone punch that was the same action as this other punch. */
  duplicate_of: Uuid | null;
  /** The fix request filed for a phone punch whose time was not believed (`clock_skew`, `time_adjusted`). */
  fix_request_id: Uuid | null;
}

/**
 * What a manager should know about a punch.
 * - `offline`: made more than 2 minutes before it reached the server
 * - `clock_corrected`: the phone's clock was off; the time was corrected with `sent_at` (the phone's own time is in `claimed_at`)
 * - `clock_skew`: the time was in the future. The punch does NOT count (`voided_at` is set) and a fix request was filed (`fix_request_id`)
 * - `time_adjusted`: the time was over 72 h old. Same: not counted, fix request filed
 * - `out_of_order`: landed before punches already recorded
 * - `sequence_conflict`: does not follow from the punches around it. Not stored: worked out each time the punch is read, so it can appear or go away
 * - `position_imprecise`: accuracy worse than 100 m
 * - `position_mocked`: Android reported a fake-GPS position
 * - `outside_geofence`, `position_missing`, `self_service_disabled`: a queued punch that a live one would have been refused for
 * - `week_approved`: landed in a week that was already approved
 * - `duplicate`: a voided copy of another punch (`duplicate_of`)
 *
 * The server may add flags: treat unknown values as plain text.
 */
export type PunchFlag =
  | "offline"
  | "clock_corrected"
  | "clock_skew"
  | "time_adjusted"
  | "out_of_order"
  | "sequence_conflict"
  | "position_imprecise"
  | "position_mocked"
  | "outside_geofence"
  | "position_missing"
  | "self_service_disabled"
  | "week_approved"
  | "duplicate"
  | (string & {});

/** Body of `POST /v1/me/punches`. Everything but `direction` is optional. */
export interface ClockRequest {
  direction?: Direction;
  /** Idempotency key, 8 to 64 of `[A-Za-z0-9_-]`, one per action. Send it again, with the same `occurred_at`, on a retry. */
  client_id?: string;
  /** RFC 3339, the phone's time when the punch was made. Absent: now. */
  occurred_at?: string;
  /** RFC 3339, the phone's clock at this send attempt (set it anew on each try): lets the server correct a phone clock that is off. */
  sent_at?: string;
  /**
   * The punch comes from the offline queue: nobody is in front of the screen.
   * It is then never refused for its order, its position or the company's
   * clock mode; it is recorded and flagged for the manager instead.
   */
  queued?: boolean;
  latitude?: number;
  longitude?: number;
  accuracy_m?: number;
  /** Android's fake-GPS flag. */
  mocked?: boolean;
  /** At most 32 characters (longer is cut). */
  app_version?: string;
}

/**
 * Answer of `POST /v1/me/punches` (always 200 when something was stored or found).
 * - `replayed`: this `client_id` was already recorded, nothing new was stored.
 * - `merged_into`: the request was the same action as an existing punch (a
 *   double tap, or the same arrival badged on a clock). The punch returned is
 *   normally that one, so its `id`, time, source and `client_id` are its own.
 * - `voided_at` set with `fix_request_id`: the time was not believed, the
 *   punch does not count until a manager accepts the fix request.
 */
export interface PunchAck extends Punch {
  replayed?: true;
  merged_into?: Uuid;
}

/** Externally tagged, as serde writes the time engine's enum. */
export type Anomaly =
  | { MissingOut: { in_at: number } }
  | { MissingIn: { out_at: number } }
  | { DoubleTap: { at: number } }
  | { MissingBreakEnd: { start_at: number } };

export interface ShiftLite {
  employee_id: Uuid;
  day: string;
  start_min: number;
  end_min: number;
  break_min: number;
}

export interface DayPunch {
  id: Uuid;
  minute: number;
  time: string;
  direction: Direction | null;
  source: Punch["source"];
  verify_mode: string | null;
  note: string | null;
  /** The app's idempotency key: match a queued punch to this list with it. */
  client_id: string | null;
  flags: PunchFlag[];
  received_at: string;
  /** Minutes between the punch and its arrival on the server (offline punches). */
  received_after_min: number;
  /** The phone's own time when it was corrected (`clock_corrected`). */
  claimed_at: string | null;
  /** Deserves a manager's look: received over 30 min late, out of sequence, doubtful position… */
  needs_review: boolean;
}

export interface DayView {
  date: string;
  shift: ShiftLite | null;
  punches: DayPunch[];
  pairs: [number, number][];
  worked: number;
  late: number;
  /** clocked break minutes (not paid) */
  breaks: number;
  night: number;
  anomalies: Anomaly[];
  needs_fix: boolean;
  holiday: string | null;
  leave: { code: string; paid: boolean; half_day: boolean } | null;
  absent: boolean;
}

export interface Totals {
  worked: number;
  regular: number;
  overtime: [number, number][];
  late: number;
  night: number;
  holiday_worked: number;
  days_to_fix: number;
  over_cap: boolean;
  absent_days: number;
  paid_leave_days: number;
  unpaid_leave_days: number;
  holidays: number;
}

export interface EmployeeLite {
  id: Uuid;
  matricule: string;
  first_name: string;
  last_name: string;
  team: string | null;
  site_id: Uuid | null;
}

export interface WeekSheet {
  employee: EmployeeLite;
  week_start: string;
  rule_set: string;
  days: DayView[];
  totals: Totals;
  can_approve: boolean;
  status: "open" | "approved" | "reopened";
  decided_at: string | null;
  approved_totals: Totals | null;
  /** Punches of the week with `needs_review`. Information: approval does not depend on it. */
  flagged_punches: number;
}

export interface TeamWeek {
  week_start: string;
  employees: number;
  approved: number;
  to_fix: number;
  /** People with at least one punch that deserves a look. */
  flagged: number;
  sheets: WeekSheet[];
}

export type PresenceStatus = "present" | "late" | "on_break" | "left" | "absent" | "leave" | "not_yet" | "off" | "missing";

export interface PresenceBoard {
  date: string;
  counts: Partial<Record<PresenceStatus, number>>;
  rows: {
    employee: EmployeeLite;
    status: PresenceStatus;
    first_in: string | null;
    last_punch: string | null;
    late: number;
    shift: ShiftLite | null;
  }[];
}

export interface Shift {
  id: Uuid;
  employee_id: Uuid;
  site_id: Uuid | null;
  day: string;
  start_min: number;
  end_min: number;
  break_min: number;
  role: string | null;
  note: string | null;
  published_at: string | null;
}

export interface ShiftInput {
  employee_id?: Uuid;
  site_id?: Uuid;
  day?: string;
  start?: string;
  end?: string;
  break_min?: number;
  role?: string;
  note?: string;
}

export interface PlanIssue {
  severity: "error" | "warning";
  code: "overlap" | "short_rest" | "long_day" | "no_weekly_rest" | "over_weekly_cap" | "on_leave" | "public_holiday";
  employee_id: Uuid;
  day: string;
  detail: string;
}

export interface LeaveType {
  id: Uuid;
  code: string;
  name_fr: string;
  name_ar: string;
  paid: boolean;
  accrual_days_per_month: number;
  requires_document: boolean;
  deducts_balance: boolean;
}

export interface LeaveRequest {
  id: Uuid;
  employee_id: Uuid;
  leave_type_id: Uuid;
  code: string;
  start_date: string;
  end_date: string;
  half_day: boolean;
  days: number;
  reason: string | null;
  status: "pending" | "approved" | "rejected" | "cancelled";
  decided_at: string | null;
  decision_note: string | null;
  created_at: string;
}

/** A colleague's absence, as their teammates see it (no type, no reason). */
export interface TeamAbsence {
  employee_id: Uuid;
  first_name: string;
  last_name: string;
  start_date: string;
  end_date: string;
  half_day: boolean;
  pending: boolean;
}

export interface Balance {
  employee_id: Uuid;
  leave_type_id: Uuid;
  code: string;
  accrued: number;
  taken: number;
  adjusted: number;
  balance: number;
  pending: number;
}

export interface PayrollRow {
  employee_id: Uuid;
  matricule: string;
  last_name: string;
  first_name: string;
  weeks_approved: number;
  worked: number;
  regular: number;
  overtime: Record<string, number>;
  night: number;
  holiday_worked: number;
  late: number;
  absent_days: number;
  paid_leave_days: number;
  unpaid_leave_days: number;
}

export interface PayrollExport {
  month: string;
  weeks: string[];
  partial: boolean;
  missing: { employee_id: Uuid; matricule: string; name: string; week_start: string }[];
  rows: PayrollRow[];
}

export interface Notification {
  id: number;
  kind: string;
  payload: Record<string, unknown>;
  created_at: string;
  read: boolean;
}

export interface AuditEntry {
  id: number;
  actor_id: Uuid | null;
  actor_email: string | null;
  action: string;
  entity: string;
  entity_id: string;
  before: unknown;
  after: unknown;
  reason: string | null;
  at: string;
}

/* ── Compétences: jobs, competencies, levels, certificates ─────────────── */

/** 1 Débutant · 2 Qualifié · 3 Compétent · 4 Expert. 3 = can work alone. */
export type Level = 1 | 2 | 3 | 4;
export type JobClass = "operator" | "employee" | "technician" | "supervisor" | "cadre" | "junior_manager" | "senior_manager" | "director";
export type CompetencyKind = "technical" | "behavioral" | "managerial";

export interface Job {
  id: Uuid;
  code: string;
  title_fr: string;
  title_ar: string | null;
  family: string | null;
  class: JobClass;
  missions: string | null;
  description: string | null;
  active: boolean;
  headcount: number;
  requirements: number;
}
export type JobInput = Partial<Omit<Job, "id" | "headcount" | "requirements">> & { code: string; title_fr: string };

export interface Requirement {
  competency_id: Uuid;
  level: number;
  critical: boolean;
}

export interface Position {
  id: Uuid;
  job_id: Uuid;
  site_id: Uuid | null;
  title: string | null;
  holder_id: Uuid | null;
  parent_id: Uuid | null;
  critical: boolean;
  risk_reasons: string[];
  vacancy_risk: "low" | "medium" | "high";
  successors: number;
  ready_successors: number;
}
export type PositionInput = Partial<Omit<Position, "id" | "successors" | "ready_successors">> & { job_id: Uuid };

export interface LevelText {
  fr: string;
  ar: string;
}

export interface Competency {
  id: Uuid;
  code: string;
  kind: CompetencyKind;
  category: string | null;
  name_fr: string;
  name_ar: string | null;
  description: string | null;
  /** Four anchored level descriptions, or empty for the default scale. */
  levels: LevelText[] | string[];
  requires_certificate: boolean;
  validity_months: number | null;
  active: boolean;
}
export type CompetencyInput = Partial<Omit<Competency, "id">> & { code: string; kind: CompetencyKind; name_fr: string };

/**
 * related: close in both directions; implies: holding `from` shows `to`;
 * prerequisite: `from` is learnt before `to` (no credit, makes the gap trainable).
 */
export type CompetencyLinkKind = "related" | "implies" | "prerequisite";

export interface CompetencyLink {
  id: Uuid;
  from_id: Uuid;
  to_id: Uuid;
  kind: CompetencyLinkKind;
  /** 0 to 1: share of the level that counts in the other competency. */
  weight: number;
}

/** Someone whose validated skills look like another person's. */
export interface SimilarPerson {
  employee_id: Uuid;
  /** 0 to 100. */
  similarity: number;
  same_job: boolean;
  /** Competencies both hold. */
  shared: Uuid[];
  /** Competencies they hold at Qualifié or more that the other person lacks. */
  they_add: Uuid[];
}

export interface CompetencyLibrary {
  code: string;
  name_fr: string;
  name_ar: string;
  count: number;
}

export type AssessmentSource = "self" | "manager" | "validation" | "peer" | "training" | "certificate" | "import";

export interface Assessment {
  id: Uuid;
  employee_id: Uuid;
  competency_id: Uuid;
  level: number;
  source: AssessmentSource;
  review_id: Uuid | null;
  assessed_on: string;
  note: string | null;
  created_at: string;
}

export interface SkillLine {
  competency_id: Uuid;
  required: number | null;
  critical: boolean;
  level: number | null;
  self_level: number | null;
  assessed_on: string | null;
  gap: number;
  certified: boolean | null;
}

export interface SkillProfile {
  employee_id: Uuid;
  job_id: Uuid | null;
  lines: SkillLine[];
  coverage: number | null;
  gaps: number;
}

export interface MatrixCell {
  level: number | null;
  required: number | null;
  certified: boolean | null;
}
export interface SkillsMatrix {
  competency_ids: Uuid[];
  rows: { employee_id: Uuid; job_id: Uuid | null; cells: Record<Uuid, MatrixCell>; qualified_count: number }[];
  summary: { competency_id: Uuid; qualified: number; experts: number; at_risk: boolean }[];
  polyvalence_pct: number;
}

export interface Certification {
  id: Uuid;
  employee_id: Uuid;
  competency_id: Uuid | null;
  name: string;
  issuer: string | null;
  obtained_on: string;
  expires_on: string | null;
  document_id: Uuid | null;
  created_at: string;
}
export interface CertificationInput {
  employee_id: Uuid;
  competency_id?: Uuid | null;
  name?: string;
  issuer?: string;
  obtained_on: string;
  expires_on?: string | null;
}

export interface ShiftRole {
  id: Uuid;
  name: string;
  site_id: Uuid | null;
  competency_id: Uuid | null;
  min_level: number;
  min_qualified: number;
}

export interface TalentSettings {
  retirement_age: number;
  cert_alert_days: number;
}

/* ── Evaluations ─────────────────────────────────────────────────────── */

export type CampaignStatus = "draft" | "objectives" | "review" | "calibration" | "closed";
export type ReviewStatus = "objectives" | "in_progress" | "self_done" | "to_sign" | "signed";

export interface Campaign {
  id: Uuid;
  name: string;
  kind: "annual" | "mid_year" | "probation" | "project";
  period_start: string;
  period_end: string;
  status: CampaignStatus;
  with_objectives: boolean;
  with_competencies: boolean;
  with_self_review: boolean;
  with_potential: boolean;
  site_id: Uuid | null;
  due_on: string | null;
  created_at: string;
  reviews: number;
  signed: number;
  to_sign: number;
}
export type CampaignInput = Partial<Omit<Campaign, "id" | "status" | "created_at" | "reviews" | "signed" | "to_sign">> & {
  name: string;
  period_start: string;
  period_end: string;
};

export interface Review {
  id: Uuid;
  campaign_id: Uuid;
  employee_id: Uuid;
  reviewer_id: Uuid | null;
  status: ReviewStatus;
  objectives_validated_at: string | null;
  self_submitted_at: string | null;
  manager_submitted_at: string | null;
  manager_signed_at: string | null;
  employee_signed_at: string | null;
  objectives_score: number | null;
  competency_score: number | null;
  performance_rating: number | null;
  potential_rating: number | null;
  calibrated: boolean;
  self_comment: string | null;
  manager_comment: string | null;
  employee_comment: string | null;
  career_wish: string | null;
  mobility_ok: boolean | null;
  campaign_name: string;
  campaign_status: CampaignStatus;
  period_end: string;
}

export interface Objective {
  id: Uuid;
  review_id: Uuid;
  title: string;
  description: string | null;
  indicator: string | null;
  /** increase: higher is better; decrease: lower is better; qualitative: scored on four levels. */
  direction: "increase" | "decrease" | "qualitative";
  floor_value: number | null;
  target_value: number | null;
  stretch_value: number | null;
  anchors: (string | { fr: string; ar?: string })[];
  weight: number;
  due_on: string | null;
  achieved_value: number | null;
  achieved_level: number | null;
  self_comment: string | null;
  manager_comment: string | null;
  score: number | null;
}
export type ObjectiveInput = Partial<Omit<Objective, "id" | "review_id" | "achieved_value" | "achieved_level" | "self_comment" | "manager_comment" | "score">> & {
  title: string;
};

export interface ReviewCompetency {
  competency_id: Uuid;
  required: number | null;
  critical: boolean;
  current: number | null;
  self_level: number | null;
  manager_level: number | null;
  manager_note: string | null;
}

export interface ReviewDetail {
  review: Review;
  objectives: Objective[];
  competencies: ReviewCompetency[];
  weighted_score: number | null;
  can_edit_objectives: boolean;
  can_self_review: boolean;
  can_manager_review: boolean;
  can_sign: boolean;
  with_objectives: boolean;
  with_competencies: boolean;
  with_self_review: boolean;
  with_potential: boolean;
}

export interface ObjectiveResult {
  id: Uuid;
  achieved_value?: number | null;
  achieved_level?: number | null;
  comment?: string | null;
}
export interface CompetencyResult {
  competency_id: Uuid;
  level: number;
  note?: string | null;
}
export interface SelfReviewInput {
  objectives?: ObjectiveResult[];
  competencies?: CompetencyResult[];
  comment?: string;
  career_wish?: string;
  mobility_ok?: boolean;
  submit?: boolean;
}
export interface ManagerReviewInput {
  objectives?: ObjectiveResult[];
  competencies?: CompetencyResult[];
  comment?: string;
  performance_rating?: number;
  potential_rating?: number;
  submit?: boolean;
}

export interface Checkin {
  id: Uuid;
  employee_id: Uuid;
  held_on: string;
  mood: number | null;
  went_well: string | null;
  to_improve: string | null;
  next_steps: string | null;
  shared: boolean;
  created_at: string;
}
export type CheckinInput = Partial<Omit<Checkin, "id" | "created_at">> & { employee_id: Uuid };

export interface Feedback {
  id: Uuid;
  subject_id: Uuid;
  /** Hidden (null) when the subject reads feedback about themselves. */
  author_id: Uuid | null;
  relation: "peer" | "report" | "manager" | "other";
  review_id: Uuid | null;
  status: "requested" | "submitted" | "declined";
  strengths: string | null;
  improvements: string | null;
  ratings: Record<string, number>;
  submitted_at: string | null;
  created_at: string;
}

/* ── Development and training ────────────────────────────────────────── */

/** 70-20-10: experience on the job, learning from others, formal training. */
export type Pillar = "experience" | "social" | "formal";

export interface DevAction {
  id: Uuid;
  employee_id: Uuid;
  competency_id: Uuid | null;
  target_level: number | null;
  pillar: Pillar;
  kind: string;
  title: string;
  description: string | null;
  horizon: "medium" | "long";
  mentor_id: Uuid | null;
  training_id: Uuid | null;
  review_id: Uuid | null;
  due_on: string | null;
  status: "planned" | "in_progress" | "done" | "cancelled";
  progress: number;
  cost: number | null;
  completed_at: string | null;
  created_at: string;
}
export type DevActionInput = Partial<Omit<DevAction, "id" | "completed_at" | "created_at">> & { employee_id: Uuid; pillar: Pillar; title: string };

export interface Training {
  id: Uuid;
  title: string;
  provider: string | null;
  mode: "in_person" | "e_learning" | "on_the_job" | "blended";
  duration_hours: number;
  cost_per_person: number | null;
  competency_ids: Uuid[];
  target_level: number | null;
  description: string | null;
  active: boolean;
}
export type TrainingInput = Partial<Omit<Training, "id">> & { title: string };

export interface TrainingSession {
  id: Uuid;
  training_id: Uuid;
  site_id: Uuid | null;
  starts_on: string;
  ends_on: string;
  location: string | null;
  trainer: string | null;
  capacity: number | null;
  cost_total: number | null;
  status: "planned" | "done" | "cancelled";
  enrolled: number;
  attended: number;
}
export type SessionInput = Partial<Omit<TrainingSession, "id" | "enrolled" | "attended">> & { training_id: Uuid; starts_on: string };

export interface Attendee {
  employee_id: Uuid;
  status: "enrolled" | "attended" | "absent";
  hours: number | null;
  rating: number | null;
  action_id: Uuid | null;
}

export interface TrainingPlan {
  year: number;
  needs: { training_id: Uuid | null; competency_id: Uuid | null; people: number; cost: number | null }[];
  split: { pillar: Pillar; actions: number; pct: number }[];
  by_site: { site_id: Uuid | null; people: number; hours: number; cost: number }[];
  hours_done: number;
  cost_done: number;
  cost_planned: number;
  hours_per_employee: number;
  headcount: number;
}

/* ── Talents: succession, pool, mobility, GPEC ───────────────────────── */

export type Readiness = "ready_now" | "one_two_years" | "three_plus";

export interface Successor {
  id: Uuid;
  position_id: Uuid;
  employee_id: Uuid;
  readiness: Readiness;
  note: string | null;
  created_at: string;
}

export interface PoolEntry {
  employee_id: Uuid;
  reason: string | null;
  added_at: string;
}

export interface TalentReview {
  campaign_id: Uuid | null;
  rated?: number;
  unrated?: number;
  talents?: number;
  talents_pct?: number;
  boxes: { performance: number; potential: number; count: number; pct: number }[];
  people: {
    review_id: Uuid;
    employee_id: Uuid;
    performance: number | null;
    potential: number | null;
    calibrated: boolean;
    objectives_score: number | null;
    competency_score: number | null;
    in_pool: boolean;
  }[];
}

export interface Opening {
  id: Uuid;
  job_id: Uuid;
  position_id: Uuid | null;
  site_id: Uuid | null;
  title: string;
  description: string | null;
  closes_on: string | null;
  status: "open" | "filled" | "closed";
  created_at: string;
  applications: number;
}
export type OpeningInput = Partial<Omit<Opening, "id" | "created_at" | "applications">> & { job_id: Uuid };

export interface Application {
  id: Uuid;
  opening_id: Uuid;
  employee_id: Uuid;
  motivation: string | null;
  status: "applied" | "shortlisted" | "accepted" | "declined" | "withdrawn";
  decided_at: string | null;
  created_at: string;
}

export type MatchStatus = "met" | "transferable" | "trainable" | "missing";

/** One job requirement, as one person meets it. */
export interface MatchLine {
  competency_id: Uuid;
  required: number;
  critical: boolean;
  /** Validated level in the competency itself (0 when not assessed). */
  level: number;
  /** Level counted for matching: the competency itself or a linked one. */
  effective: number;
  /** The linked competency the credit came from, when it is not the competency itself. */
  via: { competency_id: Uuid; kind: CompetencyLinkKind; weight: number; level: number } | null;
  status: MatchStatus;
}

export interface OpeningMatch {
  employee_id: Uuid;
  /** Share of required levels covered, counting linked competencies. */
  match_pct: number;
  /** The same, counting only the competencies themselves. */
  direct_pct: number;
  /** Requirements neither met nor covered by a linked competency. */
  missing: number;
  /** Of those, the ones that look trainable. */
  trainable: number;
  /** Requirements covered through a linked competency. */
  transferable: number;
  lines: MatchLine[];
  mobility_ok: boolean;
  career_wish: string | null;
  applied: boolean;
  in_pool: boolean;
}

export interface GpecOverview {
  as_of: string;
  headcount: number;
  women_pct: number;
  avg_age: number | null;
  avg_tenure_years: number | null;
  by_site: { site_id: Uuid | null; count: number }[];
  by_class: { class: JobClass; count: number }[];
  ages: { from: number; to: number | null; f: number; m: number; unknown: number }[];
  retirement_age: number;
  retirements: { year: number; count: number; employee_ids: Uuid[] }[];
  turnover_12m: number;
  left_12m: number;
  turnover_by_family: { family: string; headcount: number; left: number; rate: number }[];
  absenteeism_90d: number;
  key_positions: number;
  key_positions_covered: number;
  succession_coverage: number;
  key_holders_retiring_3y: number;
  skills_coverage: number;
  top_gaps: { competency_id: Uuid; people: number }[];
  people_without_job: number;
  training_hours: number;
  training_hours_per_employee: number;
  talent_pool: number;
  certs_expiring: number;
  internal_moves_12m: number;
  openings_filled_12m: number;
}

export interface GpecForecast {
  years: number;
  growth_pct: number;
  turnover_pct: number;
  retirement_age: number;
  jobs: {
    job_id: Uuid;
    title: string;
    family: string | null;
    headcount: number;
    retirements: number;
    pipeline: number;
    gap: number;
    external_hires: number;
    series: { year: number; needed: number; remaining: number; gap: number; retirements: number }[];
  }[];
}

/** A shift nobody holds yet, for eligible employees to pick. */
export type OpenShift = {
  id: string;
  site_id: string | null;
  day: string;
  start_min: number;
  end_min: number;
  break_min: number;
  role: string | null;
  team: string | null;
  note: string | null;
  slots: number;
  /** true: employees ask and the manager chooses; false: first come, first served */
  needs_approval: boolean;
  status: "open" | "filled" | "cancelled";
  created_at: string;
  filled: number;
};

export type ShiftClaim = {
  id: string;
  open_shift_id: string;
  employee_id: string;
  status: "pending" | "approved" | "rejected" | "withdrawn";
  shift_id: string | null;
  created_at: string;
  decided_at: string | null;
};

export type OpenShiftBlock = "leave" | "overlap" | "full";

export type ManagerOpenShift = OpenShift & {
  claims: (ShiftClaim & { week_min: number; over_week: boolean; blocked: OpenShiftBlock | null })[];
};

export type MyOpenShift = OpenShift & { my_claim: ShiftClaim | null; blocked: OpenShiftBlock | null };

export type OpenShiftInput = {
  day: string;
  start: string;
  end: string;
  break_min?: number;
  site_id?: string;
  role?: string;
  team?: string;
  note?: string;
  slots?: number;
  needs_approval?: boolean;
};
