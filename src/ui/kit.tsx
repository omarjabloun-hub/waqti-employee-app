/* Shared building blocks. Layout uses start/end so Arabic mirrors. */
import { useRouter } from "expo-router";
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import {
  ActivityIndicator, Animated, KeyboardAvoidingView, Modal, Platform, Pressable, RefreshControl, ScrollView, StyleSheet,
  Text, TextInput, View, type StyleProp, type TextInputProps, type TextStyle, type ViewStyle,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useLang } from "../i18n/lang";
import { fonts } from "./fonts";
import { Icon, type IconName } from "./icons";
import { radius, space, usePalette, type Palette } from "./theme";

// ---------- Text ----------

type Variant = "caption" | "small" | "body" | "title" | "h1" | "timer";
const SIZES: Record<Variant, [number, number]> = { caption: [12, 16], small: [14, 20], body: [16, 24], title: [20, 28], h1: [28, 36], timer: [48, 56] };

export function Txt({
  v = "body", w = "regular", tone = "text", style, children, num, center, ...rest
}: {
  v?: Variant; w?: "regular" | "semibold" | "bold"; tone?: keyof Palette; style?: StyleProp<TextStyle>; children: ReactNode;
  num?: boolean; center?: boolean; numberOfLines?: number; accessibilityRole?: "header" | "text"; accessibilityLiveRegion?: "polite";
}) {
  const c = usePalette();
  const { lang } = useLang();
  const [size, lh] = SIZES[v];
  return (
    <Text
      {...rest}
      maxFontSizeMultiplier={v === "timer" ? 1.3 : 2}
      style={[
        { fontFamily: fonts(lang)[w], fontSize: size, lineHeight: lh + (lang === "ar" ? 4 : 0), color: c[tone], textAlign: center ? "center" : "auto" },
        num && { fontVariant: ["tabular-nums"] },
        style,
      ]}
    >
      {children}
    </Text>
  );
}

/** Numbers and times stay left-to-right inside Arabic text. */
export const ltr = (s: string) => `\u2066${s}\u2069`;

// ---------- Screen ----------

export function Screen({
  title, children, onRefresh, refreshing = false, right, back, scroll = true,
}: { title: string; children: ReactNode; onRefresh?: () => void; refreshing?: boolean; right?: ReactNode; back?: boolean; scroll?: boolean }) {
  const c = usePalette();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { rtl, t } = useLang();
  // iOS can leave a spinner stuck when `refreshing` turns true without a pull
  // (a background reload, or the restart into Arabic): only a pull shows it.
  const [pulled, setPulled] = useState(false);
  useEffect(() => {
    if (pulled && !refreshing) {
      const id = setTimeout(() => setPulled(false), 250);
      return () => clearTimeout(id);
    }
  }, [pulled, refreshing]);
  const header = (
    <View style={[s.header, { paddingTop: insets.top + space.s, backgroundColor: c.bg }]}>
      {back && (
        <Pressable accessibilityRole="button" accessibilityLabel={t("back")} hitSlop={12} onPress={() => router.back()} style={s.headerBtn}>
          <View style={rtl ? { transform: [{ scaleX: -1 }] } : undefined}>
            <Icon name="chevronBack" color={c.text} />
          </View>
        </Pressable>
      )}
      <Txt v="h1" w="semibold" accessibilityRole="header" style={{ flex: 1 }} numberOfLines={1}>
        {title}
      </Txt>
      {right}
    </View>
  );
  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      {header}
      <Banners />
      {scroll ? (
        <ScrollView
          contentContainerStyle={{ padding: space.l, paddingBottom: space.xxxl, gap: space.m }}
          refreshControl={onRefresh ? <RefreshControl refreshing={pulled && !!refreshing} onRefresh={() => { setPulled(true); onRefresh(); }} tintColor={c.primary} colors={[c.primary]} /> : undefined}
          keyboardShouldPersistTaps="handled"
        >
          {children}
        </ScrollView>
      ) : (
        <View style={{ flex: 1, padding: space.l, gap: space.m }}>{children}</View>
      )}
    </View>
  );
}

// The demo and offline banners are injected by the app shell.
const BannerCtx = createContext<ReactNode>(null);
export const BannerProvider = BannerCtx.Provider;
function Banners() {
  return <>{useContext(BannerCtx)}</>;
}

