import AsyncStorage from "@react-native-async-storage/async-storage";
import { getLocales } from "expo-localization";
import { reloadAppAsync } from "expo";
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import { I18nManager, Platform } from "react-native";
import { strings, type Key, type Lang } from "./strings";

const KEY = "waqti.lang";

type Ctx = { lang: Lang; rtl: boolean; t: (k: Key) => string; setLang: (l: Lang) => Promise<void> };
const LangCtx = createContext<Ctx | null>(null);

function deviceLang(): Lang {
  return getLocales()[0]?.languageCode === "ar" ? "ar" : "fr";
}

/** Applies the layout direction. Native needs a reload for it to take effect,
    so we reload once when the stored language and the current direction disagree. */
async function applyDirection(lang: Lang): Promise<boolean> {
  const rtl = lang === "ar";
  if (Platform.OS === "web") {
    if (typeof document !== "undefined") {
      document.documentElement.dir = rtl ? "rtl" : "ltr";
      document.documentElement.lang = lang;
    }
    return false;
  }
  if (I18nManager.isRTL === rtl) return false;
  I18nManager.allowRTL(rtl);
  I18nManager.forceRTL(rtl);
  return true;
}

export function LangProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<Lang | null>(null);

  useEffect(() => {
    (async () => {
      const saved = (await AsyncStorage.getItem(KEY)) as Lang | null;
      const l = saved ?? deviceLang();
      if (await applyDirection(l)) {
        await reloadAppAsync("layout direction");
        return;
      }
      setLangState(l);
    })();
  }, []);

  const setLang = useCallback(async (l: Lang) => {
    await AsyncStorage.setItem(KEY, l);
    if (await applyDirection(l)) {
      await reloadAppAsync("language change");
      return;
    }
    setLangState(l);
  }, []);

  if (!lang) return null;
  const t = (k: Key) => strings[k][lang];
  return <LangCtx.Provider value={{ lang, rtl: lang === "ar", t, setLang }}>{children}</LangCtx.Provider>;
}

export function useLang(): Ctx {
  const c = useContext(LangCtx);
  if (!c) throw new Error("LangProvider missing");
  return c;
}
