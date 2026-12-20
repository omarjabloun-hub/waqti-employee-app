/* The Waqti mark, same as the web app and the site (workforce-management
   packages/ui/src/brand.tsx, docs/brand/waqti-logo.svg): three colleagues
   standing around a clock; the red head is the Tunisian accent. */
import Svg, { Circle, G, Path, Rect } from "react-native-svg";

export function Logo({ size = 64, plate = true }: { size?: number; plate?: boolean }) {
  const line = { fill: "none", stroke: "#fff", strokeWidth: 4, strokeLinecap: "round" as const };
  return (
    <Svg width={size} height={size} viewBox="0 0 64 64" accessibilityLabel="Waqti">
      {plate && <Rect width={64} height={64} rx={16} fill="#1747c9" />}
      <G transform="translate(32 33.2) scale(.9) translate(-32 -32)">
        <Path d="M24.8 21.2A7.2 7.2 0 0 1 39.2 21.2" {...line} />
        <Circle cx={32} cy={7} r={4.2} fill="#da1e28" />
        <Path d="M44.95 31.16A7.2 7.2 0 0 1 37.75 43.64" {...line} />
        <Circle cx={53.65} cy={44.5} r={4.2} fill="#fff" />
        <Path d="M26.25 43.64A7.2 7.2 0 0 1 19.05 31.16" {...line} />
        <Circle cx={10.35} cy={44.5} r={4.2} fill="#fff" />
        <Path d="M32 32V26.6M32 32l3.8 2.2" {...line} strokeWidth={2.8} />
      </G>
    </Svg>
  );
}