export function HeaderIcon({ name, label, onPress, badge }: { name: IconName; label: string; onPress: () => void; badge?: number }) {
  const c = usePalette();
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} hitSlop={8} style={s.headerBtn}>
      <Icon name={name} color={c.text} />
      {!!badge && (
        <View style={[s.badge, { backgroundColor: c.danger }]}>
          <Text style={{ color: "#fff", fontSize: 10, fontWeight: "700" }}>{badge > 9 ? "9+" : badge}</Text>
        </View>
      )}
    </Pressable>
  );
}

// ---------- Surfaces ----------

export function Card({ children, style, title, action }: { children?: ReactNode; style?: StyleProp<ViewStyle>; title?: string; action?: ReactNode }) {
  const c = usePalette();
  return (
    <View style={[{ backgroundColor: c.layer, borderRadius: radius.m, padding: space.l, gap: space.s }, style]}>
      {(title || action) && (
        <View style={s.row}>
          {title && <Txt v="small" w="semibold" tone="textMuted" style={{ flex: 1 }}>{title}</Txt>}
          {action}
        </View>
      )}
      {children}
    </View>
  );
}

export function Row({ children, style, gap = space.s }: { children: ReactNode; style?: StyleProp<ViewStyle>; gap?: number }) {
  return <View style={[s.row, { gap }, style]}>{children}</View>;
}

export type Tone = "neutral" | "info" | "success" | "warning" | "danger";
function toneColors(c: Palette, tone: Tone) {
  switch (tone) {
    case "info": return { bg: c.primarySoft, fg: c.primary };
    case "success": return { bg: c.successSoft, fg: c.success };
    case "warning": return { bg: c.warningSoft, fg: c.warning };
    case "danger": return { bg: c.dangerSoft, fg: c.danger };
    default: return { bg: c.layerAlt, fg: c.textMuted };
  }
}

export function Chip({ label, tone = "neutral", icon }: { label: string; tone?: Tone; icon?: IconName }) {
  const c = usePalette();
  const { bg, fg } = toneColors(c, tone);
  return (
    <View style={[s.chip, { backgroundColor: bg }]}>
      {icon && <Icon name={icon} size={14} color={fg} strokeWidth={2.2} />}
      <Txt v="caption" w="semibold" style={{ color: fg }}>{label}</Txt>
    </View>
  );
}

export function Notice({ tone = "info", title, children, action }: { tone?: Tone; title?: string; children?: ReactNode; action?: ReactNode }) {
  const c = usePalette();
  const { bg, fg } = toneColors(c, tone);
  const icon: IconName = tone === "success" ? "check" : tone === "danger" || tone === "warning" ? "alert" : "info";
  return (
    <View accessibilityRole="alert" style={[s.notice, { backgroundColor: bg }]}>
      <Icon name={icon} size={18} color={fg} />
      <View style={{ flex: 1, gap: 2 }}>
        {title && <Txt v="small" w="semibold">{title}</Txt>}
        {typeof children === "string" ? <Txt v="small">{children}</Txt> : children}
        {action}
      </View>
    </View>
  );
}

export function Strip({ tone, icon, text, onPress }: { tone: Tone; icon: IconName; text: string; onPress?: () => void }) {
  const c = usePalette();
  const { rtl } = useLang();
  const { bg, fg } = toneColors(c, tone);
  const body = (
    <View accessibilityLiveRegion="polite" style={[s.strip, { backgroundColor: bg }, onPress && { minHeight: 44 }]}>
      <Icon name={icon} size={16} color={fg} />
      <Txt v="caption" w="semibold" style={{ color: fg, flex: 1 }}>{text}</Txt>
      {onPress && (
        <View style={rtl ? { transform: [{ scaleX: -1 }] } : undefined}>
          <Icon name="chevron" size={16} color={fg} />
        </View>
      )}
    </View>
  );
  return onPress ? <Pressable accessibilityRole="button" accessibilityLabel={text} onPress={onPress}>{body}</Pressable> : body;
}

// ---------- Controls ----------

