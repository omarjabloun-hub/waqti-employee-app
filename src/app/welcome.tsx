import { Redirect, useRouter } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { Animated, Easing, View, useWindowDimensions } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useLang } from "../i18n/lang";
import type { Lang } from "../i18n/strings";
import { tunisNow } from "../lib/time";
import { useSession } from "../state/session";
import { Logo } from "../ui/Logo";
import { TableClock } from "../ui/TableClock";
import { Button, Notice, Row, Tabs, Tile, Txt } from "../ui/kit";
import { space, useCalm, usePalette } from "../ui/theme";

export default function Welcome() {
  const { session, startDemo } = useSession();
  const { t, lang, setLang } = useLang();
  const c = usePalette();
  const calm = useCalm();
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(false);
  // The app in one movement: a person comes to the table, and the clock counts them in.
  const slide = useRef(new Animated.Value(0)).current;
  const [seated, setSeated] = useState(false);
  useEffect(() => {
    if (calm) return;
    const move = Animated.timing(slide, { toValue: 1, duration: 900, delay: 700, easing: Easing.bezier(0.2, 0.8, 0.2, 1), useNativeDriver: true });
    move.start(({ finished }) => finished && setSeated(true));
    return () => move.stop();
  }, [calm, slide]);
  if (session) return <Redirect href="/clock" />;
  const small = height < 700;
  return (
    <View style={{ flex: 1, backgroundColor: c.ground, paddingTop: insets.top + space.m, paddingBottom: insets.bottom + space.l, paddingHorizontal: space.l }}>
      <Row style={{ justifyContent: "space-between" }}>
        <Logo size={23} />
        <View style={{ width: 176 }}>
          <Tabs<Lang> value={lang} onChange={(l) => void setLang(l)} options={[{ value: "fr", label: "Français" }, { value: "ar", label: "العربية" }]} />
        </View>
      </Row>
      <View style={{ flex: 1, justifyContent: "center", gap: small ? space.l : space.xxl }}>
        <View style={{ alignItems: "center", gap: space.m }}>
          <TableClock minute={tunisNow().minute} seat={seated ? "in" : "ready"} slide={slide} size={small ? 128 : 184} />
          <Txt v="h1" center accessibilityRole="header">{t("welcome_title")}</Txt>
        </View>
        <View style={{ gap: small ? 4 : space.s, alignSelf: "center" }}>
          {([["in", "welcome_clock"], ["planning", "welcome_plan"], ["leave", "welcome_leave"]] as const).map(([icon, key]) => (
            <Row key={key} gap={14}>
              <Tile icon={icon} size={40} />
              <Txt v="lead" w="semibold" style={{ flexShrink: 1 }}>{t(key)}</Txt>
            </Row>
          ))}
        </View>
      </View>
      <View style={{ gap: space.s }}>
        {err && <Notice tone="danger">{t("err_generic")}</Notice>}
        <Button size="l" icon="in" label={t("connect_company")} onPress={() => router.push("/connect")} />
        <Button
          size="l"
          kind="frame"
          label={t("try_demo")}
          busy={busy}
          onPress={async () => {
            setBusy(true);
            setErr(false);
            try {
              await startDemo();
              router.replace("/clock");
            } catch {
              setErr(true);
            } finally {
              setBusy(false);
            }
          }}
        />
        <Txt v="caption" tone="ink2" center>{t("try_demo_sub")}</Txt>
      </View>
    </View>
  );
}
