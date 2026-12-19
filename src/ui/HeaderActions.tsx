import { useRouter } from "expo-router";
import { View } from "react-native";
import { useLang } from "../i18n/lang";
import { useResource } from "../state/resource";
import { useApi } from "../state/session";
import { HeaderIcon } from "./kit";

export function HeaderActions() {
  const api = useApi();
  const router = useRouter();
  const { t } = useLang();
  const notes = useResource("notifications", () => api.notifications());
  const unread = notes.data?.filter((n) => !n.read).length ?? 0;
  return (
    <View style={{ flexDirection: "row" }}>
      <HeaderIcon name="bell" label={t("notifications")} badge={unread} onPress={() => router.push("/notifications")} />
      <HeaderIcon name="user" label={t("profile")} onPress={() => router.push("/profile")} />
    </View>
  );
}
