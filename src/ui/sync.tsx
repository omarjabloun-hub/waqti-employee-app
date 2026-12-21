/* What is on the phone and what the server has confirmed, said plainly:
   punches waiting to be sent, a session to renew, punches the server refused,
   and when the phone last heard from the server. */
import { useRouter } from "expo-router";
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

export function SyncPanel({ always = false }: { always?: boolean }) {
  const { t, lang } = useLang();
  const router = useRouter();
  const box = useOutbox();
  const clock = useServerClock();
  const needsLogin = useNeedsLogin();
  const online = useOnline();
  const c = usePalette();
  const skewMin = Math.round(Math.abs(clock.offset_ms) / 60_000);

  return (
    <View style={{ gap: space.s }}>
      {/* The phone could not read or write its storage: said first, a punch may only be in memory. */}
      {box.storageProblem && <Notice tone="danger">{t(box.storageProblem === "corrupt" ? "storage_corrupt" : "storage_write")}</Notice>}

      {needsLogin ? (
        <Notice tone="warning" title={t("relogin_title")} action={<Button label={t("relogin")} onPress={() => router.push("/connect?relogin=1")} style={{ marginTop: space.s }} />}>
          {box.unsent > 0 ? `${t("relogin_text")} (${box.unsent})` : t("relogin_text")}
        </Notice>
      ) : box.unsent > 0 ? (
        <Notice
          tone="info"
          title={`${box.unsent} ${t("queued_n")}`}
          action={<Button kind="ghost" icon="sync" label={t("sync_now")} busy={box.syncing} onPress={() => void flush({ manual: true })} style={{ alignSelf: "flex-start", paddingHorizontal: 0 }} />}
        >
          {box.syncing && online ? t("syncing") : box.lastError && online ? t("sync_retry") : t("saved_offline")}
        </Notice>
      ) : always && !box.loaded ? (
        <Txt v="small" tone="textMuted">{t("sync_loading")}</Txt>
      ) : always && box.refused.length === 0 ? (
        <Row gap={space.s}>
          <Icon name="check" size={18} color={c.success} />
          <Txt v="small" style={{ flex: 1 }}>{t("sync_all_sent")}</Txt>
        </Row>
      ) : null}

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
            action={<Button kind="ghost" label={t("remove")} onPress={() => void dismiss(q.client_id)} style={{ alignSelf: "flex-start", paddingHorizontal: 0 }} />}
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
            action={<Button kind="ghost" label={t("remove")} onPress={() => void dismiss(q.client_id)} style={{ alignSelf: "flex-start", paddingHorizontal: 0 }} />}
          >
            {`${why} ${t("refused_help")}`}
          </Notice>
        );
      })}

      {skewMin > 0 && <Notice tone="warning">{`${t("clock_skew")} (${ltr(`${clock.offset_ms > 0 ? "+" : "−"}${skewMin} min`)})`}</Notice>}

      {box.others > 0 && <Txt v="caption" tone="textMuted">{`${box.others} ${t("others_pending")}`}</Txt>}

      {(always || box.unsent > 0 || needsLogin) && box.loaded && (
        <Txt v="caption" tone="textMuted">{clock.last_contact ? `${t("sync_last")} ${stamp(clock.last_contact, lang)}` : t("sync_never")}</Txt>
      )}
    </View>
  );
}

/** Under a screen's title when its data could not be refreshed: how old the copy on the phone is. */
export function DataAge({ at, error }: { at: number | null; error?: unknown }) {
  const { t, lang } = useLang();
  const c = usePalette();
  const online = useOnline();
  if (!at || (online && !error)) return null;
  return (
    <Row gap={space.s}>
      <Icon name="offline" size={16} color={c.textMuted} />
      <Txt v="caption" tone="textMuted" style={{ flex: 1 }}>{`${t(online ? "data_old" : "data_from")} ${stamp(at, lang)}`}</Txt>
    </Row>
  );
}
