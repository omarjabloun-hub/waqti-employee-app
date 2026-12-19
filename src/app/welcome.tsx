import { Redirect, useRouter } from "expo-router";
import { useState } from "react";
import { View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useLang } from "../i18n/lang";
import { useSession } from "../state/session";
import { Logo } from "../ui/Logo";
import { Button, Notice, Segmented, StarTile, Txt } from "../ui/kit";
import { space, usePalette } from "../ui/theme";
import type { Lang } from "../i18n/strings";

export default function Welcome() {
  const { session, startDemo } = useSession();
  const { t, lang, setLang } = useLang();
  const c = usePalette();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(false);
  if (session) return <Redirect href="/clock" />;
  return (
    <View style={{ flex: 1, backgroundColor: c.bg, paddingTop: insets.top + space.l, paddingBottom: insets.bottom + space.l, paddingHorizontal: space.xl }}>
      <View style={{ alignSelf: "flex-end", width: 160 }}>
        <Segmented<Lang> value={lang} onChange={(l) => void setLang(l)} options={[{ value: "fr", label: "Français" }, { value: "ar", label: "العربية" }]} />
      </View>
      <View style={{ flex: 1, justifyContent: "center", gap: space.l }}>
        <Logo size={84} />
        <View style={{ flexDirection: "row", gap: 6, opacity: 0.7 }}>
          {Array.from({ length: 5 }, (_, i) => <StarTile key={i} size={22} />)}
        </View>
        <Txt v="h1" w="bold">{t("welcome_title")}</Txt>
        <Txt v="title" tone="textMuted">{t("welcome_sub")}</Txt>
      </View>
      <View style={{ gap: space.m }}>
        {err && <Notice tone="danger">{t("err_generic")}</Notice>}
        <Button size="l" icon="server" label={t("connect_company")} onPress={() => router.push("/connect")} />
        <Button
          size="l"
          kind="secondary"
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
        <Txt v="caption" tone="textMuted" center>{t("try_demo_sub")}</Txt>
      </View>
    </View>
  );
}
