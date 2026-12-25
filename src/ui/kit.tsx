/* Shared building blocks, the same parts as the web app (workforce-management
   packages/ui/src/waqti.css). Layout uses start/end so Arabic mirrors. */
import { useRouter } from "expo-router";
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import {
  ActivityIndicator, Animated, Easing, KeyboardAvoidingView, Modal, Platform, Pressable, RefreshControl, ScrollView, StyleSheet,
  Text, TextInput, View, type LayoutChangeEvent, type StyleProp, type TextInputProps, type TextStyle, type ViewStyle,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useLang } from "../i18n/lang";
import { FONT } from "./fonts";
import { Icon, type IconName } from "./icons";
import { space, useCalm, useDark, usePalette, type Palette } from "./theme";

// ---------- Text ----------

type Variant = "caption" | "small" | "body" | "lead" | "title" | "h1";
const SIZES: Record<Variant, [number, number]> = { caption: [13, 19], small: [14, 21], body: [15, 23], lead: [18, 26], title: [21, 29], h1: [28, 35] };

export function Txt({
  v = "body", w, tone = "ink", style, children, center, ...rest
}: {
  v?: Variant; w?: "regular" | "semibold" | "bold"; tone?: keyof Palette; style?: StyleProp<TextStyle>; children: ReactNode;
  center?: boolean; numberOfLines?: number; accessibilityRole?: "header" | "text"; accessibilityLiveRegion?: "polite";
}) {
  const c = usePalette();
  const { lang, rtl } = useLang();
  const [size, lh] = SIZES[v];
  const big = v === "h1" || v === "title";
  return (
    <Text
      {...rest}
      maxFontSizeMultiplier={big ? 1.5 : 2}
      style={[
        {
          fontFamily: big ? FONT.title : FONT[w ?? "regular"], fontSize: size, lineHeight: lh + (lang === "ar" ? 5 : 0),
          color: c[tone], textAlign: center ? "center" : "auto", includeFontPadding: false,
        },
        style,
      ]}
    >
      {rtl && typeof children === "string" ? RLM + children : children}
    </Text>
  );
}

/** A text takes its direction from its first letter. In Arabic this mark comes first, so a line that
    starts with a time, a figure or a name in Latin letters still starts on the right. */
const RLM = "\u200f";

/** Numbers and times stay left-to-right inside Arabic text. */
export const ltr = (s: string) => `\u2066${s}\u2069`;
/** A name keeps its own direction, whatever stands around it ("Youssef T." in an Arabic line). */
export const own = (s: string) => `\u2068${s}\u2069`;

/** What the "Waqti Heures" font can write; the rest of the text (units, months) goes to the title font. */
const FIGURES = /([0-9:+\-−%.,/]+)/;

/** Hours and counts, in fixed-width figures so that they line up. `text` is a finished string ("08:00–17:00", "7 h 44"). */
export function Num({
  children: text, size = 15, tone = "ink", color, style, unit = 0.5, fit, ...rest
}: {
  children: string; size?: number; tone?: keyof Palette; color?: string; style?: StyleProp<TextStyle>;
  /** Size of the letters next to a big number, as a part of it. */
  unit?: number; fit?: boolean; accessibilityLabel?: string;
}) {
  const c = usePalette();
  const { rtl } = useLang();
  const big = size >= 28;
  const lh = Math.round(size * (big ? 1.04 : 1.45));
  // Beside a big number the letters are smaller. A browser would make the line taller for them, so it is told not to.
  const small = big ? { fontSize: size * unit, ...(Platform.OS === "web" ? { lineHeight: Math.round(size * unit) } : null) } : null;
  return (
    <Text
      {...rest}
      maxFontSizeMultiplier={big ? 1.25 : 1.6}
      numberOfLines={1}
      adjustsFontSizeToFit={fit}
      style={[{ fontFamily: FONT.brand, fontSize: size, lineHeight: lh, color: color ?? c[tone], includeFontPadding: false }, style]}
    >
      {(rtl ? RLM + text : text).split(FIGURES).map((part, i) => (i % 2 ? <Text key={i} style={{ fontFamily: FONT.hours }}>{part}</Text> : small && part ? <Text key={i} style={small}>{part}</Text> : part))}
    </Text>
  );
}

// ---------- Pages ----------

