import { useEffect, useState } from "react";
import { Redirect, Tabs, useRouter } from "expo-router";
import { Pressable, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useLang } from "../../i18n/lang";
import type { Key } from "../../i18n/strings";
import { useOnline } from "../../offline/net";
import { useOutbox } from "../../offline/outbox";
import { useSession } from "../../state/session";
import { Icon, type IconName } from "../../ui/icons";
import { BannerProvider, Strip, Txt } from "../../ui/kit";
import { useNeedsLogin } from "../../ui/sync";
import { usePalette } from "../../ui/theme";

const TABS: { name: string; label: Key; icon: IconName }[] = [
  { name: "clock", label: "tab_clock", icon: "clock" },
  { name: "planning", label: "tab_plan", icon: "calendar" },
  { name: "hours", label: "tab_hours", icon: "hours" },
  { name: "leave", label: "tab_leave", icon: "leave" },
];

export default function TabsLayout() {
  const { session } = useSession();
  const router = useRouter();
  const needsLogin = useNeedsLogin();
  const { t } = useLang();
  const c = usePalette();
  const insets = useSafeAreaInsets();
  const online = useOnline();
  const box = useOutbox();
  // A punch is in the queue for a few seconds during a normal clock-in
  // (position, then the send): only say so once it has waited.
  const [waited, setWaited] = useState(false);
  const unsent = box.unsent > 0;
  useEffect(() => {
    if (!unsent) return setWaited(false);
    const id = setTimeout(() => setWaited(true), 15_000);
    return () => clearTimeout(id);
  }, [unsent]);

  if (!session) return <Redirect href="/welcome" />;

  // The outbox itself is opened by the session (state/session.tsx): here we only say what it holds.
  const banners = (
    <>
      {session.mode === "demo" && <Strip tone="info" icon="info" text={t("demo_banner")} />}
      {needsLogin && <Strip tone="warning" icon="alert" text={t("relogin_banner")} onPress={() => router.push("/connect?relogin=1")} />}
      {!online && <Strip tone="warning" icon="offline" text={t("offline_banner")} />}
      {online && !needsLogin && waited && <Strip tone="warning" icon="sync" text={`${box.unsent} ${t("queued_n")}`} />}
    </>
  );

  return (
    <BannerProvider value={banners}>
      <Tabs
        screenOptions={{ headerShown: false, sceneStyle: { backgroundColor: c.bg } }}
        tabBar={({ state, navigateToTab }) => (
          <View style={[styles.bar, { backgroundColor: c.layer, borderTopColor: c.border, paddingBottom: Math.max(insets.bottom, 8) }]}>
            {state.routes.map((r, i) => {
              const tab = TABS.find((x) => x.name === r.name);
              if (!tab) return null;
              const on = state.index === i;
              return (
                <Pressable
                  key={r.key}
                  accessibilityRole="tab"
                  accessibilityState={{ selected: on }}
                  accessibilityLabel={t(tab.label)}
                  onPress={() => {
                    if (!on) navigateToTab(r.key);
                  }}
                  style={styles.tab}
                >
                  <View style={[styles.pill, on && { backgroundColor: c.primarySoft }]}>
                    <Icon name={tab.icon} color={on ? c.primary : c.textMuted} strokeWidth={on ? 2.2 : 1.8} />
                  </View>
                  <Txt v="caption" w={on ? "semibold" : "regular"} tone={on ? "primary" : "textMuted"} numberOfLines={1}>
                    {t(tab.label)}
                  </Txt>
                </Pressable>
              );
            })}
          </View>
        )}
      >
        {TABS.map((x) => (
          <Tabs.Screen key={x.name} name={x.name} />
        ))}
      </Tabs>
    </BannerProvider>
  );
}

const styles = StyleSheet.create({
  bar: { flexDirection: "row", borderTopWidth: StyleSheet.hairlineWidth, paddingTop: 6 },
  tab: { flex: 1, alignItems: "center", gap: 2, minHeight: 56, justifyContent: "center" },
  pill: { paddingHorizontal: 18, paddingVertical: 4, borderRadius: 16 },
});
