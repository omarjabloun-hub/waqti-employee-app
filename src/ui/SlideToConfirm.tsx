/* Slide to clock: a deliberate gesture, so no accidental punch from a phone in
   a pocket and no extra confirmation step. Works with gloves (whole-thumb
   drag). A tap, or a screen reader's "activate", opens the confirmation sheet
   instead. Mirrors in Arabic (slides right to left). */
import { useEffect, useRef, useState } from "react";
import { ActivityIndicator, Animated, PanResponder, Platform, StyleSheet, View, type LayoutChangeEvent } from "react-native";
import { useLang } from "../i18n/lang";
import { Icon, type IconName } from "./icons";
import { Txt } from "./kit";
import { radius, space, usePalette } from "./theme";

const H = 64;
const KNOB = 56;
const PAD = (H - KNOB) / 2;

export function SlideToConfirm({
  label, onConfirm, onTap, tone = "primary", icon = "chevron", busy, disabled,
}: {
  label: string; onConfirm: () => void; onTap: () => void; tone?: "primary" | "danger"; icon?: IconName; busy?: boolean; disabled?: boolean;
}) {
  const c = usePalette();
  const { rtl } = useLang();
  const [w, setW] = useState(0);
  const x = useRef(new Animated.Value(0)).current;
  const max = Math.max(0, w - KNOB - PAD * 2);
  const bg = tone === "danger" ? c.danger : c.primary;
  const fg = tone === "danger" ? "#fff" : c.onPrimary;

  // Back to the start once the action is done.
  useEffect(() => {
    if (!busy) Animated.spring(x, { toValue: 0, useNativeDriver: true, bounciness: 0 }).start();
  }, [busy, x]);

  const state = useRef({ max, rtl, disabled, onConfirm, onTap });
  state.current = { max, rtl, disabled: disabled || busy, onConfirm, onTap };

  const pan = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => !state.current.disabled,
      onMoveShouldSetPanResponder: (_, g) => !state.current.disabled && Math.abs(g.dx) > 4,
      onPanResponderTerminationRequest: () => false,
      onPanResponderMove: (_, g) => {
        const d = state.current.rtl ? -g.dx : g.dx;
        x.setValue(Math.min(state.current.max, Math.max(0, d)));
      },
      onPanResponderRelease: (_, g) => {
        const d = state.current.rtl ? -g.dx : g.dx;
        if (Math.abs(g.dx) < 6 && Math.abs(g.dy) < 6) {
          state.current.onTap();
          return;
        }
        if (d > state.current.max * 0.8) {
          Animated.timing(x, { toValue: state.current.max, duration: 120, useNativeDriver: true }).start();
          state.current.onConfirm();
        } else {
          Animated.spring(x, { toValue: 0, useNativeDriver: true, bounciness: 6 }).start();
        }
      },
      onPanResponderTerminate: () => Animated.spring(x, { toValue: 0, useNativeDriver: true }).start(),
    }),
  ).current;

  const translateX = rtl ? Animated.multiply(x, -1) : x;
  // react-native-web resolves start/end against its own (LTR) direction even when
  // the document is dir="rtl", so pin the knob to the physical side there.
  const webRtl = Platform.OS === "web" && rtl;
  const knobSide = webRtl ? { start: undefined, right: PAD } : null;
  const labelSide = webRtl ? { paddingStart: space.m, paddingEnd: KNOB + space.m } : null;
  const labelOpacity = x.interpolate({ inputRange: [0, Math.max(1, max * 0.6)], outputRange: [1, 0], extrapolate: "clamp" });

  return (
    <View
      accessible
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: !!disabled, busy: !!busy }}
      accessibilityActions={[{ name: "activate" }]}
      onAccessibilityAction={() => !disabled && !busy && onTap()}
      onLayout={(e: LayoutChangeEvent) => setW(e.nativeEvent.layout.width)}
      style={[s.track, { backgroundColor: bg, opacity: disabled ? 0.5 : 1 }]}
      {...pan.panHandlers}
    >
      <Animated.View style={[s.label, labelSide, { opacity: labelOpacity }]} pointerEvents="none">
        <Txt w="semibold" style={{ color: fg }} numberOfLines={1}>{label}</Txt>
      </Animated.View>
      <Animated.View style={[s.knob, knobSide, { backgroundColor: c.layer, transform: [{ translateX }] }]} pointerEvents="none">
        {busy ? (
          <ActivityIndicator color={bg} />
        ) : (
          <View style={rtl ? { transform: [{ scaleX: -1 }] } : undefined}>
            <Icon name={icon} size={26} color={bg} strokeWidth={2.4} />
          </View>
        )}
      </Animated.View>
    </View>
  );
}

const s = StyleSheet.create({
  track: { height: H, borderRadius: radius.m, justifyContent: "center", overflow: "hidden", alignSelf: "stretch" },
  label: { position: "absolute", top: 0, bottom: 0, start: 0, end: 0, alignItems: "center", justifyContent: "center", paddingStart: KNOB + space.m, paddingEnd: space.m },
  knob: { position: "absolute", start: PAD, width: KNOB, height: KNOB, borderRadius: radius.m - 2, alignItems: "center", justifyContent: "center" },
});
