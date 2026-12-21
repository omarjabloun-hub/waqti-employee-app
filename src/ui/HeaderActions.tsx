import { useRouter } from "expo-router";
import { useEffect, useRef } from "react";
import { View } from "react-native";
import { useOnline } from "../offline/net";
import { useLang } from "../i18n/lang";
import { useResource } from "../state/resource";
import { useApi } from "../state/session";
import { HeaderIcon } from "./kit";

export function HeaderActions() {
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
    <View style={{ flexDirection: "row" }}>
      <HeaderIcon name="bell" label={t("notifications")} badge={unread} onPress={() => router.push("/notifications")} />
      <HeaderIcon name="user" label={t("profile")} onPress={() => router.push("/profile")} />
    </View>
  );
}