/** Pulls to refresh. iOS can leave a spinner stuck when `refreshing` turns true
    without a pull (a background reload, or the restart into Arabic): only a pull shows it. */
export function usePull(onRefresh: (() => void) | undefined, refreshing: boolean) {
  const c = usePalette();
  const [pulled, setPulled] = useState(false);
  useEffect(() => {
    if (pulled && !refreshing) {
      const id = setTimeout(() => setPulled(false), 250);
      return () => clearTimeout(id);
    }
  }, [pulled, refreshing]);
  if (!onRefresh) return undefined;
  return <RefreshControl refreshing={pulled && refreshing} onRefresh={() => { setPulled(true); onRefresh(); }} tintColor={c.blueText} colors={[c.blue]} />;
}

/** A page of its own (profile, notifications, sign-in): a bar with the way back, then the content. */
export function Screen({
  title, children, onRefresh, refreshing = false,
}: { title: string; children: ReactNode; onRefresh?: () => void; refreshing?: boolean }) {
  const c = usePalette();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { t } = useLang();
  const pull = usePull(onRefresh, refreshing);
  return (
    <View style={{ flex: 1, backgroundColor: c.ground }}>
      <View style={[s.bar, { paddingTop: insets.top, height: insets.top + 56, borderBottomColor: c.line }]}>
        <Pressable accessibilityRole="button" accessibilityLabel={t("back")} hitSlop={8} onPress={() => (router.canGoBack() ? router.back() : router.replace("/"))} style={({ pressed }) => [s.barBtn, { marginStart: -12 }, pressed && { backgroundColor: c.mist }]}>
          <Icon name="prev" />
        </Pressable>
        <Txt v="title" accessibilityRole="header" style={{ flex: 1 }} numberOfLines={1}>{title}</Txt>
      </View>
      <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : undefined} style={{ flex: 1 }}>
        <ScrollView contentContainerStyle={{ padding: space.l, paddingTop: space.xl, paddingBottom: insets.bottom + space.xxxl, gap: space.xl }} refreshControl={pull} keyboardShouldPersistTaps="handled">
          {children}
        </ScrollView>
      </KeyboardAvoidingView>
    </View>
  );
}

/** A square button in the top bar. */
export function BarButton({ name, label, onPress, badge }: { name: IconName; label: string; onPress: () => void; badge?: number }) {
  const c = usePalette();
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={badge ? `${label} (${badge})` : label} onPress={onPress} hitSlop={4} style={({ pressed }) => [s.barBtn, pressed && { backgroundColor: c.mist }]}>
      <Icon name={name} />
      {!!badge && (
        <View style={[s.badge, { backgroundColor: c.amber, borderColor: c.ground }]}>
          <Num size={11} color="#10122b" style={{ lineHeight: 15 }}>{badge > 9 ? "9+" : String(badge)}</Num>
        </View>
      )}
    </Pressable>
  );
}

/** The head of a part of the page: its icon, a title that says the news, one line under it. */
export function Head({ icon, title, sub }: { icon: IconName; title: string; sub?: ReactNode }) {
  return (
    <View style={{ flexDirection: "row", gap: 12, alignItems: "flex-start" }}>
      <Tile icon={icon} />
      <View style={{ flex: 1, gap: 2, paddingTop: 4 }}>
        <Txt v="h1" accessibilityRole="header">{title}</Txt>
        {typeof sub === "string" ? <Txt v="small" tone="ink2">{sub}</Txt> : sub}
      </View>
    </View>
  );
}

/** A named group inside a part. Lines, not cards. */
export function Group({ title, children, style, gap = 0 }: { title?: string; children?: ReactNode; style?: StyleProp<ViewStyle>; gap?: number }) {
  return (
    <View style={[{ gap: space.s }, style]}>
      {title && <Txt v="lead" w="bold" accessibilityRole="header">{title}</Txt>}
      <View style={{ gap }}>{children}</View>
    </View>
  );
}

export function Row({ children, style, gap = space.s }: { children: ReactNode; style?: StyleProp<ViewStyle>; gap?: number }) {
  return <View style={[s.row, { gap }, style]}>{children}</View>;
}