export function Button({
  label, onPress, kind = "primary", icon, busy, disabled, size = "m", style, accessibilityHint,
}: {
  label: string; onPress: () => void; kind?: "primary" | "secondary" | "ghost" | "danger"; icon?: IconName; busy?: boolean;
  disabled?: boolean; size?: "m" | "l"; style?: StyleProp<ViewStyle>; accessibilityHint?: string;
}) {
  const c = usePalette();
  const bg = { primary: c.primary, secondary: c.layer, ghost: "transparent", danger: c.danger }[kind];
  const fg = kind === "primary" ? c.onPrimary : kind === "danger" ? "#fff" : c.primary;
  const off = disabled || busy;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={accessibilityHint}
      accessibilityState={{ disabled: !!off, busy: !!busy }}
      disabled={off}
      onPress={onPress}
      style={({ pressed }) => [
        s.btn,
        { minHeight: size === "l" ? 56 : 48, backgroundColor: bg, opacity: off ? 0.5 : pressed ? 0.85 : 1 },
        kind === "secondary" && { borderWidth: 1, borderColor: c.primary },
        style,
      ]}
    >
      {busy ? <ActivityIndicator color={fg} /> : icon ? <Icon name={icon} size={20} color={fg} /> : null}
      <Txt w="semibold" style={{ color: fg }}>{label}</Txt>
    </Pressable>
  );
}

export function ListItem({ title, sub, right, onPress, icon }: { title: string; sub?: string; right?: ReactNode; onPress?: () => void; icon?: IconName }) {
  const c = usePalette();
  const { rtl } = useLang();
  const body = (
    <View style={[s.row, { paddingVertical: space.m, gap: space.m, minHeight: 48 }]}>
      {icon && <Icon name={icon} color={c.textMuted} />}
      <View style={{ flex: 1 }}>
        <Txt>{title}</Txt>
        {sub && <Txt v="small" tone="textMuted">{sub}</Txt>}
      </View>
      {right}
      {onPress && (
        <View style={rtl ? { transform: [{ scaleX: -1 }] } : undefined}>
          <Icon name="chevron" size={18} color={c.textMuted} />
        </View>
      )}
    </View>
  );
  return onPress ? (
    <Pressable accessibilityRole="button" onPress={onPress} style={({ pressed }) => ({ opacity: pressed ? 0.6 : 1 })}>{body}</Pressable>
  ) : body;
}

export function Divider() {
  const c = usePalette();
  return <View style={{ height: StyleSheet.hairlineWidth, backgroundColor: c.border }} />;
}

export function Field({ label, error, help, ...input }: TextInputProps & { label: string; error?: string | null; help?: string }) {
  const c = usePalette();
  const { lang, rtl } = useLang();
  return (
    <View style={{ gap: space.xs }}>
      <Txt v="small" tone="textMuted">{label}</Txt>
      <TextInput
        placeholderTextColor={c.textMuted}
        accessibilityLabel={label}
        {...input}
        style={[
          s.input,
          { backgroundColor: c.layerAlt, color: c.text, borderBottomColor: error ? c.danger : c.border, fontFamily: fonts(lang).regular, textAlign: rtl ? "right" : "left" },
          input.multiline && { minHeight: 88, textAlignVertical: "top" },
        ]}
      />
      {error ? <Txt v="caption" tone="danger">{error}</Txt> : help ? <Txt v="caption" tone="textMuted">{help}</Txt> : null}
    </View>
  );
}

export function Segmented<T extends string>({ value, options, onChange }: { value: T; options: { value: T; label: string }[]; onChange: (v: T) => void }) {
  const c = usePalette();
  return (
    <View style={[s.row, { backgroundColor: c.layerAlt, borderRadius: radius.m, padding: 3, gap: 3 }]} accessibilityRole="tablist">
      {options.map((o) => {
        const on = o.value === value;
        return (
          <Pressable
            key={o.value}
            accessibilityRole="tab"
            accessibilityState={{ selected: on }}
            onPress={() => onChange(o.value)}
            style={{ flex: 1, minHeight: 40, alignItems: "center", justifyContent: "center", borderRadius: radius.m - 2, backgroundColor: on ? c.layer : "transparent" }}
          >
            <Txt v="small" w={on ? "semibold" : "regular"} tone={on ? "text" : "textMuted"} numberOfLines={1}>{o.label}</Txt>
          </Pressable>
        );
      })}
    </View>
  );
}

export function Skeleton({ h = 72 }: { h?: number }) {
  const c = usePalette();
  const a = useRef(new Animated.Value(0.5)).current;
  useEffect(() => {
    const loop = Animated.loop(Animated.sequence([
      Animated.timing(a, { toValue: 1, duration: 700, useNativeDriver: true }),
      Animated.timing(a, { toValue: 0.5, duration: 700, useNativeDriver: true }),
    ]));
    loop.start();
    return () => loop.stop();
  }, [a]);
  return <Animated.View style={{ height: h, borderRadius: radius.m, backgroundColor: c.layerAlt, opacity: a }} />;
}

