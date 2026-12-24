import { useFonts } from "expo-font";
import { Stack } from "expo-router";
import * as SplashScreen from "expo-splash-screen";
import { StatusBar } from "expo-status-bar";
import { useEffect } from "react";
import { Platform, View } from "react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { LangProvider, useLang } from "../i18n/lang";
import { SessionProvider, useSession } from "../state/session";
import { FONT_FILES } from "../ui/fonts";
import { ToastProvider } from "../ui/kit";
import { useDark, usePalette } from "../ui/theme";

void SplashScreen.preventAutoHideAsync();

function Root() {
  const { ready } = useSession();
  const c = usePalette();
  const dark = useDark();
  const { rtl } = useLang();
  useEffect(() => {
    if (ready) void SplashScreen.hideAsync();
  }, [ready]);
  if (!ready) return null;
  return (
    // On a phone the system mirrors the app; a browser is told here, so start and end mean the same thing.
    <View style={{ flex: 1, backgroundColor: c.ground }} {...(Platform.OS === "web" ? { dir: rtl ? "rtl" : "ltr" } : null)}>
      <StatusBar style={dark ? "light" : "dark"} />
      <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: c.ground } }} />
    </View>
  );
}

export default function Layout() {
  const [loaded] = useFonts(FONT_FILES);
  if (!loaded) return null;
  return (
    <SafeAreaProvider>
      <LangProvider>
        <SessionProvider>
          <ToastProvider>
            <Root />
          </ToastProvider>
        </SessionProvider>
      </LangProvider>
    </SafeAreaProvider>
  );
}