/** One line of a list, closed by a thin line under it. */
export function Line({ children, first, style }: { children: ReactNode; first?: boolean; style?: StyleProp<ViewStyle> }) {
  const c = usePalette();
  return <View style={[{ borderBottomWidth: 1, borderColor: c.line, borderTopWidth: first ? 1 : 0, paddingVertical: 10, minHeight: 56, justifyContent: "center" }, style]}>{children}</View>;
}

// ---------- Small parts ----------

export type Tone = "neutral" | "info" | "success" | "warning" | "danger";
function toneOf(c: Palette, tone: Tone) {
  switch (tone) {
    case "info": return { bg: c.tile, solid: c.blueText };
    case "success": return { bg: c.greenSoft, solid: c.green };
    case "warning": return { bg: c.amberSoft, solid: c.amber };
    case "danger": return { bg: c.redSoft, solid: c.red };
    default: return { bg: c.mist, solid: c.ink2 };
  }
}

/** An icon on its square. */
export function Tile({ icon, tone = "info", size = 44 }: { icon: IconName; tone?: Tone; size?: number }) {
  const c = usePalette();
  const { bg, solid } = toneOf(c, tone);
  return (
    <View style={{ width: size, height: size, backgroundColor: bg, alignItems: "center", justifyContent: "center" }}>
      <Icon name={icon} size={Math.round(size * 0.52)} solid={solid} />
    </View>
  );
}

/** A person: a circle, with their initials. */
export function Who({ name, size = 36 }: { name: string; size?: number }) {
  const c = usePalette();
  const letters = name.split(/\s+/).filter(Boolean).slice(0, 2).map((x) => x[0]!.toUpperCase()).join("");
  return (
    <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: c.tile, alignItems: "center", justifyContent: "center" }}>
      {letters ? <Text maxFontSizeMultiplier={1.2} style={{ fontFamily: FONT.bold, fontSize: size * 0.36, lineHeight: size * 0.6, color: c.blueText, includeFontPadding: false }}>{letters}</Text> : <Icon name="user" size={size * 0.55} />}
    </View>
  );
}

/** A state, always an icon and a word. */
export function Tag({ label, tone = "neutral", icon }: { label: string; tone?: Tone; icon?: IconName }) {
  const c = usePalette();
  const { bg, solid } = toneOf(c, tone);
  const strong = tone === "danger" || tone === "success";
  return (
    <View style={[s.tag, { backgroundColor: bg }]}>
      {icon && <Icon name={icon} size={14} color={strong ? solid : c.ink} solid={solid} />}
      <Txt v="caption" w="semibold" style={{ color: strong ? solid : c.ink, flexShrink: 1 }}>{label}</Txt>
    </View>
  );
}

export function Notice({ tone = "info", icon, title, children, action }: { tone?: Tone; icon?: IconName; title?: string; children?: ReactNode; action?: ReactNode }) {
  const c = usePalette();
  const { bg, solid } = toneOf(c, tone);
  const name: IconName = icon ?? (tone === "success" ? "check" : tone === "danger" || tone === "warning" ? "alert" : "info");
  return (
    <View accessibilityRole="alert" style={[s.notice, { backgroundColor: bg }]}>
      <Icon name={name} size={20} color={tone === "success" ? solid : c.ink} solid={solid} />
      <View style={{ flex: 1, gap: 2 }}>
        {title && <Txt v="small" w="bold">{title}</Txt>}
        {typeof children === "string" ? <Txt v="small">{children}</Txt> : children}
        {action}
      </View>
    </View>
  );
}

/** A thin message under the top bar. */
export function Strip({ tone, icon, text, onPress }: { tone: Tone; icon: IconName; text: string; onPress?: () => void }) {
  const c = usePalette();
  const { bg, solid } = toneOf(c, tone);
  const body = (
    <View accessibilityLiveRegion="polite" style={[s.strip, { backgroundColor: bg }, onPress && { minHeight: 44 }]}>
      <Icon name={icon} size={16} solid={solid} />
      <Txt v="caption" w="semibold" style={{ flex: 1 }}>{text}</Txt>
      {onPress && <Icon name="next" size={16} />}
    </View>
  );
  return onPress ? <Pressable accessibilityRole="button" accessibilityLabel={text} onPress={onPress}>{body}</Pressable> : body;
}

