/* Changa for titles, Cairo for words, Waqti Heures for hours and counts, as on
   the web. Changa and Cairo hold the Latin and the Arabic letters. */
import { Cairo_400Regular } from "@expo-google-fonts/cairo/400Regular";
import { Cairo_600SemiBold } from "@expo-google-fonts/cairo/600SemiBold";
import { Cairo_700Bold } from "@expo-google-fonts/cairo/700Bold";
import { Changa_600SemiBold } from "@expo-google-fonts/changa/600SemiBold";
import { Changa_700Bold } from "@expo-google-fonts/changa/700Bold";

export const FONT_FILES = {
  Cairo_400Regular,
  Cairo_600SemiBold,
  Cairo_700Bold,
  Changa_600SemiBold,
  Changa_700Bold,
  WaqtiHeures_700Bold: require("../../assets/fonts/WaqtiHeures_700Bold.ttf"),
};

export const FONT = {
  regular: "Cairo_400Regular",
  semibold: "Cairo_600SemiBold",
  bold: "Cairo_700Bold",
  title: "Changa_600SemiBold",
  brand: "Changa_700Bold",
  hours: "WaqtiHeures_700Bold",
};
