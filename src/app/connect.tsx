/* Sign in. Waqti cloud by default (email + password only); "Autre serveur" for a
   self-hosted or test server. */
import { useLocalSearchParams, useRouter } from "expo-router";
import { useState } from "react";
import { DEFAULT_SERVER, normalizeServerUrl, probeServer, devSignIn, betterAuthSignIn, type Provider } from "../auth/server";
import { useLang } from "../i18n/lang";
import { useOutbox } from "../offline/outbox";
import { useSession } from "../state/session";
import { Button, Card, Chip, Field, Notice, Row, Screen, Txt } from "../ui/kit";
import { space } from "../ui/theme";

export default function Connect() {
  const { t } = useLang();
  const router = useRouter();
  const { signedIn, signOut, session, me } = useSession();
  const box = useOutbox();
  // Signing in again after the session expired: same server, straight to the sign-in form.
  const { relogin } = useLocalSearchParams<{ relogin?: string }>();
  const again = relogin && session?.mode === "server" ? session : null;
  const [url, setUrl] = useState("https://");
  const cloud = { url: DEFAULT_SERVER.url, host: new URL(DEFAULT_SERVER.url).host, provider: "better-auth" as Provider, authUrl: DEFAULT_SERVER.authUrl, insecure: false };
  const [server, setServer] = useState<{ url: string; host: string; provider: Provider; authUrl?: string; insecure: boolean } | null>(
    again ? { url: again.url, host: again.host, provider: again.provider, authUrl: again.authUrl, insecure: again.url.startsWith("http:") } : cloud,
  );
  const isCloud = server?.url === cloud.url;
  const [email, setEmail] = useState(again ? (me?.email ?? "") : "");
  const [password, setPassword] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function check() {
    setErr(null);
    const n = normalizeServerUrl(url);
    if (!n.ok) return setErr(t(n.reason === "https_only" ? "server_https_only" : "server_unreachable"));
    setBusy(true);
    try {
      const found = await probeServer(n.url);
      setServer({ url: n.url, host: n.host, provider: found.provider, authUrl: found.authUrl, insecure: n.insecure });
    } catch {
      setErr(t("server_unreachable"));
    } finally {
      setBusy(false);
    }
  }

  async function signIn() {
    if (!server) return;
    setErr(null);
    setBusy(true);
    try {
      const token = server.provider === "dev" ? await devSignIn(server.url, email) : await betterAuthSignIn(server.authUrl ?? server.url, email, password);
      const me = await signedIn({ mode: "server", url: server.url, host: server.host, provider: server.provider, authUrl: server.authUrl }, token);
      if (!me.employee_id) {
        await signOut();
        setErr(t("no_employee"));
        return;
      }
      router.replace("/clock");
    } catch {
      setErr(t("signin_failed"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Screen title={server ? t("signin_title") : t("server_title")} back>
      {!server ? (
        <>
          <Txt tone="textMuted">{t("server_help")}</Txt>
          <Field
            label={t("server_label")}
            value={url}
            onChangeText={setUrl}
            autoCapitalize="none"
            autoCorrect={false}
            keyboardType="url"
            textContentType="URL"
            onSubmitEditing={() => void check()}
          />
          {err && <Notice tone="danger">{err}</Notice>}
          <Button size="l" label={t("server_check")} busy={busy} onPress={() => void check()} />
        </>
      ) : (
        <>
          {!isCloud && (
            <Card>
              <Row gap={space.s}>
                <Chip tone={server.insecure ? "warning" : "success"} icon={server.insecure ? "alert" : "shield"} label={t("server_found")} />
              </Row>
              <Txt v="title" w="semibold">{server.host}</Txt>
              {server.provider === "dev" && <Txt v="small" tone="textMuted">{t("dev_signin_note")}</Txt>}
            </Card>
          )}
          {again && box.unsent > 0 && <Notice tone="info">{`${t("relogin_same")} (${box.unsent})`}</Notice>}
          <Field label={t("email")} value={email} onChangeText={setEmail} autoCapitalize="none" autoCorrect={false} keyboardType="email-address" textContentType="emailAddress" autoComplete="email" />
          {server.provider !== "dev" && (
            <Field label={t("password")} value={password} onChangeText={setPassword} secureTextEntry textContentType="password" autoComplete="password" onSubmitEditing={() => void signIn()} />
          )}
          {err && <Notice tone="danger">{err}</Notice>}
          <Button size="l" label={t("signin")} busy={busy} disabled={!email.includes("@") || (server.provider !== "dev" && !password)} onPress={() => void signIn()} />
          {isCloud ? (
            <Button kind="ghost" label={t("other_server")} onPress={() => setServer(null)} />
          ) : (
            <Button kind="ghost" label={t("back")} onPress={() => setServer(cloud)} />
          )}
        </>
      )}
    </Screen>
  );
}
