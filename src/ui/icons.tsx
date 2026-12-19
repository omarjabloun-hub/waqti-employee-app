/* Line icons drawn in the spirit of Carbon's (2px strokes on a 24 grid). */
import Svg, { Circle, Path, Rect } from "react-native-svg";

export type IconName =
  | "clock" | "calendar" | "hours" | "leave" | "bell" | "user" | "check" | "alert" | "offline"
  | "pin" | "chevron" | "chevronBack" | "plus" | "pause" | "play" | "logout" | "globe" | "server" | "info" | "close" | "sync" | "shield";

export function Icon({ name, size = 22, color = "#161616", strokeWidth = 1.8 }: { name: IconName; size?: number; color?: string; strokeWidth?: number }) {
  const p = { stroke: color, strokeWidth, fill: "none", strokeLinecap: "round" as const, strokeLinejoin: "round" as const };
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      {name === "clock" && (<><Circle cx={12} cy={12} r={9} {...p} /><Path d="M12 7v5l3.5 2" {...p} /></>)}
      {name === "calendar" && (<><Rect x={3.5} y={5} width={17} height={15} rx={1.5} {...p} /><Path d="M3.5 10h17M8 3v4M16 3v4" {...p} /></>)}
      {name === "hours" && (<><Path d="M4 20V10M10 20V4M16 20v-7M21 20H3" {...p} /></>)}
      {name === "leave" && (<><Path d="M12 3c4.5 0 8 3 8 7H4c0-4 3.5-7 8-7zM12 10v10M8 20h8" {...p} /></>)}
      {name === "bell" && (<><Path d="M6 16V11a6 6 0 1 1 12 0v5l1.5 2h-15L6 16zM10 20a2 2 0 0 0 4 0" {...p} /></>)}
      {name === "user" && (<><Circle cx={12} cy={8} r={4} {...p} /><Path d="M4 21c0-4.4 3.6-7 8-7s8 2.6 8 7" {...p} /></>)}
      {name === "check" && <Path d="M5 12.5l4.5 4.5L19 7.5" {...p} />}
      {name === "alert" && (<><Path d="M12 3l9.5 17h-19L12 3z" {...p} /><Path d="M12 10v4.5M12 17.5v.5" {...p} /></>)}
      {name === "offline" && (<><Path d="M2 8.5a15 15 0 0 1 5-2.8M22 8.5A15 15 0 0 0 11 4.6M5.5 12.2a10 10 0 0 1 3-1.8M18.5 12.2a10 10 0 0 0-4-2M9 15.8a5 5 0 0 1 6 0M12 19.5v.5M3 3l18 18" {...p} /></>)}
      {name === "pin" && (<><Path d="M12 21s-7-6.2-7-11.5a7 7 0 0 1 14 0C19 14.8 12 21 12 21z" {...p} /><Circle cx={12} cy={9.5} r={2.5} {...p} /></>)}
      {name === "chevron" && <Path d="M9 5l7 7-7 7" {...p} />}
      {name === "chevronBack" && <Path d="M15 5l-7 7 7 7" {...p} />}
      {name === "plus" && <Path d="M12 5v14M5 12h14" {...p} />}
      {name === "pause" && <Path d="M9 5v14M15 5v14" {...p} />}
      {name === "play" && <Path d="M7 4.5l12 7.5-12 7.5V4.5z" {...p} />}
      {name === "logout" && <Path d="M14 4h5v16h-5M10 8l-4 4 4 4M6 12h10" {...p} />}
      {name === "globe" && (<><Circle cx={12} cy={12} r={9} {...p} /><Path d="M3 12h18M12 3c2.5 2.5 3.5 5.5 3.5 9s-1 6.5-3.5 9c-2.5-2.5-3.5-5.5-3.5-9S9.5 5.5 12 3z" {...p} /></>)}
      {name === "server" && (<><Rect x={4} y={4} width={16} height={7} rx={1} {...p} /><Rect x={4} y={13} width={16} height={7} rx={1} {...p} /><Path d="M8 7.5h.01M8 16.5h.01" {...p} /></>)}
      {name === "info" && (<><Circle cx={12} cy={12} r={9} {...p} /><Path d="M12 11v6M12 7.5v.5" {...p} /></>)}
      {name === "close" && <Path d="M6 6l12 12M18 6L6 18" {...p} />}
      {name === "sync" && <Path d="M20 8a8 8 0 0 0-14.5-1.5M4 4v3h3M4 16a8 8 0 0 0 14.5 1.5M20 20v-3h-3" {...p} />}
      {name === "shield" && <Path d="M12 3l7.5 3v5.5c0 4.5-3.2 8.2-7.5 9.5-4.3-1.3-7.5-5-7.5-9.5V6L12 3z" {...p} />}
    </Svg>
  );
}
