/* What is on the phone and what the server has confirmed, said plainly:
   punches waiting to be sent, a session to renew, punches the server refused,
   and when the phone last heard from the server. */
import { useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { View } from "react-native";
import { ApiError } from "../../vendor/api-client/index.ts";
import { errorText } from "../api/errors";
import { useLang } from "../i18n/lang";
import { fmt, type Key, type Lang } from "../i18n/strings";
import { hhmm, localOf, tunisNow } from "../lib/time";
import { useOnline } from "../offline/net";
import { dismiss, flush, useOutbox } from "../offline/outbox";
import { useServerClock } from "../offline/serverClock";
import { useSession } from "../state/session";
import { Icon } from "./icons";
import { Button, Notice, Row, Txt, ltr } from "./kit";
import { space, usePalette } from "./theme";

/** "14:05" today, "20 déc. 14:05" another day (company time). */
export function stamp(ms: number, lang: Lang): string {
  const at = tunisNow(ms);
  const time = ltr(hhmm(at.minute));
  return at.date === tunisNow().date ? time : `${fmt.shortDate(at.date, lang)} ${time}`;
}

/** "14:05" for today, "20 déc. 14:05" for another day. */
function when(at: { date: string; minute: number }, lang: Lang): string {
  const time = ltr(hhmm(at.minute));
  return at.date === tunisNow().date ? time : `${fmt.shortDate(at.date, lang)} ${time}`;
}

/** The session was refused by the server, on a read or on a punch. */
export function useNeedsLogin() {
  const { needsLogin } = useSession();
  const box = useOutbox();
  return needsLogin || box.needsLogin;
}

/** Punches wait on the phone and it is worth saying: there is no network, or they have waited. During a normal
    clock-in a punch is in the queue for a few seconds (position, then the send): nothing is said then. */
export function useWaiting() {
  const box = useOutbox();
  const online = useOnline();
  const unsent = box.unsent > 0;
  const [waited, setWaited] = useState(false);
  useEffect(() => {
    if (!unsent) return setWaited(false);
    const id = setTimeout(() => setWaited(true), 15_000);
    return () => clearTimeout(id);
  }, [unsent]);
  return unsent && (!online || waited);
}

/** The profile's full account: what is wrong, what waits, and when the server last answered. */
export function SyncPanel() {
  const { t, lang } = useLang();
  const box = useOutbox();
  const clock = useServerClock();
  const needsLogin = useNeedsLogin();
  const c = usePalette();
  return (
    <View style={{ gap: space.s }}>
      <SyncProblems />
      {needsLogin ? null : box.unsent > 0 ? (
        <SyncWaiting />
      ) : !box.loaded ? (
        <Txt v="small" tone="ink2">{t("sync_loading")}</Txt>
      ) : box.refused.length === 0 ? (
        <Row gap={space.s}>
          <Icon name="check" size={20} color={c.green} />
          <Txt v="small" style={{ flex: 1 }}>{t("sync_all_sent")}</Txt>
        </Row>
      ) : null}
      {box.loaded && <Txt v="caption" tone="ink2">{clock.last_contact ? `${t("sync_last")} ${stamp(clock.last_contact, lang)}` : t("sync_never")}</Txt>}
    </View>
  );
}

/** Punches on the phone that are not sent yet. */
export function SyncWaiting() {
  const { t, lang } = useLang();
  const box = useOutbox();
  const online = useOnline();
  return (
    <Notice
      tone="info"
      icon="phone"
      title={fmt.queued(box.unsent, lang)}
      action={<Button kind="quiet" icon="sync" label={t("sync_now")} busy={box.syncing} onPress={() => void flush({ manual: true })} size="s" style={{ alignSelf: "flex-start", marginStart: -8 }} />}
    >
      {box.syncing && online ? t("syncing") : box.lastError && online ? t("sync_retry") : t("saved_offline")}
    </Notice>
  );
}

/** What the employee has to know or do about their punches. Nothing at all when all is well. */
export function SyncProblems() {
  const { t, lang } = useLang();
  const router = useRouter();
  const box = useOutbox();
  const clock = useServerClock();
  const needsLogin = useNeedsLogin();
  const skewMin = Math.round(Math.abs(clock.offset_ms) / 60_000);
  if (!box.storageProblem && !needsLogin && !box.blocked.length && !box.held.length && !box.refused.length && skewMin === 0 && box.others === 0) return null;

  return (
    <View style={{ gap: space.s }}>
      {/* The phone could not read or write its storage: said first, a punch may only be in memory. */}
      {box.storageProblem && <Notice tone="danger">{t(box.storageProblem === "corrupt" ? "storage_corrupt" : "storage_write")}</Notice>}

      {needsLogin && (
        <Notice tone="warning" title={t("relogin_title")} action={<Button icon="lock" label={t("relogin")} onPress={() => router.push("/connect?relogin=1")} style={{ marginTop: space.s }} />}>
          {box.unsent > 0 ? `${t("relogin_text")} (${box.unsent})` : t("relogin_text")}
        </Notice>
      )}

      {box.blocked.map((q) => {
        const at = localOf(q.occurred_at);
        return (
          <Notice key={q.client_id} tone="danger" title={`${t(`dir_${q.direction}` as Key)} ${when(at, lang)} · ${t("blocked_title")}`}>
            {`${t(q.blocked?.reason === "invalid" ? "blocked_invalid_text" : "blocked_text")}${q.blocked?.status ? ` (${ltr(`HTTP ${q.blocked.status}`)})` : ""}`}
          </Notice>
        );
      })}

      {box.held.map((q) => {
        const at = q.server?.local_date && q.server.local_min !== undefined ? { date: q.server.local_date, minute: q.server.local_min } : localOf(q.occurred_at);
        return (
          <Notice
            key={q.client_id}
            tone="warning"
            title={`${t(`dir_${q.direction}` as Key)} ${when(at, lang)} · ${t("held")}`}
            action={<Button kind="quiet" label={t("remove")} onPress={() => void dismiss(q.client_id)} size="s" style={{ alignSelf: "flex-start", marginStart: -8 }} />}
          >
            {t("held_text")}
          </Notice>
        );
      })}

      {box.refused.map((q) => {
        const at = localOf(q.occurred_at);
        const why = q.refusal ? errorText(new ApiError(q.refusal.status, q.refusal.code, "", q.refusal.details), t) : t("err_generic");
        return (
          <Notice
            key={q.client_id}
            tone="danger"
            title={`${t(`dir_${q.direction}` as Key)} ${when(at, lang)} · ${t("refused_title")}`}
            action={<Button kind="quiet" label={t("remove")} onPress={() => void dismiss(q.client_id)} size="s" style={{ alignSelf: "flex-start", marginStart: -8 }} />}
          >
            {`${why} ${t("refused_help")}`}
          </Notice>
        );
      })}

      {skewMin > 0 && <Notice tone="warning">{`${t("clock_skew")} (${ltr(`${clock.offset_ms > 0 ? "+" : "−"}${skewMin} min`)})`}</Notice>}

      {box.others > 0 && <Txt v="caption" tone="ink2">{fmt.othersQueued(box.others, lang)}</Txt>}
    </View>
  );
}

/** Under a screen's title when its data could not be refreshed: how old the copy on the phone is. */
export function DataAge({ at, error }: { at: number | null; error?: unknown }) {
  const { t, lang } = useLang();
  const online = useOnline();
  if (!at || (online && !error)) return null;
  return (
    <Row gap={space.s}>
      <Icon name="offline" size={18} />
      <Txt v="caption" tone="ink2" style={{ flex: 1 }}>{`${t(online ? "data_old" : "data_from")} ${stamp(at, lang)}`}</Txt>
    </Row>
  );
}
