import * as Application from "expo-application";
import { useRouter } from "expo-router";
import { useState } from "react";
import { View } from "react-native";
import { useLang } from "../i18n/lang";
import { fmt, type Lang } from "../i18n/strings";
import { simulateOffline, useSimulatedOffline } from "../offline/net";
import { flush, useOutbox } from "../offline/outbox";
import { invalidate, useResource } from "../state/resource";
import { useApi, useSession } from "../state/session";
import { Button, Group, ListItem, Notice, Row, Screen, Sheet, Tabs, Toggle, Txt, Who, ltr } from "../ui/kit";
import { SyncPanel } from "../ui/sync";
import { space } from "../ui/theme";

export default function Profile() {
  const { session, me, signOut } = useSession();
  const api = useApi();
  const { t, lang, setLang } = useLang();
  const router = useRouter();
  const box = useOutbox();
  const simulated = useSimulatedOffline();
  const [pendingLang, setPendingLang] = useState<Lang | null>(null);
  const [confirmOut, setConfirmOut] = useState(false);
  const [info, setInfo] = useState<"privacy" | "delete" | null>(null);
  const week = useResource("profile:me", () => api.myWeek());
  const emp = week.data?.employee;
  const name = emp ? `${emp.first_name} ${emp.last_name}` : (me?.email ?? "");
  // Leaving the demo throws its data away; a real account's unsent punches need a clear warning first.
  const unsent = session?.mode === "demo" ? 0 : box.unsent;

  function syncNow() {
    void flush({ manual: true });
    invalidate("");
  }
  const version = `${Application.nativeApplicationVersion ?? "1.0.0"} (${Application.nativeBuildVersion ?? "web"})`;

  async function doSignOut() {
    await signOut();
    router.replace("/welcome");
  }

  return (
    <Screen title={t("profile")}>
      <Row gap={16}>
        <Who name={name} size={64} />
        <View style={{ flex: 1 }}>
          <Txt v="title" w="bold">{name}</Txt>
          <Txt v="small" tone="ink2">{[emp?.matricule, emp?.team].filter(Boolean).join(" · ")}</Txt>
          {me?.email && name !== me.email ? <Txt v="small" tone="ink2">{me.email}</Txt> : null}
        </View>
      </Row>

      <Group title={t("language")} gap={12}>
        <Tabs<Lang> value={lang} onChange={(l) => l !== lang && setPendingLang(l)} options={[{ value: "fr", label: "Français" }, { value: "ar", label: "العربية" }]} />
      </Group>

      <Group title={t("sync_title")}>
        <SyncPanel always />
        {session?.mode === "demo" && (
          <View style={{ marginTop: space.m }}>
            <Toggle value={simulated} onChange={simulateOffline} label={t("simulate_offline")} sub={t("simulate_offline_sub")} />
          </View>
        )}
      </Group>

      <View>
        <ListItem first icon="site" title={t("company")} sub={me?.tenant?.name ?? "—"} />
        <ListItem icon="server" title={t("server")} sub={session?.mode === "server" ? session.host : t("demo_banner")} />
        <ListItem icon="security" title={t("privacy")} onPress={() => setInfo("privacy")} />
        <ListItem icon="trash" title={t("delete_account")} onPress={() => setInfo("delete")} />
        <ListItem icon="info" title={t("version")} sub={ltr(version)} />
      </View>

      <Button kind="frame" icon="out" label={session?.mode === "demo" ? t("leave_demo") : t("sign_out")} onPress={() => (unsent ? setConfirmOut(true) : void doSignOut())} />

      <Sheet open={!!pendingLang} onClose={() => setPendingLang(null)} title={t("language")} icon="language">
        <Txt>{t("lang_restart")}</Txt>
        <Button size="l" label={t("confirm")} onPress={() => pendingLang && void setLang(pendingLang)} />
      </Sheet>
      <Sheet open={confirmOut} onClose={() => setConfirmOut(false)} title={t("sign_out")} icon="out">
        <Notice tone="warning" title={fmt.queued(box.unsent, lang)}>{t("sign_out_queued")}</Notice>
        <View style={{ gap: space.s }}>
          <Button size="l" icon="sync" label={t("sync_now")} busy={box.syncing} onPress={syncNow} />
          <Button kind="stop" label={t("sign_out_anyway")} onPress={() => void doSignOut()} />
          <Button kind="quiet" label={t("cancel")} onPress={() => setConfirmOut(false)} />
        </View>
      </Sheet>
      <Sheet open={!!info} onClose={() => setInfo(null)} title={info === "privacy" ? t("privacy") : t("delete_account")} icon={info === "privacy" ? "security" : "trash"}>
        <Txt>{info === "privacy" ? t("privacy_text") : t("delete_account_text")}</Txt>
      </Sheet>
    </Screen>
  );
}
