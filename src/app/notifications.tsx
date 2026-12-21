import { useEffect } from "react";
import type { Notification } from "../../vendor/api-client/index.ts";
import { useLang } from "../i18n/lang";
import { fmt, type Key } from "../i18n/strings";
import { localOf, hhmm } from "../lib/time";
import { invalidate, useResource } from "../state/resource";
import { useApi } from "../state/session";
import { Card, Divider, Empty, ListItem, Screen, Skeleton } from "../ui/kit";
import { View } from "react-native";
import { DataAge } from "../ui/sync";

function text(n: Notification, t: (k: Key) => string, lang: "fr" | "ar") {
  const p = n.payload as Record<string, string | undefined>;
  const span = (a?: string, b?: string) => (a ? (b && b !== a ? `${fmt.shortDate(a, lang)} → ${fmt.shortDate(b, lang)}` : fmt.shortDate(a, lang)) : "");
  switch (n.kind) {
    case "leave_decided":
      return { title: t(p.status === "approved" ? "n_leave_approved" : p.status === "cancelled" ? "n_leave_cancelled" : "n_leave_rejected"), sub: span(p.start_date, p.end_date) };
    case "fix.approved":
    case "fix.rejected":
      return { title: t(n.kind === "fix.approved" ? "n_fix_approved" : "n_fix_rejected"), sub: `${p.day ?? ""} ${p.time ?? ""}` };
    case "schedule_published":
      return { title: t("n_shifts_published"), sub: span(p.from, p.to) };
    case "open_shift.published":
      return { title: t("n_open_shift"), sub: `${p.day ? fmt.longDate(p.day, lang) : ""} · ${p.start ?? ""}–${p.end ?? ""}` };
    case "document.shared":
      return { title: t("n_doc_shared"), sub: p.name ?? "" };
    default:
      return { title: t("n_other"), sub: "" };
  }
}

export default function Notifications() {
  const api = useApi();
  const { t, lang } = useLang();
  const list = useResource("notifications", () => api.notifications());
  const unread = list.data?.some((n) => !n.read);
  useEffect(() => {
    if (unread) {
      const id = setTimeout(() => void api.markAllRead().then(() => invalidate("notifications")).catch(() => undefined), 1500);
      return () => clearTimeout(id);
    }
  }, [unread, api]);
  return (
    <Screen title={t("notifications")} back onRefresh={() => void list.reload()} refreshing={list.loading && !!list.data}>
      <DataAge at={list.updatedAt} error={list.error} />
      {!list.data ? (
        <Skeleton h={160} />
      ) : list.data.length === 0 ? (
        <Empty text={t("no_notifications")} />
      ) : (
        <Card>
          {list.data.map((n, i) => {
            const x = text(n, t, lang);
            const at = localOf(n.created_at);
            return (
              <View key={n.id}>
                {i > 0 && <Divider />}
                <ListItem icon={n.read ? "bell" : "info"} title={x.title} sub={[x.sub, `${fmt.shortDate(at.date, lang)} ${hhmm(at.minute)}`].filter(Boolean).join(" · ")} />
              </View>
            );
          })}
        </Card>
      )}
    </Screen>
  );
}
