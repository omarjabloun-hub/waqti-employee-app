/* The Waqti mark, the same as the web app and the site: three people around a
   table that is a clock, one of them in amber. `plain` stands on the page,
   `blue` on a blue ground. */
import { StyleSheet, Text, View } from "react-native";
import Svg, { Circle, Path } from "react-native-svg";
import { useLang } from "../i18n/lang";
import { FONT } from "./fonts";
import { MARK, clockHands, seatsOf, tableTop } from "./mark";
import { usePalette } from "./theme";

export function Mark({ size = 32 }: { size?: number }) {
  const c = usePalette();
  const v = size < 28 ? MARK.small : MARK.normal;
  return (
    <Svg width={size} height={size} viewBox="0 0 100 100" accessibilityLabel="Waqti">
      <Path d={tableTop(v) + clockHands(v, 60, 300)} fillRule="evenodd" fill={c.logo} />
      {seatsOf(v).map(([x, y, r], i) => (
        <Circle key={i} cx={x} cy={y} r={r} fill={i ? c.logo : c.amber} />
      ))}
    </Svg>
  );
}

/** Mark and name together, in Latin or Arabic letters. */
export function Logo({ size = 24 }: { size?: number }) {
  const c = usePalette();
  const { t } = useLang();
  return (
    <View style={s.row} accessible accessibilityLabel={t("app_name")}>
      <Mark size={Math.round(size * 1.34)} />
      <Text maxFontSizeMultiplier={1.2} style={{ fontFamily: FONT.brand, fontSize: size, lineHeight: Math.round(size * 1.5), color: c.ink, includeFontPadding: false }}>
        {t("app_name")}
      </Text>
    </View>
  );
}

const s = StyleSheet.create({ row: { flexDirection: "row", alignItems: "center", gap: 7 } });