/** The part of the day a shift starts in: the later, the darker the block (the same rule as the web app). */
export type ShiftKind = "morning" | "midday" | "evening" | "night";
export function shiftKind(startMin: number): ShiftKind {
  const m = ((startMin % 1440) + 1440) % 1440;
  if (m >= 1200 || m < 240) return "night";
  if (m >= 780) return "evening";
  if (m >= 570) return "midday";
  return "morning";
}

/** A block of time: a shift, or what stands in its place. */
export function Block({ kind, title, sub, end, style }: { kind: ShiftKind | "rest" | "holiday" | "leave"; title: string; sub?: string | null; end?: string; style?: StyleProp<ViewStyle> }) {
  const c = usePalette();
  const dark = useDark();
  const shift = kind === "morning" || kind === "midday" || kind === "evening" || kind === "night";
  const bg = { morning: c.day1, midday: c.day2, evening: c.day3, night: c.day4, rest: "transparent", holiday: c.mist, leave: "transparent" }[kind];
  const fg = kind === "night" ? "#ffffff" : shift ? c.dayInk : kind === "leave" ? c.blueText : c.ink2;
  const solid = kind === "night" ? "#ffffff" : shift ? c.blue : fg;
  const frame = kind === "rest" ? { borderWidth: 1, borderColor: c.line } : kind === "leave" ? { borderWidth: 1.5, borderColor: c.blueText } : kind === "night" && dark ? { borderWidth: 1, borderColor: c.line2 } : null;
  return (
    <View style={[s.block, { backgroundColor: bg }, frame, style]}>
      <Icon name={kind} size={20} color={fg} solid={solid} />
      <View style={{ flex: 1 }}>
        {shift ? <Num size={16} color={fg} style={{ alignSelf: "flex-start" }}>{title}</Num> : <Txt v="small" w="semibold" style={{ color: fg }}>{title}</Txt>}
        {!!sub && <Txt v="caption" style={{ color: fg, lineHeight: 18 }}>{sub}</Txt>}
      </View>
      {end && <Txt v="caption" w="semibold" style={{ color: fg }}>{end}</Txt>}
    </View>
  );
}

// ---------- Controls ----------

export function Button({
  label, onPress, kind = "primary", icon, busy, disabled, size = "m", style, accessibilityHint,
}: {
  label: string; onPress: () => void; kind?: "primary" | "frame" | "quiet" | "stop"; icon?: IconName; busy?: boolean;
  disabled?: boolean; size?: "s" | "m" | "l"; style?: StyleProp<ViewStyle>; accessibilityHint?: string;
}) {
  const c = usePalette();
  const off = !!disabled && !busy;
  const fg = off ? c.ink2 : kind === "primary" ? c.white : kind === "stop" ? c.red : c.ink;
  const solid = off ? c.ink2 : kind === "primary" ? c.white : kind === "stop" ? c.red : c.blueText;
  const look = (pressed: boolean): ViewStyle => {
    if (off) return { backgroundColor: c.mist };
    switch (kind) {
      case "primary": return { backgroundColor: pressed ? c.press : c.blue };
      case "frame": return { backgroundColor: pressed ? c.tile : c.ground, borderWidth: 1, borderColor: pressed ? c.blueText : c.line2 };
      case "stop": return { backgroundColor: pressed ? c.redSoft : c.ground, borderWidth: 1, borderColor: c.red };
      default: return { backgroundColor: pressed ? c.mist : "transparent" };
    }
  };
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={accessibilityHint}
      accessibilityState={{ disabled: !!(disabled || busy), busy: !!busy }}
      disabled={disabled || busy}
      hitSlop={size === "s" ? 5 : 0}
      onPress={onPress}
      style={({ pressed }) => [s.btn, { minHeight: size === "l" ? 56 : size === "s" ? 38 : 48, paddingHorizontal: size === "s" ? 12 : 16 }, look(pressed), style]}
    >
      {busy ? <ActivityIndicator color={fg} /> : icon ? <Icon name={icon} size={size === "s" ? 17 : 20} color={fg} solid={solid} /> : null}
      <Txt v={size === "l" ? "lead" : size === "s" ? "small" : "body"} w="bold" center style={{ color: fg, flexShrink: 1, lineHeight: size === "l" ? 25 : 20 }}>{label}</Txt>
    </Pressable>
  );
}

