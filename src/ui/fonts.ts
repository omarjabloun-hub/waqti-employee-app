/* IBM Plex Sans (Latin) and IBM Plex Sans Arabic, as in the web app. */
import { IBMPlexSans_400Regular, IBMPlexSans_600SemiBold, IBMPlexSans_700Bold } from "@expo-google-fonts/ibm-plex-sans";
import { IBMPlexSansArabic_400Regular, IBMPlexSansArabic_600SemiBold, IBMPlexSansArabic_700Bold } from "@expo-google-fonts/ibm-plex-sans-arabic";
import type { Lang } from "../i18n/strings";

export const FONT_FILES = {
  IBMPlexSans_400Regular, IBMPlexSans_600SemiBold, IBMPlexSans_700Bold,
  IBMPlexSansArabic_400Regular, IBMPlexSansArabic_600SemiBold, IBMPlexSansArabic_700Bold,
};

export const fonts = (lang: Lang) =>
  lang === "ar"
    ? { regular: "IBMPlexSansArabic_400Regular", semibold: "IBMPlexSansArabic_600SemiBold", bold: "IBMPlexSansArabic_700Bold" }
    : { regular: "IBMPlexSans_400Regular", semibold: "IBMPlexSans_600SemiBold", bold: "IBMPlexSans_700Bold" };
