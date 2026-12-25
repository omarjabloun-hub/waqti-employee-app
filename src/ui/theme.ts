/* Design tokens, the same as the web app and the site (workforce-management
   packages/ui/src/tokens.css): white page, ink words, thin lines, one blue.
   Blue is only for what you press, what you chose and the people who are here.
   Amber waits for you, red is missing or wrong, green is done: always small.
   Shifts: the later in the day, the darker the blue (night is ink).
   Square corners everywhere; only a person is round. See docs/DECISIONS.md. */
import { useEffect, useState } from "react";
import { AccessibilityInfo, useColorScheme } from "react-native";

export const light = {
  ground: "#ffffff",
  mist: "#f3f5f9",
  line: "#dde1ea",
  line2: "#aab1c4",
  ink: "#10122b",
  ink2: "#5a6078",
  blue: "#1747c9",
  blueText: "#1747c9",
  /** A pressed blue button. */
  press: "#10122b",
  tile: "#e8eefc",
  day1: "#e8eefc",
  day2: "#cad7f9",
  day3: "#9ab2f1",
  day4: "#10122b",
  dayInk: "#10122b",
  amber: "#ffb81c",
  amberSoft: "#fff3d1",
  red: "#d02b18",
  redSoft: "#fdeeec",
  green: "#0a7a4d",
  greenSoft: "#e7f4ee",
  logo: "#1747c9",
  white: "#ffffff",
};
export type Palette = typeof light;

export const dark: Palette = {
  ground: "#0f1224",
  mist: "#181c33",
  line: "#2a3052",
  line2: "#4b5379",
  ink: "#f3f5fb",
  ink2: "#a6adc9",
  blue: "#2f5fe6",
  blueText: "#8facff",
  press: "#1b3fa6",
  tile: "#1f2a55",
  day1: "#aabef5",
  day2: "#839ff0",
  day3: "#5f82e8",
  day4: "#05070f",
  dayInk: "#10122b",
  amber: "#ffb81c",
  amberSoft: "#3b2f0d",
  red: "#ff7a66",
  redSoft: "#3a1a1c",
  green: "#3fc48b",
  greenSoft: "#11302a",
  logo: "#ffffff",
  white: "#ffffff",
};

export const space = { xs: 4, s: 8, m: 12, l: 16, xl: 24, xxl: 32, xxxl: 48 };

export function usePalette(): Palette {
  return useColorScheme() === "dark" ? dark : light;
}
export const useDark = () => useColorScheme() === "dark";

/** True when the phone asks for less motion: things then change place at once. */
export function useCalm(): boolean {
  const [calm, setCalm] = useState(false);
  useEffect(() => {
    let alive = true;
    AccessibilityInfo.isReduceMotionEnabled().then((v) => alive && setCalm(v)).catch(() => undefined);
    const sub = AccessibilityInfo.addEventListener("reduceMotionChanged", setCalm);
    return () => {
      alive = false;
      sub?.remove();
    };
  }, []);
  return calm;
}