export function ListItem({ title, sub, right, onPress, icon, tone, first }: { title: string; sub?: string; right?: ReactNode; onPress?: () => void; icon?: IconName; tone?: Tone; first?: boolean }) {
  const body = (
    <Line first={first}>
      <Row gap={12}>
        {icon && <Tile icon={icon} tone={tone ?? "neutral"} size={40} />}
        <View style={{ flex: 1 }}>
          <Txt w="semibold">{title}</Txt>
          {!!sub && <Txt v="small" tone="ink2">{sub}</Txt>}
        </View>
        {right}
        {onPress && <Icon name="next" size={18} />}
      </Row>
    </Line>
  );
  return onPress ? <Pressable accessibilityRole="button" onPress={onPress} style={({ pressed }) => ({ opacity: pressed ? 0.6 : 1 })}>{body}</Pressable> : body;
}

export function Field({ label, error, help, icon, ...input }: TextInputProps & { label: string; error?: string | null; help?: string; icon?: IconName }) {
  const c = usePalette();
  const { rtl } = useLang();
  const [on, setOn] = useState(false);
  return (
    <View style={{ gap: 6 }}>
      <Txt v="small" w="bold">{label}</Txt>
      <View style={[s.field, { borderWidth: on ? 2 : 1, paddingVertical: on ? 0 : 1, paddingStart: on ? 11 : 12, borderColor: error ? c.red : on ? c.blueText : c.line2, backgroundColor: c.ground }]}>
        {icon && <Icon name={icon} size={20} />}
        <TextInput
          placeholderTextColor={c.ink2}
          accessibilityLabel={label}
          {...input}
          onFocus={(e) => (setOn(true), input.onFocus?.(e))}
          onBlur={(e) => (setOn(false), input.onBlur?.(e))}
          style={[
            s.input,
            { color: c.ink, fontFamily: FONT.regular, textAlign: rtl ? "right" : "left", includeFontPadding: false },
            Platform.OS === "web" && ({ outlineStyle: "none" } as object),
            input.multiline && { minHeight: 68, textAlignVertical: "top", paddingTop: 10 },
          ]}
        />
      </View>
      {error ? <Txt v="caption" tone="red">{error}</Txt> : help ? <Txt v="caption" tone="ink2">{help}</Txt> : null}
    </View>
  );
}

/** One frame, the chosen part is a blue block that slides to its place. */
export function Tabs<T extends string>({ value, options, onChange }: { value: T; options: { value: T; label: string; icon?: IconName }[]; onChange: (v: T) => void }) {
  const c = usePalette();
  const calm = useCalm();
  const { rtl } = useLang();
  const at = Math.max(0, options.findIndex((o) => o.value === value));
  const pos = useRef(new Animated.Value(at)).current;
  const [w, setW] = useState(0);
  useEffect(() => {
    if (calm) pos.setValue(at);
    else Animated.timing(pos, { toValue: at, duration: 220, easing: Easing.bezier(0.2, 0.8, 0.2, 1), useNativeDriver: true }).start();
  }, [at, calm, pos]);
  const part = w / options.length;
  return (
    <View onLayout={(e: LayoutChangeEvent) => setW(e.nativeEvent.layout.width - 2)} style={[s.tabs, { borderColor: c.line2 }]} accessibilityRole="tablist">
      {w > 0 && <Animated.View style={{ position: "absolute", top: 0, bottom: 0, start: 0, width: part, backgroundColor: c.blue, transform: [{ translateX: Animated.multiply(pos, rtl ? -part : part) }] }} />}
      {options.map((o, i) => {
        const on = i === at;
        const fg = on ? c.white : c.ink;
        return (
          <Pressable
            key={o.value}
            accessibilityRole="tab"
            accessibilityState={{ selected: on }}
            onPress={() => onChange(o.value)}
            style={[s.tabPart, i > 0 && { borderStartWidth: 1, borderColor: on || i - 1 === at ? "transparent" : c.line2 }]}
          >
            {o.icon && <Icon name={o.icon} size={17} color={fg} solid={on ? c.white : c.blueText} />}
            <Txt v="small" w="semibold" center style={{ color: fg, flexShrink: 1, lineHeight: 19 }}>{o.label}</Txt>
          </Pressable>
        );
      })}
    </View>
  );
}

