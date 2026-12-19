import { Redirect, Tabs } from "expo-router";
import { useEffect } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import type { Punch } from "../../../vendor/api-client/index.ts";
import { useLang } from "../../i18n/lang";
import type { Key } from "../../i18n/strings";
import { useOnline } from "../../offline/net";
import { onSent, startOutbox, useOutbox, type Queued } from "../../offline/outbox";
import { invalidate } from "../../state/resource";
import { useSession } from "../../state/session";
import { Icon, type IconName } from "../../ui/icons";
import { BannerProvider, Strip, Txt } from "../../ui/kit";
import { usePalette } from "../../ui/theme";

const TABS: { name: string; label: Key; icon: IconName }[] = [
  { name: "clock", label: "tab_clock", icon: "clock" },
  { name: "planning", label: "tab_plan", icon: "calendar" },
  { name: "hours", label: "tab_hours", icon: "hours" },
  { name: "leave", label: "tab_leave", icon: "leave" },
];

export default function TabsLayout() {
  const { session, api } = useSession();
  const { t } = useLang();
  const c = usePalette();
  const insets = useSafeAreaInsets();
  const online = useOnline();
  const queue = useOutbox();

  useEffect(() => {
    if (!api) return;
    startOutbox((q: Queued) =>
      (api.clock as (b: Record<string, unknown>) => Promise<Punch>)({
        direction: q.direction,
        latitude: q.latitude,
        longitude: q.longitude,
        // Proposed API fields: the phone's time of an offline punch, an id against duplicates, fraud hints.
        occurred_at: q.occurred_at,
        client_id: q.client_id,
        accuracy_m: q.accuracy_m,
        mocked: q.mocked,
      }),
    );
    const off = onSent(() => invalidate("week:", "clock:"));
    return () => {
      off();
    };
  }, [api]);

  if (!session) return <Redirect href="/welcome" />;

  const pending = queue.filter((q) => q.status === "pending").length;
  const banners = (
    <>
      {session.mode === "demo" && <Strip tone="info" icon="info" text={t("demo_banner")} />}
      {!online && <Strip tone="warning" icon="offline" text={t("offline_banner")} />}
      {online && pending > 0 && <Strip tone="warning" icon="sync" text={`${pending} ${t("queued_n")}`} />}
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
