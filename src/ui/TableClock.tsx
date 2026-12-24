/* The logo as a clock that runs: the hands show the time, and the person at the
   top is you. Not clocked in yet, or on a break, you stand a step away from the
   table (amber: it waits for you). You take your seat as you slide, and turn
   blue once you are at work. When the day is over your place is empty. */
import { useEffect, useRef } from "react";
import { Animated, Easing, View } from "react-native";
import Svg, { Circle, Path } from "react-native-svg";
import { MARK, handsAt, seatsOf, tableTop } from "./mark";
import { useCalm, usePalette } from "./theme";

export type Seat = "ready" | "in" | "break" | "done";

/** How far from the table one stands, in units of the drawing (the mark is 100 wide). */
const AWAY = 11;
const TOP = 6;
/** Slimmer hands than the logo: here they are read. */
const HANDS = { ...MARK.normal, w: 7, m: 23, h: 15 };

export function TableClock({ minute, seat, slide, size = 190 }: { minute: number; seat: Seat; slide: Animated.Value; size?: number }) {
  const c = usePalette();
  const calm = useCalm();
  const k = size / 100;
  const [me, ...others] = seatsOf(MARK.normal);
  const [x, y, r] = me;
  const seated = seat === "in";
  const table = seat === "done" ? c.line2 : c.logo;

  // 1 at the table, 0 a step away. The slider adds its own part, in the direction that applies.
  const base = useRef(new Animated.Value(seated ? 1 : 0)).current;
  const blue = useRef(new Animated.Value(seated ? 1 : 0)).current;
  const landed = useRef(0);
  useEffect(() => {
    const id = slide.addListener(({ value }) => (landed.current = value));
    return () => slide.removeListener(id);
  }, [slide]);
  const was = useRef(seated);
  useEffect(() => {
    if (was.current === seated) return;
    was.current = seated;
    const to = seated ? 1 : 0;
    if (calm || landed.current > 0.5) {
      // The slide already brought the person there: the state takes over from it.
      slide.stopAnimation();
      slide.setValue(0);
      base.setValue(to);
    } else Animated.timing(base, { toValue: to, duration: 420, easing: Easing.bezier(0.2, 1.1, 0.4, 1), useNativeDriver: true }).start();
    Animated.timing(blue, { toValue: to, duration: calm ? 0 : 200, useNativeDriver: true }).start();
  }, [seated, calm, base, blue, slide]);

  const at = Animated.add(base, Animated.multiply(slide, Animated.subtract(1, Animated.multiply(base, 2))));
  const move = at.interpolate({ inputRange: [0, 1], outputRange: [-AWAY * k, 0] });
  const round = { position: "absolute" as const, left: (x - r) * k, top: (y - r + TOP) * k, width: 2 * r * k, height: 2 * r * k, borderRadius: r * k };

  return (
    // A clock is not mirrored in Arabic: left is left.
    <View style={{ width: size, height: (94 + TOP) * k, direction: "ltr" }} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Svg width={size} height={(94 + TOP) * k} viewBox={`0 ${-TOP} 100 ${94 + TOP}`}>
        <Path d={tableTop(MARK.normal)} fill={table} />
        <Path d={handsAt(minute, HANDS)} fill={c.ground} />
        {others.map(([a, b, q], i) => (
          <Circle key={i} cx={a} cy={b} r={q} fill={table} />
        ))}
      </Svg>
      <Animated.View style={[round, { transform: [{ translateY: move }] }, seat === "done" ? { borderWidth: 2, borderColor: c.line2 } : { backgroundColor: c.amber }]} />
      <Animated.View style={[round, { transform: [{ translateY: move }], backgroundColor: c.logo, opacity: blue }]} />
    </View>
  );
}
