/* Slide to clock: a deliberate gesture, so no accidental punch from a phone in
   a pocket and no extra confirmation step. Works with gloves (whole-thumb
   drag). A tap, or a screen reader's "activate", opens the confirmation sheet
   instead. Mirrors in Arabic (slides right to left).
   The square knob is a piece of time: it slides into the empty square at the
   end of the track. `value` goes from 0 to 1 with it, so the clock above can
   bring the person to the table as the thumb moves. */
import { useEffect, useRef, useState } from "react";
import { ActivityIndicator, Animated, PanResponder, StyleSheet, View, type LayoutChangeEvent } from "react-native";
import { useLang } from "../i18n/lang";
import { Icon, type IconName } from "./icons";
import { Txt } from "./kit";
import { space, useDark, usePalette } from "./theme";

const H = 64;
const KNOB = 56;
const PAD = (H - KNOB) / 2;

export function SlideToConfirm({
  label, value, onConfirm, onTap, tone = "blue", icon, busy, disabled,
}: {
  label: string; value: Animated.Value; onConfirm: () => void; onTap: () => void; tone?: "blue" | "night"; icon: IconName; busy?: boolean; disabled?: boolean;
}) {
  const c = usePalette();
  const dark = useDark();
  const { rtl } = useLang();
  const [w, setW] = useState(0);
  const max = Math.max(1, w - KNOB - PAD * 2);
  const night = tone === "night";
  const bg = night ? c.day4 : c.blue;

  // Back to the start once the action is done.
  useEffect(() => {
    if (!busy) Animated.spring(value, { toValue: 0, useNativeDriver: true, bounciness: 0 }).start();
  }, [busy, value]);

  const state = useRef({ max, rtl, disabled, value, onConfirm, onTap });
  state.current = { max, rtl, disabled: disabled || busy, value, onConfirm, onTap };

  const pan = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => !state.current.disabled,
      onMoveShouldSetPanResponder: (_, g) => !state.current.disabled && Math.abs(g.dx) > 4,
      onPanResponderTerminationRequest: () => false,
      onPanResponderMove: (_, g) => {
        const d = (state.current.rtl ? -g.dx : g.dx) / state.current.max;
        state.current.value.setValue(Math.min(1, Math.max(0, d)));
      },
      onPanResponderRelease: (_, g) => {
        const { value, max, rtl } = state.current;
        const d = rtl ? -g.dx : g.dx;
        if (Math.abs(g.dx) < 6 && Math.abs(g.dy) < 6) {
          state.current.onTap();
          return;
        }
        if (d > max * 0.8) {
          Animated.timing(value, { toValue: 1, duration: 120, useNativeDriver: true }).start();
          state.current.onConfirm();
        } else {
          Animated.spring(value, { toValue: 0, useNativeDriver: true, bounciness: 6 }).start();
        }
      },
      onPanResponderTerminate: () => Animated.spring(state.current.value, { toValue: 0, useNativeDriver: true }).start(),
    }),
  ).current;

  return (
    <View
      accessible
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: !!disabled, busy: !!busy }}
      accessibilityActions={[{ name: "activate" }]}
      onAccessibilityAction={() => !disabled && !busy && onTap()}
      onLayout={(e: LayoutChangeEvent) => setW(e.nativeEvent.layout.width)}
      style={[s.track, { backgroundColor: bg, opacity: disabled ? 0.5 : 1 }, night && dark && { borderWidth: 1, borderColor: c.line2 }]}
      {...pan.panHandlers}
    >
      <View pointerEvents="none" style={s.slot} />
      <Animated.View style={[s.label, { opacity: value.interpolate({ inputRange: [0, 0.6], outputRange: [1, 0], extrapolate: "clamp" }) }]} pointerEvents="none">
        <Txt w="bold" center style={{ color: "#fff", lineHeight: 20 }} numberOfLines={2}>{label}</Txt>
      </Animated.View>
      <Animated.View style={[s.knob, { transform: [{ translateX: value.interpolate({ inputRange: [0, 1], outputRange: [0, rtl ? -max : max] }) }] }]} pointerEvents="none">
        {busy ? <ActivityIndicator color="#1747c9" /> : <Icon name={icon} size={28} color="#10122b" solid="#1747c9" />}
      </Animated.View>
    </View>
  );
}

const s = StyleSheet.create({
  track: { height: H, justifyContent: "center", overflow: "hidden", alignSelf: "stretch" },
  label: { position: "absolute", top: 0, bottom: 0, start: KNOB + space.s, end: KNOB + space.s, alignItems: "center", justifyContent: "center" },
  knob: { position: "absolute", top: PAD, start: PAD, width: KNOB, height: KNOB, backgroundColor: "#ffffff", alignItems: "center", justifyContent: "center" },
  slot: { position: "absolute", top: PAD, end: PAD, width: KNOB, height: KNOB, borderWidth: 1.5, borderStyle: "dashed", borderColor: "rgba(255,255,255,0.55)" },
});
