/* Typed client for the Waqti core API. Framework-free: pass a token getter
   from whichever identity provider is configured (Clerk, Better Auth, OIDC,
   dev). */

import type * as T from "./types.ts";

export type * from "./types.ts";

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details: unknown;
  constructor(status: number, code: string, message: string, details?: unknown) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export interface ClientOptions {
  baseUrl: string;
  /** Returns a bearer token, or null when signed out. */
  getToken: () => Promise<string | null> | string | null;
  /** Needed only for users who belong to several companies. */
  tenantId?: string;
  fetch?: typeof fetch;
}

type Query = Record<string, string | number | boolean | undefined | null>;

export function qs(q?: Query): string {
  if (!q) return "";
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(q)) if (v !== undefined && v !== null && v !== "") p.set(k, String(v));
  const s = p.toString();
  return s ? `?${s}` : "";
}

/** "HH:MM" ↔ minutes. Minutes past 1440 belong to the next day (night shifts). */
export const hhmm = (min: number) => `${String(Math.floor(min / 60) % 24).padStart(2, "0")}:${String(min % 60).padStart(2, "0")}`;
export const toMin = (t: string) => {
  const [h, m] = t.split(":").map(Number);
  return h * 60 + m;
};

/** Monday of the week containing `d` ("YYYY-MM-DD"). */
export function mondayOf(d: string): string {
  const x = new Date(`${d}T12:00:00Z`);
  const dow = (x.getUTCDay() + 6) % 7;
  x.setUTCDate(x.getUTCDate() - dow);
  return x.toISOString().slice(0, 10);
}