/** One choice among a few, each with its icon; the chosen one has a solid square. */
export function Pick<T extends string>({ value, options, onChange }: { value: T | null; options: { value: T; label: string; icon: IconName }[]; onChange: (v: T) => void }) {
  const c = usePalette();
  return (
    <View accessibilityRole="radiogroup">
      {options.map((o, i) => {
        const on = o.value === value;
        return (
          <Pressable
            key={o.value}
            accessibilityRole="radio"
            aria-checked={on}
            onPress={() => onChange(o.value)}
            style={[s.pick, { borderColor: on ? c.blueText : c.line, backgroundColor: on ? c.tile : c.ground, marginTop: i ? -1 : 0, zIndex: on ? 1 : 0 }]}
          >
            <Icon name={o.icon} size={20} />
            <Txt w="semibold" style={{ flex: 1 }}>{o.label}</Txt>
            <View style={{ width: 16, height: 16, borderWidth: 1.5, borderColor: on ? c.blueText : c.line2, backgroundColor: on ? c.blueText : "transparent" }} />
          </Pressable>
        );
      })}
    </View>
  );
}

/** On or off: a square that slides in its frame. */
export function Toggle({ value, onChange, label, sub }: { value: boolean; onChange: (v: boolean) => void; label: string; sub?: string }) {
  const c = usePalette();
  const calm = useCalm();
  const { rtl } = useLang();
  const pos = useRef(new Animated.Value(value ? 1 : 0)).current;
  useEffect(() => {
    if (calm) pos.setValue(value ? 1 : 0);
    else Animated.timing(pos, { toValue: value ? 1 : 0, duration: 180, easing: Easing.bezier(0.2, 0.8, 0.2, 1), useNativeDriver: true }).start();
  }, [value, calm, pos]);
  return (
    <Pressable accessibilityRole="switch" accessibilityLabel={label} aria-checked={value} onPress={() => onChange(!value)} style={[s.row, { gap: 16, minHeight: 48 }]}>
      <View style={{ flex: 1 }}>
        <Txt w="semibold">{label}</Txt>
        {!!sub && <Txt v="small" tone="ink2">{sub}</Txt>}
      </View>
      <View style={{ width: 50, height: 28, borderWidth: 1.5, borderColor: value ? c.blue : c.line2, backgroundColor: value ? c.blue : c.ground }}>
        <Animated.View style={{ position: "absolute", top: 4, start: 4, width: 17, height: 17, backgroundColor: value ? c.white : c.ink2, transform: [{ translateX: pos.interpolate({ inputRange: [0, 1], outputRange: [0, rtl ? -22 : 22] }) }] }} />
      </View>
    </Pressable>
  );
}

export function Skeleton({ h = 72 }: { h?: number }) {
  const c = usePalette();
  const calm = useCalm();
  const a = useRef(new Animated.Value(1)).current;
  useEffect(() => {
    if (calm) return;
    const loop = Animated.loop(Animated.sequence([
      Animated.timing(a, { toValue: 0.45, duration: 700, useNativeDriver: true }),
      Animated.timing(a, { toValue: 1, duration: 700, useNativeDriver: true }),
    ]));
    loop.start();
    return () => loop.stop();
  }, [a, calm]);
  return <Animated.View style={{ height: h, backgroundColor: c.mist, opacity: a }} />;
}

export function Empty({ icon, text, action }: { icon: IconName; text: string; action?: ReactNode }) {
  return (
    <Row gap={12} style={{ paddingVertical: space.s }}>
      <Tile icon={icon} tone="neutral" size={40} />
      <Txt v="small" tone="ink2" style={{ flex: 1 }}>{text}</Txt>
      {action}
    </Row>
  );
}

// ---------- Sheet ----------

