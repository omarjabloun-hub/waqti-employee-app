import * as Application from "expo-application";
import { useRouter } from "expo-router";
import { useState } from "react";
import { View } from "react-native";
import { useLang } from "../i18n/lang";
import type { Lang } from "../i18n/strings";
import { useOutbox } from "../offline/outbox";
import { useResource } from "../state/resource";
import { useApi, useSession } from "../state/session";
import { Button, Card, Divider, ListItem, Notice, Screen, Segmented, Sheet, Txt } from "../ui/kit";
import { space } from "../ui/theme";

export default function Profile() {
  const { session, me, signOut } = useSession();
  const api = useApi();
  const { t, lang, setLang } = useLang();
  const router = useRouter();
  const queue = useOutbox();
  const [pendingLang, setPendingLang] = useState<Lang | null>(null);
  const [confirmOut, setConfirmOut] = useState(false);
  const [info, setInfo] = useState<"privacy" | "delete" | null>(null);
  const week = useResource("profile:me", () => api.myWeek());
  const emp = week.data?.employee;
  const pending = queue.filter((q) => q.status === "pending").length;
  const version = `${Application.nativeApplicationVersion ?? "1.0.0"} (${Application.nativeBuildVersion ?? "web"})`;

  async function doSignOut() {
    await signOut();
    router.replace("/welcome");
  }

  return (
    <Screen title={t("profile")} back>
      <Card>
        <Txt v="title" w="semibold">{emp ? `${emp.first_name} ${emp.last_name}` : (me?.email ?? "")}</Txt>
        <Txt tone="textMuted">{[emp?.matricule, emp?.team].filter(Boolean).join(" · ")}</Txt>
        {me?.email ? <Txt v="small" tone="textMuted">{me.email}</Txt> : null}
      </Card>

      <Card title={t("language")}>
        <Segmented<Lang> value={lang} onChange={(l) => l !== lang && setPendingLang(l)} options={[{ value: "fr", label: "Français" }, { value: "ar", label: "العربية" }]} />
      </Card>

      <Card>
        <ListItem icon="globe" title={t("company")} sub={me?.tenant?.name ?? "—"} />
        <Divider />
        <ListItem icon="server" title={t("server")} sub={session?.mode === "server" ? session.host : t("demo_banner")} />
        <Divider />
        <ListItem icon="shield" title={t("privacy")} onPress={() => setInfo("privacy")} />
        <Divider />
        <ListItem icon="user" title={t("delete_account")} onPress={() => setInfo("delete")} />
        <Divider />
        <ListItem icon="info" title={t("version")} sub={version} />
      </Card>

      <Button kind="secondary" icon="logout" label={session?.mode === "demo" ? t("leave_demo") : t("sign_out")} onPress={() => (pending ? setConfirmOut(true) : void doSignOut())} />

      <Sheet open={!!pendingLang} onClose={() => setPendingLang(null)} title={t("language")}>
        <Txt>{t("lang_restart")}</Txt>
        <Button size="l" label={t("confirm")} onPress={() => pendingLang && void setLang(pendingLang)} />
      </Sheet>
      <Sheet open={confirmOut} onClose={() => setConfirmOut(false)} title={t("sign_out")}>
        <Notice tone="warning">{t("sign_out_queued")}</Notice>
        <View style={{ gap: space.s }}>
          <Button kind="danger" label={t("sign_out")} onPress={() => void doSignOut()} />
          <Button kind="ghost" label={t("cancel")} onPress={() => setConfirmOut(false)} />
        </View>
      </Sheet>
      <Sheet open={!!info} onClose={() => setInfo(null)} title={info === "privacy" ? t("privacy") : t("delete_account")}>
        <Txt>{info === "privacy" ? t("privacy_text") : t("delete_account_text")}</Txt>
      </Sheet>
    </Screen>
  );
}
