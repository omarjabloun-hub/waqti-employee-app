/* Congés: balance, a month to choose days in, my requests (withdraw),
   colleagues off. */
import { useState } from "react";
import { Pressable, View } from "react-native";
import { ApiError, type LeaveType } from "../../vendor/api-client/index.ts";
import { errorText } from "../api/errors";
import { useLang } from "../i18n/lang";
import { news } from "../i18n/news";
import { fmt } from "../i18n/strings";
import { addDays, tunisNow } from "../lib/time";
import { useOnline } from "../offline/net";
import { invalidate, useResource } from "../state/resource";
import { useApi, useSession } from "../state/session";
import { Legend, Month } from "../ui/days";
import { Icon, type IconName } from "../ui/icons";
import { Button, Empty, Field, Group, Head, Line, Notice, Num, Pick, Row, Sheet, Skeleton, Tile, Toggle, Txt, Who, own, useToast } from "../ui/kit";
import { DataAge } from "../ui/sync";
import { usePalette } from "../ui/theme";
import { Status } from "./Hours";

const TYPE_ICON: Record<string, IconName> = { annual: "leave", sick: "sick", family: "tree", special: "gift", maternity: "user", recovery: "recover", unpaid: "unpaid" };
const typeIcon = (code: string): IconName => TYPE_ICON[code] ?? "leave";

export default function LeaveScreen() {
  const api = useApi();
  const { me } = useSession();
  const { t, lang } = useLang();
  const c = usePalette();
  const toast = useToast();
  const emp = me?.employee_id ?? undefined;
  const today = tunisNow().date;
  const types = useResource("leave:types", () => api.leaveTypes());
  const bal = useResource("leave:balances", () => api.balances(emp));
  const reqs = useResource("leave:requests", () => api.leaveRequests({ employee_id: emp }));
  const team = useResource(`leave:team:${today}`, () => api.teamAbsences({ from: today, to: addDays(today, 30) }));
  const [open, setOpen] = useState(false);
  const [pick, setPick] = useState<{ from: string; to: string } | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const online = useOnline();

  const typeName = (code: string) => {
    const x = types.data?.find((y) => y.code === code);
    return x ? (lang === "ar" ? x.name_ar : x.name_fr) : code;
  };
  const main = bal.data?.find((b) => b.code === "annual") ?? bal.data?.[0];

  async function withdraw(id: string) {
    setBusyId(id);
    try {
      await api.cancelLeave(id);
      toast(t("withdrawn"));
      invalidate("leave:", "plan:");
    } catch (e) {
      // No answer: the withdrawal may or may not have reached the server. Reload the list so the employee sees which.
      toast(e instanceof ApiError ? errorText(e, t) : t("maybe_sent"), "danger");
      if (!(e instanceof ApiError)) invalidate("leave:");
    } finally {
      setBusyId(null);
    }
  }

  const mine = (reqs.data ?? []).filter((r) => r.status === "approved" || r.status === "pending");
  const marks = (day: string) => {
    const own = mine.find((r) => r.start_date <= day && r.end_date >= day);
    return { state: own?.status as "approved" | "pending" | undefined, people: team.data?.filter((a) => a.start_date <= day && a.end_date >= day && a.employee_id !== emp).length ?? 0 };
  };

  return (
    <>
      <Head icon="leave" title={main ? news.daysLeft(main.balance, lang) : t("leave_title")} sub={main ? typeName(main.code) : undefined} />
      <DataAge at={reqs.updatedAt} error={reqs.error} />
      {!online && <Notice tone="warning" icon="offline">{t("offline_needed")}</Notice>}
      {!bal.data ? (
        <Skeleton h={96} />
      ) : main ? (
        <View style={{ gap: 12 }}>
          <View style={{ flexDirection: "row", alignItems: "baseline", flexWrap: "wrap", columnGap: 12 }}>
            <Num size={48}>{fmt.count(main.balance, lang)}</Num>
            <Txt tone="ink2">{t("days_left")}</Txt>
          </View>
          <Balance left={main.balance} pending={main.pending} all={main.accrued + main.adjusted} />
          {main.pending > 0 && (
            <Row gap={8}>
              <View style={{ width: 14, height: 14, backgroundColor: c.amber }} />
              <Txt v="small" tone="ink2">{`${fmt.days(main.pending, lang)} ${t("pending_days")}`}</Txt>
            </Row>
          )}
        </View>
      ) : null}

      <View style={{ gap: 14 }}>
        <Month today={today} from={pick?.from ?? null} to={pick?.to ?? null} marks={marks} onPick={(from, to) => setPick(pick && pick.from === from && pick.to === to ? null : { from, to })} />
        <Legend
          items={[
            { mark: <View style={{ width: 14, height: 14, borderWidth: 1.5, borderColor: c.blueText, backgroundColor: c.tile }} />, label: t("st_approved") },
            { mark: <View style={{ width: 14, height: 14, borderWidth: 1.5, borderStyle: "dashed", borderColor: c.blueText, backgroundColor: c.tile }} />, label: t("st_pending") },
            { mark: <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: c.blueText }} />, label: t("colleague_off") },
          ]}
        />
        <Txt v="small" tone="ink2">{pick ? range(pick.from, pick.to, lang) : t("pick_days")}</Txt>
        <Button size="l" icon={pick ? "publish" : "plus"} label={t(pick ? "request_days" : "request_leave")} onPress={() => setOpen(true)} disabled={!online} />
      </View>

      <Group title={t("my_requests")}>
        {!reqs.data ? (
          <Skeleton h={56} />
        ) : reqs.data.length === 0 ? (
          <Empty icon="leave" text={t("no_requests")} />
        ) : (
          reqs.data.map((r, i) => (
            <Line key={r.id} first={i === 0}>
              <Row gap={12} style={{ alignItems: "flex-start" }}>
                <Tile icon={typeIcon(r.code)} size={40} />
                <View style={{ flex: 1 }}>
                  <Txt w="bold">{range(r.start_date, r.end_date, lang)}</Txt>
                  <Txt v="small" tone="ink2">{`${typeName(r.code)} · ${r.half_day ? t("half_day") : fmt.days(r.days, lang)}`}</Txt>
                  {r.decision_note ? <Txt v="small" tone="ink2">{r.decision_note}</Txt> : null}
                </View>
                <Status status={r.status} />
              </Row>
              {(r.status === "pending" || (r.status === "approved" && r.start_date > today)) && (
                <Button kind="quiet" size="s" icon="undo" label={t("withdraw")} busy={busyId === r.id} disabled={!online} onPress={() => void withdraw(r.id)} style={{ alignSelf: "flex-start", marginStart: 40 }} />
              )}
            </Line>
          ))
        )}
      </Group>

      {!!team.data?.length && (
        <Group title={t("team_off")}>
          {team.data.map((a, i) => (
            <Line key={`${a.employee_id}${a.start_date}`} first={i === 0}>
              <Row gap={12}>
                <Who name={`${a.first_name} ${a.last_name}`} />
                <Txt w="semibold" style={{ flex: 1 }}>{own(`${a.first_name} ${a.last_name.slice(0, 1)}.`)}</Txt>
                <Txt v="small" tone="ink2">{a.start_date === a.end_date ? fmt.shortDate(a.start_date, lang) : `${fmt.shortDate(a.start_date, lang)} – ${fmt.shortDate(a.end_date, lang)}`}</Txt>
              </Row>
            </Line>
          ))}
        </Group>
      )}

      <RequestSheet open={open} pick={pick} types={types.data ?? []} onClose={() => setOpen(false)} onSent={() => {
        setOpen(false);
        setPick(null);
        invalidate("leave:", "plan:");
      }} />
    </>
  );
}

