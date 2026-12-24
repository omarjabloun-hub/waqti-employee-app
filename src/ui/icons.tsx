/* One icon of Waqti's own set. The line takes `color`, the solid part takes
   `solid` (blue unless the place says otherwise). */
import { View } from "react-native";
import Svg, { Path } from "react-native-svg";
import { useLang } from "../i18n/lang";
import { ICONS, MIRRORED, type WaqtiIcon } from "./icon-paths";
import { usePalette } from "./theme";

export type IconName = WaqtiIcon;

export function Icon({ name, size = 22, color, solid }: { name: IconName; size?: number; color?: string; solid?: string }) {
  const c = usePalette();
  const { rtl } = useLang();
  const [line, fill] = ICONS[name];
  const svg = (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      {!!line && <Path d={line} fill="none" stroke={color ?? c.ink} strokeWidth={2} strokeLinejoin="miter" strokeMiterlimit={10} />}
      {!!fill && <Path d={fill} fill={solid ?? c.blueText} />}
    </Svg>
  );
  return rtl && MIRRORED.has(name) ? <View style={{ transform: [{ scaleX: -1 }] }}>{svg}</View> : svg;
}