export function Empty({ text, action }: { text: string; action?: ReactNode }) {
  return (
    <View style={{ alignItems: "center", paddingVertical: space.xl, gap: space.m }}>
      <StarTile />
      <Txt tone="textMuted" center>{text}</Txt>
      {action}
    </View>
  );
}

/** Small eight-pointed star tile: the Tunisian motif used on empty states. */
export function StarTile({ size = 40 }: { size?: number }) {
  const c = usePalette();
  return (
    <View style={{ width: size, height: size, alignItems: "center", justifyContent: "center" }}>
      <View style={{ position: "absolute", width: size * 0.62, height: size * 0.62, borderWidth: 2, borderColor: c.primary, opacity: 0.5 }} />
      <View style={{ position: "absolute", width: size * 0.62, height: size * 0.62, borderWidth: 2, borderColor: c.primary, opacity: 0.5, transform: [{ rotate: "45deg" }] }} />
      <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: "#da1e28" }} />
    </View>
  );
}

// ---------- Sheet ----------

export function Sheet({ open, onClose, title, children }: { open: boolean; onClose: () => void; title: string; children: ReactNode }) {
  const c = usePalette();
  const insets = useSafeAreaInsets();
  const { t } = useLang();
  return (
    <Modal visible={open} transparent animationType="slide" onRequestClose={onClose} statusBarTranslucent>
      <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : undefined} style={{ flex: 1, justifyContent: "flex-end" }}>
        <Pressable accessibilityLabel={t("close")} style={[StyleSheet.absoluteFill, { backgroundColor: "rgba(22,22,22,0.5)" }]} onPress={onClose} />
        <View style={[s.sheet, { backgroundColor: c.layer, paddingBottom: insets.bottom + space.l }]}>
          <View style={[s.row, { marginBottom: space.s }]}>
            <Txt v="title" w="semibold" style={{ flex: 1 }} accessibilityRole="header">{title}</Txt>
            <Pressable accessibilityRole="button" accessibilityLabel={t("close")} hitSlop={12} onPress={onClose}>
              <Icon name="close" color={c.textMuted} />
            </Pressable>
          </View>
          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: space.l }}>{children}</ScrollView>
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
  const c = usePalette();
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const show = useCallback((text: string, tone: Tone = "success") => {
    setMsg({ text, tone });
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setMsg(null), 3500);
  }, []);
  const fg = msg ? { success: "#42be65", info: "#78a9ff", warning: "#f1c21b", danger: "#ff8389", neutral: c.bg }[msg.tone] : c.bg;
  return (
    <ToastCtx.Provider value={show}>
      {children}
      {msg && (
        <View pointerEvents="none" style={[s.toast, { bottom: insets.bottom + 84, backgroundColor: c.text }]} accessibilityLiveRegion="polite">
          <Icon name={msg.tone === "success" ? "check" : msg.tone === "info" ? "info" : "alert"} size={18} color={fg} />
          <Txt v="small" w="semibold" style={{ color: c.bg, flex: 1 }}>{msg.text}</Txt>
        </View>
      )}
    </ToastCtx.Provider>
  );
}

const s = StyleSheet.create({
  header: { flexDirection: "row", alignItems: "center", paddingHorizontal: space.l, paddingBottom: space.s, gap: space.s },
  headerBtn: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  badge: { position: "absolute", top: 6, end: 4, minWidth: 16, height: 16, borderRadius: 8, alignItems: "center", justifyContent: "center", paddingHorizontal: 3 },
  row: { flexDirection: "row", alignItems: "center" },
  chip: { flexDirection: "row", alignItems: "center", gap: 4, paddingHorizontal: space.s, paddingVertical: 3, borderRadius: radius.round, alignSelf: "flex-start" },
  notice: { flexDirection: "row", gap: space.s, padding: space.m, borderRadius: radius.m },
  strip: { flexDirection: "row", alignItems: "center", gap: space.s, paddingHorizontal: space.l, paddingVertical: space.s },
  btn: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: space.s, borderRadius: radius.m, paddingHorizontal: space.l },
  input: { minHeight: 48, paddingHorizontal: space.m, fontSize: 16, borderBottomWidth: 1, borderRadius: radius.s },
  sheet: { borderTopLeftRadius: radius.l, borderTopRightRadius: radius.l, padding: space.l, maxHeight: "88%" },
  toast: { position: "absolute", start: space.l, end: space.l, flexDirection: "row", gap: space.m, alignItems: "center", padding: space.m, borderRadius: radius.m },
});