/** "lundi 4 janvier" or "4 janvier – 8 janvier". */
const range = (a: string, b: string, lang: "fr" | "ar") => (a === b ? fmt.longDate(a, lang) : `${fmt.longDate(a, lang, false)} – ${fmt.longDate(b, lang, false)}`);

/** One square per day of leave earned: blue is left, amber waits for an answer, empty is taken. */
function Balance({ left, pending, all }: { left: number; pending: number; all: number }) {
  const c = usePalette();
  const n = Math.ceil(Math.max(all, left));
  if (n < 1 || n > 31) return null;
  const part = (v: number, i: number) => `${Math.min(1, Math.max(0, v - i)) * 100}%` as const;
  return (
    <View style={{ flexDirection: "row", gap: 3 }} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {Array.from({ length: n }, (_, i) => (
        <View key={i} style={{ flex: 1, height: 20, borderWidth: i < left ? 0 : 1, borderColor: c.line2 }}>
          <View style={{ position: "absolute", top: 0, bottom: 0, start: 0, width: part(left, i), backgroundColor: c.amber }} />
          <View style={{ position: "absolute", top: 0, bottom: 0, start: 0, width: part(left - pending, i), backgroundColor: c.blue }} />
        </View>
      ))}
    </View>
  );
}

function RequestSheet({ open, pick, types, onClose, onSent }: { open: boolean; pick: { from: string; to: string } | null; types: LeaveType[]; onClose: () => void; onSent: () => void }) {
  const api = useApi();
  const { me } = useSession();
  const { t, lang } = useLang();
  const toast = useToast();
  const t1 = addDays(tunisNow().date, 1);
  // Next working day (Sunday is the weekly rest day).
  const tomorrow = new Date(`${t1}T12:00:00Z`).getUTCDay() === 0 ? addDays(t1, 1) : t1;
  const [chosen, setChosen] = useState<string | null>(null);
  // Until one is chosen: the yearly leave, or the first type this company has.
  const code = chosen ?? (types.find((x) => x.code === "annual") ?? types[0])?.code ?? null;
  const [start, setStart] = useState(tomorrow);
  const [end, setEnd] = useState(tomorrow);
  const [half, setHalf] = useState(false);
  const [reason, setReason] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const online = useOnline();
  // The days chosen in the calendar, each time the form opens.
  const [was, setWas] = useState(false);
  if (open !== was) {
    setWas(open);
    if (open) {
      setStart(pick?.from ?? tomorrow);
      setEnd(pick?.to ?? tomorrow);
      setHalf(false);
      setErr(null);
    }
  }

  async function send() {
    if (end < start) return setErr(t("invalid_dates"));
    if (!code) return;
    setBusy(true);
    setErr(null);
    try {
      await api.requestLeave({ employee_id: me?.employee_id ?? undefined, leave_type: code, start_date: start, end_date: half ? start : end, half_day: half, reason: reason.trim() || undefined });
      toast(t("leave_sent"));
      setReason("");
      onSent();
    } catch (e) {
      // What was typed stays in the form. Without an answer we cannot know if the request arrived:
      // the list is reloaded and the employee is told to check it before sending again.
      setErr(e instanceof ApiError ? errorText(e, t) : t("maybe_sent"));
      if (!(e instanceof ApiError)) invalidate("leave:");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Sheet open={open} onClose={onClose} title={t("request_leave")} icon="leave">
      <View style={{ gap: 6 }}>
        <Txt v="small" w="bold">{t("leave_type")}</Txt>
        <Pick value={code} onChange={setChosen} options={types.map((x) => ({ value: x.code, icon: typeIcon(x.code), label: lang === "ar" ? x.name_ar : x.name_fr }))} />
      </View>
      <DateStepper label={t("from")} value={start} min={t1} onChange={(d) => {
        setStart(d);
        if (end < d) setEnd(d);
      }} />
      {!half && <DateStepper label={t("to")} value={end} min={start} onChange={setEnd} />}
      <Toggle label={t("half_day")} value={half} onChange={setHalf} />
      <Field label={t("reason_opt")} value={reason} onChangeText={setReason} multiline maxLength={300} />
      {err && <Notice tone="danger">{err}</Notice>}
      {!online && <Notice tone="warning" icon="offline">{t("offline_needed")}</Notice>}
      <Button size="l" icon="publish" label={t("send")} busy={busy} disabled={!online || !code} onPress={() => void send()} />
    </Sheet>
  );
}

/** A date picked with big buttons: works with gloves and needs no native picker. */
function DateStepper({ label, value, min, onChange }: { label: string; value: string; min: string; onChange: (d: string) => void }) {
  const { t, lang } = useLang();
  const c = usePalette();
  const btn = (n: 1 | -1) => {
    const d = addDays(value, n);
    const off = d < min;
    return (
      <Pressable accessibilityRole="button" accessibilityLabel={t(n > 0 ? "day_after" : "day_before")} accessibilityState={{ disabled: off }} disabled={off} onPress={() => onChange(d)}
        style={({ pressed }) => ({ width: 50, height: 48, alignItems: "center", justifyContent: "center", backgroundColor: pressed ? c.tile : c.ground, borderColor: c.line2, borderStartWidth: n > 0 ? 1 : 0, borderEndWidth: n < 0 ? 1 : 0 })}>
        <Icon name={n > 0 ? "next" : "prev"} size={20} color={off ? c.line2 : c.ink} />
      </Pressable>
    );
  };
  return (
    <View style={{ gap: 6 }}>
      <Txt v="small" w="bold">{label}</Txt>
      <View style={{ flexDirection: "row", alignItems: "center", borderWidth: 1, borderColor: c.line2 }}>
        {btn(-1)}
        <Txt w="semibold" center style={{ flex: 1 }}>{fmt.longDate(value, lang)}</Txt>
        {btn(1)}
      </View>
    </View>
  );
}
