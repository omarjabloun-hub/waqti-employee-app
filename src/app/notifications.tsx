import { useEffect } from "react";
import { View } from "react-native";
import type { Notification } from "../../vendor/api-client/index.ts";
import { useLang } from "../i18n/lang";
import { fmt, type Key } from "../i18n/strings";
import { localOf, hhmm } from "../lib/time";
import { invalidate, useResource } from "../state/resource";
import { useApi } from "../state/session";
import type { IconName } from "../ui/icons";
import { Empty, Line, Row, Screen, Skeleton, Tile, Txt, ltr, type Tone } from "../ui/kit";
import { DataAge } from "../ui/sync";
import { usePalette } from "../ui/theme";

type News = { title: string; sub: string; icon: IconName; tone: Tone };
function text(n: Notification, t: (k: Key) => string, lang: "fr" | "ar"): News {
  const p = n.payload as Record<string, string | undefined>;
  const span = (a?: string, b?: string) => (a ? (b && b !== a ? `${fmt.shortDate(a, lang)} – ${fmt.shortDate(b, lang)}` : fmt.shortDate(a, lang)) : "");
  switch (n.kind) {
    case "leave_decided":
      return { title: t(p.status === "approved" ? "n_leave_approved" : p.status === "cancelled" ? "n_leave_cancelled" : "n_leave_rejected"), sub: span(p.start_date, p.end_date), icon: "leave", tone: p.status === "approved" ? "success" : p.status === "cancelled" ? "neutral" : "danger" };
    case "fix.approved":
    case "fix.rejected":
      return { title: t(n.kind === "fix.approved" ? "n_fix_approved" : "n_fix_rejected"), sub: [p.day ? fmt.longDate(p.day, lang, false) : "", ltr(p.time ?? "")].filter(Boolean).join(" · "), icon: "history", tone: n.kind === "fix.approved" ? "success" : "danger" };
    case "schedule_published":
      return { title: t("n_shifts_published"), sub: span(p.from, p.to), icon: "planning", tone: "info" };
    case "open_shift.published":
      return { title: t("n_open_shift"), sub: `${p.day ? fmt.longDate(p.day, lang) : ""} · ${ltr(`${p.start ?? ""}–${p.end ?? ""}`)}`, icon: "plus", tone: "info" };
    case "document.shared":
      return { title: t("n_doc_shared"), sub: p.name ?? "", icon: "document", tone: "info" };
    default:
      return { title: t("n_other"), sub: "", icon: "info", tone: "neutral" };
  }
}

export default function Notifications() {
  const api = useApi();
  const { t, lang } = useLang();
  const c = usePalette();
  const list = useResource("notifications", () => api.notifications());
  const unread = list.data?.some((n) => !n.read);
  useEffect(() => {
    if (unread) {
      const id = setTimeout(() => void api.markAllRead().then(() => invalidate("notifications")).catch(() => undefined), 1500);
      return () => clearTimeout(id);
    }
  }, [unread, api]);
  return (
    <Screen title={t("notifications")} onRefresh={() => void list.reload()} refreshing={list.loading && !!list.data}>
      <DataAge at={list.updatedAt} error={list.error} />
      {!list.data ? (
        <Skeleton h={160} />
      ) : list.data.length === 0 ? (
        <Empty icon="bell" text={t("no_notifications")} />
      ) : (
        <View>
          {list.data.map((n, i) => {
            const x = text(n, t, lang);
            const at = localOf(n.created_at);
            return (
              <Line key={n.id} first={i === 0}>
                <Row gap={12} style={{ alignItems: "flex-start" }}>
                  <Tile icon={x.icon} tone={x.tone} size={40} />
                  <View style={{ flex: 1 }}>
                    <Txt w={n.read ? "regular" : "bold"}>{x.title}</Txt>
                    {!!x.sub && <Txt v="small" tone="ink2">{x.sub}</Txt>}
                    <Txt v="caption" tone="ink2">{`${fmt.shortDate(at.date, lang)} ${ltr(hhmm(at.minute))}`}</Txt>
                  </View>
                  {!n.read && <View accessible accessibilityRole="image" accessibilityLabel={t("unread")} style={{ width: 10, height: 10, backgroundColor: c.blueText, marginTop: 8 }} />}
                </Row>
              </Line>
            );
          })}
        </View>
      )}
    </Screen>
  );
}
