/* Design tokens, from the web app's Carbon g10 / g100 themes with Waqti cobalt.
   See docs/DECISIONS.md (UI/UX). */
import { useColorScheme } from "react-native";

export const light = {
  bg: "#f4f4f4",
  layer: "#ffffff",
  layerAlt: "#e8e8e8",
  border: "#c6c6c6",
  text: "#161616",
  textMuted: "#525252",
  primary: "#1747c9",
  primaryPressed: "#0c2a7a",
  primarySoft: "#e4ebfb",
  onPrimary: "#ffffff",
  success: "#198038",
  successSoft: "#defbe6",
  warning: "#8e6a00",
  warningSoft: "#fdf1dc",
  danger: "#da1e28",
  dangerSoft: "#fff1f1",
  amber: "#b28600",
};
export type Palette = typeof light;

export const dark: Palette = {
  bg: "#161616",
  layer: "#262626",
  layerAlt: "#393939",
  border: "#525252",
  text: "#f4f4f4",
  textMuted: "#c6c6c6",
  primary: "#6f93f0",
  primaryPressed: "#a6c0ff",
  primarySoft: "#16224a",
  onPrimary: "#0b1533",
  success: "#42be65",
  successSoft: "#0e2a17",
  warning: "#f1c21b",
  warningSoft: "#33240c",
  danger: "#ff8389",
  dangerSoft: "#3a1214",
  amber: "#f1c21b",
};

export const space = { xxs: 2, xs: 4, s: 8, m: 12, l: 16, xl: 24, xxl: 32, xxxl: 48 };
export const radius = { s: 4, m: 8, l: 16, round: 999 };

export function usePalette(): Palette {
  return useColorScheme() === "dark" ? dark : light;
}
