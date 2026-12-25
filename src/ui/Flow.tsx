/* The app is one continuous page, as on the web: clock, plan, hours and leave
   follow each other. The bar at the bottom shows where you are: its blue line
   slides from one icon to the next as you scroll, and a tap takes you there. */
import { useFocusEffect } from "expo-router";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ComponentRef, type ReactNode } from "react";
import { Animated, BackHandler, Platform, Pressable, ScrollView, StyleSheet, View, type LayoutChangeEvent, type StyleProp, type ViewStyle } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useLang } from "../i18n/lang";
import { stops } from "../lib/scroll";
import { Icon, type IconName } from "./icons";
import { Txt, usePull } from "./kit";
import { space, useCalm, usePalette } from "./theme";

/** `pieces`: the content is made of <Piece>s, instead of being one block. */
export type Part = { id: string; icon: IconName; label: string; content: ReactNode; pieces?: boolean };

const Measure = createContext<(piece: number, height: number) => void>(() => {});

/** A block of the page. The page holds on to the first block in view: when something above it comes, goes or
    grows (a notice, a list that loads), what the person is reading stays where it is. */
export function Piece({ n = 0, style, children }: { n?: number; style?: StyleProp<ViewStyle>; children: ReactNode }) {
  const measured = useContext(Measure);
  return (
    <View collapsable={false} onLayout={(e: LayoutChangeEvent) => measured(n, Math.round(e.nativeEvent.layout.height))} style={[s.part, style]}>
      {children}
    </View>
  );
}

export function Flow({ parts, top, banners, onRefresh, refreshing }: { parts: Part[]; top: ReactNode; banners?: ReactNode; onRefresh: () => void; refreshing: boolean }) {
  const c = usePalette();
  const calm = useCalm();
  const insets = useSafeAreaInsets();
  const { rtl } = useLang();
  const pull = usePull(onRefresh, refreshing);
  const y = useRef(new Animated.Value(0)).current;
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  // For each part, the heights of its pieces.
  const [sizes, setSizes] = useState<number[][]>(() => parts.map(() => []));
  // The parts follow each other without a gap, so each one starts where the ones before it end.
  const tops = useMemo(() => sizes.map((_, i) => sizes.slice(0, i).flat().reduce((a, h) => a + h, 0)), [sizes]);
  const [height, setHeight] = useState(0);
  const [bar, setBar] = useState(0);
  const [here, setHere] = useState(0);
  // The clock comes first, alone: the punch gets the phone and the network before the rest of the page.
  const [rest, setRest] = useState(false);
  useEffect(() => {
    const id = setTimeout(() => setRest(true), 350);
    return () => clearTimeout(id);
  }, []);

  const path = useMemo(() => stops(tops, height, calm), [tops, height, calm]);
  const live = useRef({ path, tops });
  live.current = { path, tops };

  // Where a tap wants to go. The parts above may still be loading and growing, so the target is read again when they do.
  const goal = useRef<{ part: number; until: number } | null>(null);
  const go = useCallback(
    (part: number) => {
      goal.current = { part, until: Date.now() + 1200 };
      scroll.current?.scrollTo({ y: live.current.tops[part], animated: !calm });
    },
    [calm],
  );
  const count = parts.length;
  const measure = useMemo(
    () =>
      Array.from({ length: count }, (_, i) => (piece: number, h: number) =>
        setSizes((all) => {
          if (all[i][piece] === h) return all;
          const mine = [...all[i]];
          mine[piece] = h;
          return all.map((v, k) => (k === i ? mine : v));
        }),
      ),
    [count],
  );
  useEffect(() => {
    const g = goal.current;
    if (g && Date.now() < g.until) scroll.current?.scrollTo({ y: tops[g.part], animated: !calm });
  }, [tops, calm]);

  const onScroll = useMemo(
    () =>
      Animated.event([{ nativeEvent: { contentOffset: { y } } }], {
        useNativeDriver: Platform.OS !== "web",
        listener: (e: { nativeEvent: { contentOffset: { y: number } } }) => {
          const at = e.nativeEvent.contentOffset.y;
          const { input } = live.current.path;
          let k = 0;
          for (let i = 1; 2 * i < input.length; i++) if (at >= (input[2 * i - 1] + input[2 * i]) / 2) k = i;
          setHere(k);
        },
      }),
    [y],
  );

  // Android's back button: to the clock first, then out of the app.
  useFocusEffect(
    useCallback(() => {
      const sub = BackHandler.addEventListener("hardwareBackPress", () => {
        if (here === 0) return false;
        go(0);
        return true;
      });
      return () => sub.remove();
    }, [here, go]),
  );

  const part = bar / parts.length;
  const x = Animated.multiply(y.interpolate({ inputRange: path.input, outputRange: path.output, extrapolate: "clamp" }), rtl ? -part : part);

  return (
    <View style={{ flex: 1, backgroundColor: c.ground }}>
      <View style={[s.top, { paddingTop: insets.top, height: insets.top + 56, borderBottomColor: c.line }]}>{top}</View>
      {banners}
      <Animated.ScrollView
        ref={scroll}
        onLayout={(e: LayoutChangeEvent) => setHeight(e.nativeEvent.layout.height)}
        onScroll={onScroll}
        scrollEventThrottle={16}
        onScrollBeginDrag={() => (goal.current = null)}
        refreshControl={pull}
        keyboardShouldPersistTaps="handled"
        maintainVisibleContentPosition={HOLD}
      >
        {parts.map((p, i) => (
          <Measure.Provider key={p.id} value={measure[i]}>
            {p.pieces ? (
              p.content
            ) : (
              <Piece style={[i > 0 && { borderTopWidth: 1, borderColor: c.line, paddingTop: 36 }, (i === parts.length - 1 || !rest) && i > 0 && { minHeight: height }]}>
                {(i === 0 || rest) && p.content}
              </Piece>
            )}
          </Measure.Provider>
        ))}
      </Animated.ScrollView>
      <View onLayout={(e: LayoutChangeEvent) => setBar(e.nativeEvent.layout.width)} accessibilityRole="tablist" style={[s.nav, { backgroundColor: c.ground, borderTopColor: c.line, paddingBottom: insets.bottom }]}>
        {bar > 0 && <Animated.View style={{ position: "absolute", top: -1, start: 0, width: part, height: 3, backgroundColor: c.blueText, transform: [{ translateX: x }] }} />}
        {parts.map((p, i) => {
          const on = i === here;
          return (
            <Pressable key={p.id} accessibilityRole="tab" accessibilityState={{ selected: on }} accessibilityLabel={p.label} onPress={() => go(i)} style={({ pressed }) => [s.tab, pressed && { backgroundColor: c.mist }]}>
              <Icon name={p.icon} size={23} color={on ? c.ink : c.ink2} />
              <Txt v="caption" w={on ? "bold" : "semibold"} tone={on ? "blueText" : "ink2"} numberOfLines={1} style={{ fontSize: 12, lineHeight: 17 }}>{p.label}</Txt>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

const HOLD = { minIndexForVisible: 0 };

const s = StyleSheet.create({
  top: { flexDirection: "row", alignItems: "center", paddingHorizontal: space.l, borderBottomWidth: 1 },
  part: { paddingHorizontal: space.l, paddingTop: 20, paddingBottom: 40, gap: space.xl },
  nav: { flexDirection: "row", borderTopWidth: 1 },
  tab: { flex: 1, minHeight: 60, alignItems: "center", justifyContent: "center", gap: 3 },
});