export function createClient(o: ClientOptions) {
  const f = o.fetch ?? fetch;
  const base = o.baseUrl.replace(/\/$/, "");

  async function req<R>(method: string, path: string, body?: unknown, raw: false | "text" | "blob" | true = false): Promise<R> {
    const token = await o.getToken();
    const headers: Record<string, string> = {};
    if (token) headers.authorization = `Bearer ${token}`;
    if (o.tenantId) headers["x-waqti-tenant"] = o.tenantId;
    const isFile = typeof Blob !== "undefined" && body instanceof Blob;
    if (isFile) headers["content-type"] = (body as Blob).type || "application/octet-stream";
    else if (body !== undefined) headers["content-type"] = "application/json";
    const res = await f(`${base}${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : isFile ? (body as Blob) : JSON.stringify(body),
    });
    if (!res.ok) {
      let err: { error?: { code?: string; message?: string; details?: unknown } } = {};
      try {
        err = await res.json();
      } catch {
        /* not JSON */
      }
      throw new ApiError(res.status, err.error?.code ?? "http_error", err.error?.message ?? res.statusText, err.error?.details);
    }
    if (raw === "blob") return (await res.blob()) as R;
    return (raw ? await res.text() : await res.json()) as R;
  }
  const get = <R>(p: string, q?: Query) => req<R>("GET", p + qs(q));
  const post = <R>(p: string, b: unknown = {}) => req<R>("POST", p, b);
  const patch = <R>(p: string, b: unknown) => req<R>("PATCH", p, b);
  const put = <R>(p: string, b: unknown) => req<R>("PUT", p, b);
  const del = <R>(p: string) => req<R>("DELETE", p);

  return {
    me: () => get<T.Me>("/v1/me"),
    createCompany: (b: { name: string; slug?: string; edition?: string; locale?: string }) => post<T.Tenant>("/v1/tenants", b),
    tenant: () => get<T.Tenant>("/v1/tenant"),
    updateTenant: (b: Partial<Pick<T.Tenant, "name" | "edition" | "timezone" | "locale" | "clock_mode">>) => patch<T.Tenant>("/v1/tenant", b),
    invite: (b: { email: string; role: T.Role; employee_id?: string }) => post<T.Invitation>("/v1/invitations", b),
    invitations: () => get<T.Invitation[]>("/v1/invitations"),
    revokeInvitation: (id: string) => del<{ ok: true }>(`/v1/invitations/${id}`),
    members: () => get<T.Member[]>("/v1/members"),
    updateMember: (userId: string, b: { role?: T.Role; employee_id?: string }) => patch<{ ok: true }>(`/v1/members/${userId}`, b),
    removeMember: (userId: string) => del<{ ok: true }>(`/v1/members/${userId}`),

    sites: () => get<T.Site[]>("/v1/sites"),
    createSite: (b: Partial<T.Site>) => post<T.Site>("/v1/sites", b),
    updateSite: (id: string, b: Partial<T.Site>) => patch<T.Site>(`/v1/sites/${id}`, b),
    employees: (q?: { site_id?: string; team?: string; status?: "active" | "suspended" | "left" | "all"; q?: string }) => get<T.Employee[]>("/v1/employees", q),
    employee: (id: string) => get<T.Employee>(`/v1/employees/${id}`),
    createEmployee: (b: T.EmployeeInput) => post<T.Employee>("/v1/employees", b),
    updateEmployee: (id: string, b: T.EmployeeInput) => patch<T.Employee>(`/v1/employees/${id}`, b),

    ruleSets: () => get<T.RuleSet[]>("/v1/rule-sets"),
    saveRuleSet: (b: Omit<T.RuleSet, "id"> & { id?: string }) => (b.id ? put<T.RuleSet>(`/v1/rule-sets/${b.id}`, b) : post<T.RuleSet>("/v1/rule-sets", b)),
    holidays: (year?: number) => get<T.Holiday[]>("/v1/holidays", { year }),
    saveHoliday: (h: T.Holiday) => put<T.Holiday>(`/v1/holidays/${h.day}`, h),
    deleteHoliday: (day: string) => del<{ ok: true }>(`/v1/holidays/${day}`),

    devices: () => get<T.Device[]>("/v1/devices"),
    device: (id: string) => get<T.DeviceSetup>(`/v1/devices/${id}`),
    registerDevice: (b: { serial_number: string; name?: string; site_id?: string; model?: string }) => post<T.Device>("/v1/devices", b),
    updateDevice: (id: string, b: { name?: string; site_id?: string; enabled?: boolean }) => patch<T.Device>(`/v1/devices/${id}`, b),
    unmatchedUsers: (id: string) => get<{ pin: string; name: string | null; seen_at: string }[]>(`/v1/devices/${id}/unmatched-users`),
    syncDeviceUsers: (id: string) => post<{ queued: number }>(`/v1/devices/${id}/sync-users`),
    unknownSerials: () => get<{ serial_number: string; last_seen_at: string; hits: number }[]>("/v1/devices/unknown-serials"),

    punches: (q: { from: string; to: string; employee_id?: string; include_voided?: boolean }) => get<T.Punch[]>("/v1/punches", q),
    addPunch: (b: { employee_id: string; date: string; time: string; direction?: T.Direction; reason: string }) => post<T.Punch>("/v1/punches", b),
    voidPunch: (id: string, reason: string) => post<T.Punch>(`/v1/punches/${id}/void`, { reason }),
    clock: (b: { direction?: T.Direction; latitude?: number; longitude?: number }) => post<T.Punch>("/v1/me/punches", b),

    teamWeek: (q: { week_start: string; site_id?: string; team?: string; only_issues?: boolean }) => get<T.TeamWeek>("/v1/timesheets", q),
    week: (employeeId: string, weekStart: string) => get<T.WeekSheet>(`/v1/timesheets/${employeeId}/${weekStart}`),
    myWeek: (weekStart?: string) => get<T.WeekSheet>("/v1/me/timesheet", { week_start: weekStart }),
    approveWeek: (employeeId: string, weekStart: string) => post<T.WeekSheet>(`/v1/timesheets/${employeeId}/${weekStart}/approve`),
    reopenWeek: (employeeId: string, weekStart: string, reason: string) => post<T.WeekSheet>(`/v1/timesheets/${employeeId}/${weekStart}/reopen`, { reason }),
    presence: (q?: { site_id?: string }) => get<T.PresenceBoard>("/v1/presence", q),

    shifts: (q: { from: string; to: string; employee_id?: string; site_id?: string }) => get<T.Shift[]>("/v1/shifts", q),
    myShifts: (q: { from: string; to: string }) => get<T.Shift[]>("/v1/me/shifts", q),
    createShift: (b: T.ShiftInput) => post<T.Shift>("/v1/shifts", b),
    updateShift: (id: string, b: T.ShiftInput) => patch<T.Shift>(`/v1/shifts/${id}`, b),
    deleteShift: (id: string) => del<{ ok: true }>(`/v1/shifts/${id}`),
    checkWeek: (weekStart: string) => get<T.PlanIssue[]>("/v1/shifts/check", { week_start: weekStart }),
    publishWeek: (weekStart: string, acceptWarnings = false) =>
      post<{ published: number; warnings: T.PlanIssue[] }>("/v1/shifts/publish", { week_start: weekStart, accept_warnings: acceptWarnings }),
    copyWeek: (fromWeek: string, toWeek: string) => post<{ created: number }>("/v1/shifts/copy-week", { from_week: fromWeek, to_week: toWeek }),
    openShifts: (q: { from: string; to: string }) => get<T.ManagerOpenShift[]>("/v1/open-shifts", q),
    createOpenShift: (b: T.OpenShiftInput) => post<T.OpenShift>("/v1/open-shifts", b),
    cancelOpenShift: (id: string) => del<{ cancelled: true }>(`/v1/open-shifts/${id}`),
    myOpenShifts: (q?: { from?: string; to?: string }) => get<T.MyOpenShift[]>("/v1/me/open-shifts", q),
    claimOpenShift: (id: string) => post<T.ShiftClaim>(`/v1/open-shifts/${id}/claim`),
    withdrawClaim: (id: string) => post<T.ShiftClaim>(`/v1/shift-claims/${id}/withdraw`),
    approveClaim: (id: string) => post<T.Shift>(`/v1/shift-claims/${id}/approve`),
    rejectClaim: (id: string) => post<T.ShiftClaim>(`/v1/shift-claims/${id}/reject`),

    leaveTypes: () => get<T.LeaveType[]>("/v1/leave-types"),
    createLeaveType: (b: Partial<T.LeaveType>) => post<T.LeaveType>("/v1/leave-types", b),
    updateLeaveType: (id: string, b: Partial<T.LeaveType>) => patch<T.LeaveType>(`/v1/leave-types/${id}`, b),
    adjustBalance: (b: { employee_id: string; leave_type: string; delta_days: number; note: string }) =>
      post<{ balance: number }>("/v1/leave-adjustments", b),
    leaveRequests: (q?: { employee_id?: string; status?: string; from?: string; to?: string }) => get<T.LeaveRequest[]>("/v1/leave-requests", q),
    requestLeave: (b: { employee_id?: string; leave_type: string; start_date: string; end_date: string; half_day?: boolean; reason?: string }) =>
      post<T.LeaveRequest>("/v1/leave-requests", b),
    approveLeave: (id: string, b?: { note?: string; allow_negative?: boolean }) => post<T.LeaveRequest>(`/v1/leave-requests/${id}/approve`, b ?? {}),
    rejectLeave: (id: string, note?: string) => post<T.LeaveRequest>(`/v1/leave-requests/${id}/reject`, { note }),
    cancelLeave: (id: string) => post<T.LeaveRequest>(`/v1/leave-requests/${id}/cancel`),
    teamAbsences: (q: { from: string; to: string }) => get<T.TeamAbsence[]>("/v1/me/team-absences", q),
    balances: (employeeId?: string) => get<T.Balance[]>("/v1/leave-balances", { employee_id: employeeId }),

    payroll: (month: string, partial = false) => get<T.PayrollExport>("/v1/exports/payroll", { month, partial }),
    payrollCsv: (month: string, partial = false) => req<string>("GET", `/v1/exports/payroll${qs({ month, format: "csv", partial })}`, undefined, true),

    documents: (employeeId: string) => get<T.EmployeeDocument[]>(`/v1/employees/${employeeId}/documents`),
    uncheckedDocuments: () => get<T.EmployeeDocument[]>("/v1/documents"),
    companyDocuments: (q: { kind?: T.DocKind; include_checked?: boolean }) => get<T.EmployeeDocument[]>("/v1/documents", q),
    uploadDocument: (employeeId: string, file: Blob, name: string, kind: T.DocKind) =>
      req<T.EmployeeDocument>("POST", `/v1/employees/${employeeId}/documents${qs({ name, kind })}`, file),
    downloadDocument: (id: string) => req<Blob>("GET", `/v1/documents/${id}`, undefined, "blob"),
    checkDocument: (id: string) => post<T.EmployeeDocument>(`/v1/documents/${id}/check`),
    deleteDocument: (id: string) => del<{ ok: true }>(`/v1/documents/${id}`),

    fixRequests: (q?: { status?: string; employee_id?: string }) => get<T.FixRequest[]>("/v1/fix-requests", q),
    myFixRequests: () => get<T.FixRequest[]>("/v1/me/fix-requests"),
    requestFix: (b: { date: string; time: string; direction?: T.Direction; reason: string }) => post<T.FixRequest>("/v1/me/fix-requests", b),
    approveFix: (id: string, note?: string) => post<T.FixRequest>(`/v1/fix-requests/${id}/approve`, { note }),
    rejectFix: (id: string, note?: string) => post<T.FixRequest>(`/v1/fix-requests/${id}/reject`, { note }),
    cancelFix: (id: string) => post<T.FixRequest>(`/v1/fix-requests/${id}/cancel`),

    notifications: (unread = false) => get<T.Notification[]>("/v1/notifications", { unread }),
    markRead: (id: number) => post(`/v1/notifications/${id}/read`),
    markAllRead: () => post<{ marked: number }>("/v1/notifications/read-all"),
    audit: (q?: { entity?: string; entity_id?: string; before_id?: number; limit?: number }) => get<T.AuditEntry[]>("/v1/audit", q),
    inpdp: () => get<Record<string, unknown>>("/v1/compliance/inpdp"),
    // Compétences: jobs, positions, competencies, levels, certificates
    jobs: () => get<T.Job[]>("/v1/jobs"),
    saveJob: (b: T.JobInput & { id?: string }) => (b.id ? put<T.Job>(`/v1/jobs/${b.id}`, b) : post<T.Job>("/v1/jobs", b)),
    deleteJob: (id: string) => del<{ ok: true }>(`/v1/jobs/${id}`),
    jobRequirements: (id: string) => get<T.Requirement[]>(`/v1/jobs/${id}/requirements`),
    setJobRequirements: (id: string, reqs: T.Requirement[]) => put<T.Requirement[]>(`/v1/jobs/${id}/requirements`, reqs),
    setEmployeeJob: (employeeId: string, jobId: string | null) => put<{ ok: true }>(`/v1/employees/${employeeId}/job`, { job_id: jobId }),
    positions: (q?: { critical?: boolean }) => get<T.Position[]>("/v1/positions", q),
    savePosition: (b: T.PositionInput & { id?: string }) => (b.id ? put<T.Position>(`/v1/positions/${b.id}`, b) : post<T.Position>("/v1/positions", b)),
    deletePosition: (id: string) => del<{ ok: true }>(`/v1/positions/${id}`),
    competencies: () => get<T.Competency[]>("/v1/competencies"),
    saveCompetency: (b: T.CompetencyInput & { id?: string }) => (b.id ? put<T.Competency>(`/v1/competencies/${b.id}`, b) : post<T.Competency>("/v1/competencies", b)),
    deleteCompetency: (id: string) => del<{ ok: true }>(`/v1/competencies/${id}`),
    competencyLinks: () => get<T.CompetencyLink[]>("/v1/competency-links"),
    saveCompetencyLink: (b: { from_id: string; to_id: string; kind: T.CompetencyLinkKind; weight?: number }) => post<T.CompetencyLink>("/v1/competency-links", b),
    deleteCompetencyLink: (id: string) => del<{ ok: true }>(`/v1/competency-links/${id}`),
    similarPeople: (employeeId: string, limit?: number) => get<T.SimilarPerson[]>(`/v1/employees/${employeeId}/similar`, limit ? { limit } : undefined),
    competencyLibraries: () => get<T.CompetencyLibrary[]>("/v1/competency-libraries"),
    importLibrary: (code: string) => post<{ imported: number }>(`/v1/competency-libraries/${code}/import`),
    employeeSkills: (employeeId: string) => get<T.SkillProfile>(`/v1/employees/${employeeId}/skills`),
    mySkills: () => get<T.SkillProfile>("/v1/me/skills"),
    assessments: (q: { employee_id?: string; competency_id?: string }) => get<T.Assessment[]>("/v1/assessments", q),
    assess: (b: { employee_id: string; competency_id: string; level: number; source?: T.AssessmentSource; note?: string; assessed_on?: string }) =>
      post<T.Assessment>("/v1/assessments", b),
    skillsMatrix: (q?: { site_id?: string; team?: string; job_id?: string; kind?: T.CompetencyKind }) => get<T.SkillsMatrix>("/v1/skills-matrix", q),
    certifications: (q?: { employee_id?: string; expiring_within?: number }) => get<T.Certification[]>("/v1/certifications", q),
    saveCertification: (b: T.CertificationInput & { id?: string }) =>
      b.id ? put<T.Certification>(`/v1/certifications/${b.id}`, b) : post<T.Certification>("/v1/certifications", b),
    deleteCertification: (id: string) => del<{ ok: true }>(`/v1/certifications/${id}`),
    shiftRoles: () => get<T.ShiftRole[]>("/v1/shift-roles"),
    saveShiftRole: (b: Omit<T.ShiftRole, "id"> & { id?: string }) => (b.id ? put<T.ShiftRole>(`/v1/shift-roles/${b.id}`, b) : post<T.ShiftRole>("/v1/shift-roles", b)),
    deleteShiftRole: (id: string) => del<{ ok: true }>(`/v1/shift-roles/${id}`),
    talentSettings: () => get<T.TalentSettings>("/v1/talent-settings"),
    saveTalentSettings: (b: T.TalentSettings) => put<T.TalentSettings>("/v1/talent-settings", b),

    // Evaluations
    campaigns: () => get<T.Campaign[]>("/v1/campaigns"),
    campaign: (id: string) => get<T.Campaign>(`/v1/campaigns/${id}`),
    saveCampaign: (b: T.CampaignInput & { id?: string }) => (b.id ? put<T.Campaign>(`/v1/campaigns/${b.id}`, b) : post<T.Campaign>("/v1/campaigns", b)),
    deleteCampaign: (id: string) => del<{ ok: true }>(`/v1/campaigns/${id}`),
    launchCampaign: (id: string, employeeIds?: string[]) => post<T.Campaign>(`/v1/campaigns/${id}/launch`, { employee_ids: employeeIds }),
    setCampaignStatus: (id: string, status: T.CampaignStatus) => post<T.Campaign>(`/v1/campaigns/${id}/status`, { status }),
    campaignReviews: (id: string) => get<T.Review[]>(`/v1/campaigns/${id}/reviews`),
    reviews: (q?: { employee_id?: string }) => get<T.Review[]>("/v1/reviews", q),
    myReviews: () => get<T.Review[]>("/v1/me/reviews"),
    teamReviews: () => get<T.Review[]>("/v1/team/reviews"),
    review: (id: string) => get<T.ReviewDetail>(`/v1/reviews/${id}`),
    addObjective: (reviewId: string, b: T.ObjectiveInput) => post<T.Objective>(`/v1/reviews/${reviewId}/objectives`, b),
    updateObjective: (id: string, b: T.ObjectiveInput) => put<T.Objective>(`/v1/objectives/${id}`, b),
    deleteObjective: (id: string) => del<{ ok: true }>(`/v1/objectives/${id}`),
    validateObjectives: (reviewId: string) => post<T.ReviewDetail>(`/v1/reviews/${reviewId}/validate-objectives`),
    selfReview: (reviewId: string, b: T.SelfReviewInput) => put<T.ReviewDetail>(`/v1/reviews/${reviewId}/self`, b),
    managerReview: (reviewId: string, b: T.ManagerReviewInput) => put<T.ReviewDetail>(`/v1/reviews/${reviewId}/manager`, b),
    signReview: (reviewId: string, comment?: string) => post<T.ReviewDetail>(`/v1/reviews/${reviewId}/sign`, { comment }),
    calibrate: (reviewId: string, b: { performance_rating?: number; potential_rating?: number }) => put<T.Review>(`/v1/reviews/${reviewId}/calibrate`, b),
    checkins: (q?: { employee_id?: string }) => get<T.Checkin[]>("/v1/checkins", q),
    createCheckin: (b: T.CheckinInput) => post<T.Checkin>("/v1/checkins", b),
    feedback: (subjectId: string) => get<T.Feedback[]>("/v1/feedback", { subject_id: subjectId }),
    requestFeedback: (b: { subject_id: string; author_ids: string[]; relation?: T.Feedback["relation"]; review_id?: string }) =>
      post<T.Feedback[]>("/v1/feedback", b),
    myFeedbackRequests: () => get<T.Feedback[]>("/v1/me/feedback-requests"),
    submitFeedback: (id: string, b: { strengths?: string; improvements?: string; ratings?: Record<string, number> }) => post<T.Feedback>(`/v1/feedback/${id}/submit`, b),
    declineFeedback: (id: string) => post<T.Feedback>(`/v1/feedback/${id}/decline`),

    // Development and training
    devActions: (q?: { employee_id?: string; status?: string; mentor_id?: string }) => get<T.DevAction[]>("/v1/dev-actions", q),
    saveDevAction: (b: T.DevActionInput & { id?: string }) => (b.id ? put<T.DevAction>(`/v1/dev-actions/${b.id}`, b) : post<T.DevAction>("/v1/dev-actions", b)),
    deleteDevAction: (id: string) => del<{ ok: true }>(`/v1/dev-actions/${id}`),
    completeDevAction: (id: string, b?: { level_reached?: number; note?: string }) => post<T.DevAction>(`/v1/dev-actions/${id}/complete`, b ?? {}),
    myDevActions: () => get<T.DevAction[]>("/v1/me/dev-actions"),
    myDevProgress: (id: string, progress: number) => post<T.DevAction>(`/v1/me/dev-actions/${id}/progress`, { progress }),
    suggestDevPlan: (employeeId: string) => post<T.DevAction[]>(`/v1/employees/${employeeId}/dev-plan/suggest`),
    trainings: () => get<T.Training[]>("/v1/trainings"),
    saveTraining: (b: T.TrainingInput & { id?: string }) => (b.id ? put<T.Training>(`/v1/trainings/${b.id}`, b) : post<T.Training>("/v1/trainings", b)),
    deleteTraining: (id: string) => del<{ ok: true }>(`/v1/trainings/${id}`),
    trainingSessions: (q?: { year?: number; training_id?: string }) => get<T.TrainingSession[]>("/v1/training-sessions", q),
    saveSession: (b: T.SessionInput & { id?: string }) =>
      b.id ? put<T.TrainingSession>(`/v1/training-sessions/${b.id}`, b) : post<T.TrainingSession>("/v1/training-sessions", b),
    deleteSession: (id: string) => del<{ ok: true }>(`/v1/training-sessions/${id}`),
    attendees: (sessionId: string) => get<T.Attendee[]>(`/v1/training-sessions/${sessionId}/attendees`),
    /** `base`: the ids loaded before editing; the API refuses the save if someone changed the list meanwhile. */
    setAttendees: (sessionId: string, list: { employee_id: string; status?: T.Attendee["status"]; hours?: number; rating?: number }[], base?: string[]) =>
      put<T.Attendee[]>(`/v1/training-sessions/${sessionId}/attendees${base ? `?base=${base.join(",")}` : ""}`, list),
    /** Record attendance with setAttendees first; closing marks linked actions done. */
    closeSession: (sessionId: string) => post<T.TrainingSession>(`/v1/training-sessions/${sessionId}/close`),
    trainingPlan: (year: number) => get<T.TrainingPlan>("/v1/training-plan", { year }),
    trainingTaxFile: (year: number) => req<Blob>("GET", `/v1/training-plan/tfp${qs({ year })}`, undefined, "blob"),

    // Talents: succession, pool, mobility, GPEC
    successors: (q?: { position_id?: string; employee_id?: string }) => get<T.Successor[]>("/v1/successors", q),
    addSuccessor: (b: { position_id: string; employee_id: string; readiness: T.Readiness; note?: string }) => post<T.Successor>("/v1/successors", b),
    updateSuccessor: (id: string, b: { readiness: T.Readiness; note?: string }) => put<T.Successor>(`/v1/successors/${id}`, b),
    deleteSuccessor: (id: string) => del<{ ok: true }>(`/v1/successors/${id}`),
    talentPool: () => get<T.PoolEntry[]>("/v1/talent-pool"),
    addToPool: (employeeId: string, reason?: string) => post<{ ok: true }>("/v1/talent-pool", { employee_id: employeeId, reason }),
    removeFromPool: (employeeId: string) => del<{ ok: true }>(`/v1/talent-pool/${employeeId}`),
    talentReview: (q?: { campaign_id?: string; site_id?: string }) => get<T.TalentReview>("/v1/talent-review", q),
    openings: (q?: { status?: string }) => get<T.Opening[]>("/v1/openings", q),
    saveOpening: (b: T.OpeningInput & { id?: string }) => (b.id ? put<T.Opening>(`/v1/openings/${b.id}`, b) : post<T.Opening>("/v1/openings", b)),
    openingMatches: (id: string) => get<T.OpeningMatch[]>(`/v1/openings/${id}/matches`),
    applications: (openingId: string) => get<T.Application[]>(`/v1/openings/${openingId}/applications`),
    apply: (openingId: string, motivation?: string) => post<T.Application>(`/v1/openings/${openingId}/applications`, { motivation }),
    decideApplication: (id: string, status: "shortlisted" | "accepted" | "declined") => post<T.Application>(`/v1/applications/${id}/decide`, { status }),
    withdrawApplication: (id: string) => post<T.Application>(`/v1/applications/${id}/withdraw`),
    myApplications: () => get<T.Application[]>("/v1/me/applications"),
    saveMyCareer: (b: { career_wish?: string | null; mobility_ok: boolean }) => put<{ ok: true }>("/v1/me/career", b),
    gpecOverview: (q?: { site_id?: string }) => get<T.GpecOverview>("/v1/gpec/overview", q),
    gpecForecast: (q?: { years?: number; growth?: number; turnover?: number; site_id?: string }) => get<T.GpecForecast>("/v1/gpec/forecast", q),
  };
}

export type WaqtiClient = ReturnType<typeof createClient>;
