/* Congés: balance, my requests (withdraw), new request, colleagues off. */
import { useState } from "react";
import { Pressable, Switch, View } from "react-native";
import { ApiError, type LeaveType } from "../../../vendor/api-client/index.ts";
import { errorText } from "../../api/errors";
import { useLang } from "../../i18n/lang";
import { fmt, type Key } from "../../i18n/strings";
import { addDays, tunisNow } from "../../lib/time";
import { useOnline } from "../../offline/net";
import { invalidate, useResource } from "../../state/resource";
import { useApi, useSession } from "../../state/session";
import { HeaderActions } from "../../ui/HeaderActions";
import { Icon } from "../../ui/icons";
import { Button, Card, Chip, Divider, Empty, Field, Notice, Row, Screen, Sheet, Skeleton, Txt, useToast } from "../../ui/kit";
import { DataAge } from "../../ui/sync";
import { radius, space, usePalette } from "../../ui/theme";

export default function LeaveScreen() {
  const api = useApi();
  const { me } = useSession();
  const { t, lang } = useLang();
  const toast = useToast();
  const emp = me?.employee_id ?? undefined;
  const today = tunisNow().date;
  const types = useResource("leave:types", () => api.leaveTypes());
  const bal = useResource("leave:balances", () => api.balances(emp));
  const reqs = useResource("leave:requests", () => api.leaveRequests({ employee_id: emp }));
  const team = useResource(`leave:team:${today}`, () => api.teamAbsences({ from: today, to: addDays(today, 30) }));
  const [open, setOpen] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const online = useOnline();

  const typeName = (code: string) => {
    const x = types.data?.find((y) => y.code === code);
    return x ? (lang === "ar" ? x.name_ar : x.name_fr) : code;
  };
  const main = bal.data?.find((b) => b.code === "CA") ?? bal.data?.[0];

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

  return (
    <Screen title={t("leave_title")} right={<HeaderActions />} onRefresh={() => invalidate("leave:")} refreshing={reqs.loading && !!reqs.data}>
      <DataAge at={reqs.updatedAt} error={reqs.error} />
      {!online && <Notice tone="warning">{t("offline_needed")}</Notice>}
      {!bal.data ? (
        <Skeleton h={110} />
      ) : main ? (
        <Card title={`${t("balance")} · ${typeName(main.code)}`}>
          <Row>
            <Txt v="h1" w="semibold" num style={{ flex: 1 }}>{fmt.days(main.balance, lang)}</Txt>
            {main.pending > 0 && <Chip tone="warning" label={`${fmt.days(main.pending, lang)} ${t("pending_days")}`} />}
          </Row>
        </Card>
      ) : null}
      <Button size="l" icon="plus" label={t("request_leave")} onPress={() => setOpen(true)} disabled={!online} />

      <Card title={t("my_requests")}>
        {!reqs.data ? (
          <Skeleton h={48} />
        ) : reqs.data.length === 0 ? (
          <Empty text={t("no_requests")} />
        ) : (
          reqs.data.map((r, i) => (
            <View key={r.id} style={{ gap: space.xs }}>
              {i > 0 && <Divider />}
              <Row style={{ paddingTop: space.s }}>
                <Txt w="semibold" style={{ flex: 1 }}>{typeName(r.code)}</Txt>
                <Chip tone={r.status === "approved" ? "success" : r.status === "rejected" ? "danger" : r.status === "pending" ? "warning" : "neutral"} label={t(`st_${r.status}` as Key)} />
              </Row>
              <Row style={{ paddingBottom: space.s }}>
                <Txt v="small" tone="textMuted" style={{ flex: 1 }}>
                  {r.start_date === r.end_date ? fmt.longDate(r.start_date, lang) : `${fmt.longDate(r.start_date, lang, false)} → ${fmt.longDate(r.end_date, lang, false)}`}
                  {` · ${r.half_day ? t("half_day") : fmt.days(r.days, lang)}`}
                </Txt>
                {(r.status === "pending" || (r.status === "approved" && r.start_date > today)) && (
                  <Button kind="ghost" label={t("withdraw")} busy={busyId === r.id} disabled={!online} onPress={() => void withdraw(r.id)} />
                )}
              </Row>
              {r.decision_note ? <Txt v="small" tone="textMuted">{r.decision_note}</Txt> : null}
            </View>
          ))
        )}
      </Card>

      {!!team.data?.length && (
        <Card title={t("team_off")}>
          {team.data.map((a) => (
            <Row key={`${a.employee_id}${a.start_date}`} style={{ minHeight: 36 }}>
              <Txt v="small" style={{ flex: 1 }}>{`${a.first_name} ${a.last_name.slice(0, 1)}.`}</Txt>
              <Txt v="small" tone="textMuted">{a.start_date === a.end_date ? fmt.shortDate(a.start_date, lang) : `${fmt.shortDate(a.start_date, lang)} → ${fmt.shortDate(a.end_date, lang)}`}</Txt>
            </Row>
          ))}
        </Card>
      )}

      <RequestSheet open={open} types={types.data ?? []} onClose={() => setOpen(false)} onSent={() => {
        setOpen(false);
        invalidate("leave:", "plan:");
      }} />
    </Screen>
  );
}

