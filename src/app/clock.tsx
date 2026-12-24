/* Home: the clock, the plan, the hours and the leave on one continuous page. */
import { Redirect, useRouter } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { View } from "react-native";
import { useLang } from "../i18n/lang";
import { fmt } from "../i18n/strings";
import { useOnline } from "../offline/net";
import { useOutbox } from "../offline/outbox";
import ClockScreen from "../screens/Clock";
import HoursScreen from "../screens/Hours";
import LeaveScreen from "../screens/Leave";
import PlanningScreen from "../screens/Planning";
import { reloadAll, useResource } from "../state/resource";
import { useApi, useSession } from "../state/session";
import { Flow } from "../ui/Flow";
import { BarButton, Strip } from "../ui/kit";
import { Logo } from "../ui/Logo";
import { useNeedsLogin } from "../ui/sync";

export default function Home() {
  const { session } = useSession();
  return session ? <Page demo={session.mode === "demo"} /> : <Redirect href="/welcome" />;
}

function Page({ demo }: { demo: boolean }) {
  const { t, lang } = useLang();
  const router = useRouter();
  const needsLogin = useNeedsLogin();
  const online = useOnline();
  const box = useOutbox();
  const [refreshing, setRefreshing] = useState(false);
  // A punch is in the queue for a few seconds during a normal clock-in
  // (position, then the send): only say so once it has waited.
  const [waited, setWaited] = useState(false);
  const unsent = box.unsent > 0;
  useEffect(() => {
    if (!unsent) return setWaited(false);
    const id = setTimeout(() => setWaited(true), 15_000);
    return () => clearTimeout(id);
  }, [unsent]);

  // The outbox itself is opened by the session (state/session.tsx): here we only say what it holds.
  const banners = (
    <>
      {demo && <Strip tone="info" icon="info" text={t("demo_banner")} />}
      {needsLogin && <Strip tone="warning" icon="lock" text={t("relogin_banner")} onPress={() => router.push("/connect?relogin=1")} />}
      {!online && <Strip tone="warning" icon="offline" text={t("offline_banner")} />}
      {online && !needsLogin && waited && <Strip tone="warning" icon="sync" text={fmt.queued(box.unsent, lang)} />}
    </>
  );

  return (
    <Flow
      top={
        <>
          <Logo size={23} />
          <View style={{ flex: 1 }} />
          <TopActions />
        </>
      }
      banners={banners}
      refreshing={refreshing}
      onRefresh={() => {
        setRefreshing(true);
        void reloadAll().finally(() => setRefreshing(false));
      }}
      parts={[
        { id: "clock", icon: "in", label: t("tab_clock"), content: <ClockScreen />, pieces: true },
        { id: "planning", icon: "planning", label: t("tab_plan"), content: <PlanningScreen /> },
        { id: "hours", icon: "history", label: t("tab_hours"), content: <HoursScreen /> },
        { id: "leave", icon: "leave", label: t("tab_leave"), content: <LeaveScreen /> },
      ]}
    />
  );
}

function TopActions() {
  const api = useApi();
  const router = useRouter();
  const { t } = useLang();
  const notes = useResource("notifications", () => api.notifications());
  const online = useOnline();
  const last = useRef(0);
  if (notes.data) last.current = notes.data.filter((n) => !n.read).length;
  const unread = last.current;
  const reload = notes.reload;
  useEffect(() => {
    if (online) void reload();
  }, [online, reload]);
  return (
    <View style={{ flexDirection: "row", marginEnd: -10 }}>
      <BarButton name="bell" label={t("notifications")} badge={unread} onPress={() => router.push("/notifications")} />
      <BarButton name="user" label={t("profile")} onPress={() => router.push("/profile")} />
    </View>
  );
}