export function Sheet({ open, onClose, title, icon, children }: { open: boolean; onClose: () => void; title: string; icon?: IconName; children: ReactNode }) {
  const c = usePalette();
  const calm = useCalm();
  const insets = useSafeAreaInsets();
  const { t } = useLang();
  return (
    <Modal visible={open} transparent animationType={calm ? "none" : "slide"} onRequestClose={onClose} statusBarTranslucent>
      <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : undefined} style={{ flex: 1, justifyContent: "flex-end" }}>
        <Pressable accessibilityLabel={t("close")} style={[StyleSheet.absoluteFill, { backgroundColor: "rgba(16,18,43,0.55)" }]} onPress={onClose} />
        <View style={[s.sheet, { backgroundColor: c.ground, borderTopColor: c.line, paddingBottom: insets.bottom + space.l }]}>
          <Row gap={12}>
            {icon && <Tile icon={icon} size={40} />}
            <Txt v="title" style={{ flex: 1 }} accessibilityRole="header">{title}</Txt>
            <Pressable accessibilityRole="button" accessibilityLabel={t("close")} onPress={onClose} style={({ pressed }) => [s.barBtn, { marginEnd: -12 }, pressed && { backgroundColor: c.mist }]}>
              <Icon name="close" />
            </Pressable>
          </Row>
          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: space.l, paddingBottom: 2 }}>{children}</ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

// ---------- Toast ----------

type ToastMsg = { text: string; tone: Tone };
const ToastCtx = createContext<(text: string, tone?: Tone) => void>(() => undefined);
export const useToast = () => useContext(ToastCtx);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [msg, setMsg] = useState<ToastMsg | null>(null);
  const insets = useSafeAreaInsets();
  const dark = useDark();
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const show = useCallback((text: string, tone: Tone = "success") => {
    setMsg({ text, tone });
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setMsg(null), 3500);
  }, []);
  // The message is ink on a white page and white on a night page, so it always stands out.
  const bg = dark ? "#f3f5fb" : "#10122b";
  const fg = dark ? "#10122b" : "#ffffff";
  const mark = msg ? { success: dark ? "#0a7a4d" : "#3fc48b", info: dark ? "#1747c9" : "#8facff", warning: dark ? "#8a5b00" : "#ffb81c", danger: dark ? "#d02b18" : "#ff7a66", neutral: fg }[msg.tone] : fg;
  return (
    <ToastCtx.Provider value={show}>
      {children}
      {msg && (
        <View pointerEvents="none" style={[s.toast, { bottom: insets.bottom + 78, backgroundColor: bg }]} accessibilityLiveRegion="polite">
          <Icon name={msg.tone === "success" ? "check" : msg.tone === "info" ? "info" : "alert"} size={20} color={mark} solid={mark} />
          <Txt v="small" w="bold" style={{ color: fg, flex: 1 }}>{msg.text}</Txt>
        </View>
      )}
    </ToastCtx.Provider>
  );
}

const s = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center" },
  bar: { flexDirection: "row", alignItems: "center", paddingHorizontal: space.l, gap: space.s, borderBottomWidth: 1 },
  barBtn: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  badge: { position: "absolute", top: 3, end: 1, minWidth: 19, height: 19, alignItems: "center", justifyContent: "center", paddingHorizontal: 3, borderWidth: 2 },
  tag: { flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 8, paddingVertical: 3, alignSelf: "flex-start", maxWidth: "100%" },
  notice: { flexDirection: "row", gap: 12, paddingHorizontal: 14, paddingVertical: 12 },
  strip: { flexDirection: "row", alignItems: "center", gap: space.s, paddingHorizontal: space.l, paddingVertical: 6 },
  block: { flexDirection: "row", alignItems: "center", gap: 10, minHeight: 48, paddingHorizontal: 12, paddingVertical: 6 },
  btn: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 9, paddingVertical: 6 },
  field: { flexDirection: "row", alignItems: "center", gap: 10 },
  input: { flex: 1, minHeight: 46, paddingVertical: 8, paddingEnd: 12, fontSize: 16 },
  tabs: { flexDirection: "row", borderWidth: 1 },
  tabPart: { flex: 1, minHeight: 44, flexDirection: "row", gap: 8, alignItems: "center", justifyContent: "center", paddingHorizontal: 8, paddingVertical: 4 },
  pick: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 50, paddingHorizontal: 14, paddingVertical: 6, borderWidth: 1 },
  sheet: { paddingHorizontal: space.l, paddingTop: space.m, maxHeight: "90%", gap: space.m, borderTopWidth: 1 },
  toast: { position: "absolute", start: space.l, end: space.l, flexDirection: "row", gap: space.m, alignItems: "center", minHeight: 52, paddingHorizontal: 14, paddingVertical: 10 },
});