function RequestSheet({ open, types, onClose, onSent }: { open: boolean; types: LeaveType[]; onClose: () => void; onSent: () => void }) {
  const api = useApi();
  const { me } = useSession();
  const { t, lang } = useLang();
  const toast = useToast();
  const c = usePalette();
  const t1 = addDays(tunisNow().date, 1);
  // Next working day (Sunday is the weekly rest day).
  const tomorrow = new Date(`${t1}T12:00:00Z`).getUTCDay() === 0 ? addDays(t1, 1) : t1;
  const [code, setCode] = useState("CA");
  const [start, setStart] = useState(tomorrow);
  const [end, setEnd] = useState(tomorrow);
  const [half, setHalf] = useState(false);
  const [reason, setReason] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const online = useOnline();

  async function send() {
    if (end < start) return setErr(t("invalid_dates"));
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
    <Sheet open={open} onClose={onClose} title={t("request_leave")}>
      <View style={{ gap: space.s }}>
        <Txt v="small" tone="textMuted">{t("leave_type")}</Txt>
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: space.s }}>
          {types.map((x) => {
            const on = x.code === code;
            return (
              <Pressable
                key={x.id}
                accessibilityRole="radio"
                accessibilityState={{ selected: on }}
                onPress={() => setCode(x.code)}
                style={{ paddingHorizontal: space.m, minHeight: 40, justifyContent: "center", borderRadius: radius.round, borderWidth: 1, borderColor: on ? c.primary : c.border, backgroundColor: on ? c.primarySoft : c.layer }}
              >
                <Txt v="small" w={on ? "semibold" : "regular"} tone={on ? "primary" : "text"}>{lang === "ar" ? x.name_ar : x.name_fr}</Txt>
              </Pressable>
            );
          })}
        </View>
      </View>
      <DateStepper label={t("from")} value={start} min={tomorrow} onChange={(d) => {
        setStart(d);
        if (end < d) setEnd(d);
      }} />
      {!half && <DateStepper label={t("to")} value={end} min={start} onChange={setEnd} />}
      <Row>
        <Txt style={{ flex: 1 }}>{t("half_day")}</Txt>
        <Switch value={half} onValueChange={setHalf} trackColor={{ true: c.primary, false: c.border }} accessibilityLabel={t("half_day")} />
      </Row>
      <Field label={t("reason_opt")} value={reason} onChangeText={setReason} multiline maxLength={300} />
      {err && <Notice tone="danger">{err}</Notice>}
      {!online && <Notice tone="warning">{t("offline_needed")}</Notice>}
      <Button size="l" label={t("send")} busy={busy} disabled={!online} onPress={() => void send()} />
    </Sheet>
  );
}

/** A date picked with big − / + buttons: works with gloves and needs no native picker. */
function DateStepper({ label, value, min, onChange }: { label: string; value: string; min: string; onChange: (d: string) => void }) {
  const { lang, rtl } = useLang();
  const c = usePalette();
  const step = (n: number) => {
    const d = addDays(value, n);
    if (d >= min) onChange(d);
  };
  const btn = (n: number, icon: "chevronBack" | "chevron", a11y: string) => (
    <Pressable accessibilityRole="button" accessibilityLabel={a11y} onPress={() => step(n)} hitSlop={6}
      style={{ width: 48, height: 48, borderRadius: radius.m, backgroundColor: c.layerAlt, alignItems: "center", justifyContent: "center" }}>
      <View style={rtl ? { transform: [{ scaleX: -1 }] } : undefined}><Icon name={icon} color={c.text} /></View>
    </Pressable>
  );
  return (
    <View style={{ gap: space.xs }}>
      <Txt v="small" tone="textMuted">{label}</Txt>
      <Row gap={space.m}>
        {btn(-1, "chevronBack", "-1")}
        <Txt w="semibold" center style={{ flex: 1 }}>{fmt.longDate(value, lang)}</Txt>
        {btn(1, "chevron", "+1")}
      </Row>
    </View>
  );
}
