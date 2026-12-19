import { useFonts } from "expo-font";
import { Stack } from "expo-router";
import * as SplashScreen from "expo-splash-screen";
import { StatusBar } from "expo-status-bar";
import { useEffect } from "react";
import { useColorScheme } from "react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { LangProvider } from "../i18n/lang";
import { SessionProvider, useSession } from "../state/session";
import { FONT_FILES } from "../ui/fonts";
import { ToastProvider } from "../ui/kit";
import { usePalette } from "../ui/theme";

void SplashScreen.preventAutoHideAsync();

function Root() {
  const { ready } = useSession();
  const c = usePalette();
  const scheme = useColorScheme();
  useEffect(() => {
    if (ready) void SplashScreen.hideAsync();
  }, [ready]);
  if (!ready) return null;
  return (
    <>
      <StatusBar style={scheme === "dark" ? "light" : "dark"} />
      <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: c.bg } }} />
    </>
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
