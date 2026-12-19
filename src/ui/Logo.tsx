/* The Waqti mark: a clock between two people (the red dot is the employee). */
import Svg, { Circle, Path, Rect } from "react-native-svg";

export function Logo({ size = 64, plate = true }: { size?: number; plate?: boolean }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 64 64" accessibilityLabel="Waqti">
      {plate && <Rect width={64} height={64} rx={16} fill="#1747c9" />}
      <Circle cx={32} cy={33} r={11.5} fill="none" stroke="#fff" strokeWidth={3.6} />
      <Path d="M32 33v-6.5M32 33l4.6 2.7" stroke="#fff" strokeWidth={3.2} strokeLinecap="round" />
      <Circle cx={12} cy={20.5} r={4.6} fill="#fff" />
      <Path d="M5.5 47V37a7.2 7.2 0 0 1 12.6-4.8" fill="none" stroke="#fff" strokeWidth={4} strokeLinecap="round" />
      <Circle cx={52} cy={20.5} r={4.6} fill="#da1e28" />
      <Path d="M58.5 47V37a7.2 7.2 0 0 0 -12.6-4.8" fill="none" stroke="#fff" strokeWidth={4} strokeLinecap="round" />
    </Svg>
  );
}
