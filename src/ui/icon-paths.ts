/*
  Waqti's own icons, copied from workforce-management packages/ui/src/icons.tsx:
  24 grid, one 2 px line, square ends, and one solid part that says what the
  icon is about (a solid circle is a person, a solid square is a time). Never
  mixed with another icon set. Keep the two files in step; what only the phone
  needs is at the end.
  Each icon: [line, solid].
*/
export const ICONS = {
  // Subjects
  today: ["M3 3h18v18h-18zM12 7v6h5", ""],
  planning: ["M3 3h9v4h-9zM3 17h7v4h-7z", "M9 10h13v4h-13z"],
  calendar: ["M3 5h18v16h-18zM3 10h18M8 2v5M16 2v5", "M12 13h5v5h-5z"],
  leave: ["M3 13a9 9 0 0118 0zM12 4v17M2 21h20", "M14.9 18a2.6 2.6 0 105.2 0 2.6 2.6 0 10-5.2 0z"],
  absence: ["M2 21v-1a7 6 0 0114 0v1M17 8l5 5M22 8l-5 5", "M5 7a4 4 0 108 0 4 4 0 10-8 0z"],
  talent: ["M2 21h4v-6h8V9h8", "M6.4 10.6a3 3 0 106 0 3 3 0 10-6 0z"],
  pay: ["M2 5h20v14h-20zM6 10v4M18 10v4", "M10 10h4v4h-4z"],
  team: ["M3 21v-1a7 6 0 0114 0v1M16 4.5a3.5 3.5 0 010 6.6M19 15.2a6 6 0 013 4.8v1", "M6 7a4 4 0 108 0 4 4 0 10-8 0z"],
  request: ["M3 13l3-9h12l3 9v8H3zM3 14h5v3h8v-3h5", "M10 8h4v4h-4z"],
  document: ["M5 2h9l5 5v15H5zM9 13h6M9 17h6", "M13 2h1l5 5v1h-6z"],
  settings: ["M3 7h3M12 7h9M3 17h9M18 17h3M13 14.5h5v5h-5z", "M6.5 4h5.5v6h-5.5z"],
  // A day of work
  in: ["M13 3h8v18h-8M2 12h11M9 7.5l4.5 4.5L9 16.5", ""],
  out: ["M11 3H3v18h8M9 12h12M16.5 7.5L21 12l-4.500 4.500", ""],
  pause: ["M4 9h12v7a4 4 0 01-4 4H8a4 4 0 01-4-4zM16 11h4v5h-4M8 2v4M12 2v4", ""],
  resume: ["M3 3h18v18H3z", "M9 7.5l8 4.500-8 4.500z"],
  late: ["M21 10V3H3v18h8M12 7v5H8M18 13v5M18 20v2", ""],
  overtime: ["M21 10V3H3v18h8M12 7v5H8M18 13v9M13.500 17.500h9", ""],
  forgot: ["M7 3H3v4M17 3h4v4M7 21H3v-4M17 21h4v-4M12 6.500v7", "M10.9 15.5h2.2v2.2h-2.2z"],
  kiosk: ["M4 2h16v20h-16zM8 6h8", "M8.6 14.5a3.4 3.4 0 106.8 0 3.4 3.4 0 10-6.8 0z"],
  phone: ["M6 2h12v20h-12zM10 18h4", ""],
  place: ["M12 22l-6-8.500a7.200 7.200 0 1112 0z", "M9.4 9.3a2.6 2.6 0 105.2 0 2.6 2.6 0 10-5.2 0z"],
  replace: ["M2 21v-1a6 5.500 0 0111.500-2M15 6h6M18.500 3L21.500 6l-3 3M22 14h-6M18.500 11l-3 3 3 3", "M4.3 8a3.7 3.7 0 107.4 0 3.7 3.7 0 10-7.4 0z"],
  // Shifts: the sun is a square, because it tells the time
  morning: ["M2 19h20M12 3v4M4.500 8l2.500 2.500M19.500 8L17 10.500", "M7 13h10v5h-10z"],
  midday: ["M12 1.500v3.500M12 19v3.500M1.500 12H5M19 12h3.500M4.500 4.500L7 7M17 17l2.500 2.500M19.500 4.500L17 7M7 17l-2.500 2.500", "M8 8h8v8h-8z"],
  evening: ["M2 14h20M6 18h12M9.500 22h5", "M7 7h10v6h-10z"],
  night: ["M20.500 14.500A9 9 0 119.500 3.500a7 7 0 0011 11z", "M16 3h4v4h-4z"],
  rest: ["M3 4v17M3 17h18M21 21v-8H11v4", "M4.6 12.5a2.4 2.4 0 104.8 0 2.4 2.4 0 10-4.8 0z"],
  holiday: ["M5 22V3M5 4h15l-4 4.500L20 13H5", ""],
  // Leave
  sick: ["M3 3h18v18h-18z", "M10 7h4v3h3v4h-3v3h-4v-3H7v-4h3z"],
  recover: ["M7 4v5H2M3 9a9 9 0 111 7.500M12 7.500v5h4", ""],
  unpaid: ["M7 5H2v14h3M10 19h12V5h-3M5 22L19 2", "M10 10h4v4h-4z"],
  // People and careers
  user: ["M4 21v-1a8 6 0 0116 0v1", "M7.5 7.5a4.5 4.5 0 109 0 4.5 4.5 0 10-9 0z"],
  hire: ["M2 21v-1a7 6 0 0114 0v1M19 8v6M16 11h6", "M5 7a4 4 0 108 0 4 4 0 10-8 0z"],
  present: ["M2 21v-1a7 6 0 0114 0v1M16 11l2.500 2.500L22.500 9", "M5 7a4 4 0 108 0 4 4 0 10-8 0z"],
  rise: ["M2 21v-1a7 6 0 0114 0v1M19.500 17V7M16 10.500L19.500 7l3.500 3.500", "M5 7a4 4 0 108 0 4 4 0 10-8 0z"],
  training: ["M1.500 9L12 4l10.500 5L12 14zM6 11.500V17c3 2.500 9 2.500 12 0v-5.500M22 9.500V16", ""],
  review: ["M9 4H5v18h14V4h-4M8.500 14l2.500 2.500 4.500-5", "M9 2h6v4h-6z"],
  skill: ["M3 3h18v18h-18zM7 7h10v10h-10z", "M10.5 10.5h3v3h-3z"],
  // Teams
  desk: ["M3 19h18M5 19v-1a7 7 0 0114 0v1M12 11V8M9 7h6", ""],
  shop: ["M5 8h14l1 13H4zM8 11V7a4 4 0 018 0v4", ""],
  till: ["M3 13h18v8h-18zM7 13V8h10v5M12 8V3M8 3h8", "M9.5 16h5v2.2h-5z"],
  workshop: ["M20.500 7a5.200 5.200 0 01-7 5.700L7 19.500A2.100 2.100 0 014 16.500l6.500-6.500A5.200 5.200 0 0117 3l-3 3.500.5 3 3 .5z", ""],
  support: ["M4 14v-2a8 8 0 0116 0v2M20 20a2 2 0 01-2 2h-5", "M3 14h4.5v6h-4.5zM16.5 14h4.5v6h-4.5z"],
  delivery: ["M5 17H2V5h12v12H9M14 9h4l4 4v4h-2M16 17h-2M5 18a2 2 0 104 0 2 2 0 10-4 0zM16 18a2 2 0 104 0 2 2 0 10-4 0z", ""],
  stock: ["M3 7l9-4 9 4v10l-9 4-9-4zM3 7l9 4 9-4M12 11v10", ""],
  security: ["M12 2l8 3v6c0 5-3.500 9-8 11-4.500-2-8-6-8-11V5z", "M9.5 8.5h5v5h-5z"],
  site: ["M4 21V3h10v18M14 9h6v12M2 21h20", "M7.5 7h3v3h-3zM7.5 12.5h3v3h-3z"],
  // Actions
  publish: ["M3 11.500L21 3l-7 18-3.500-7.500zM10.500 13.500L15 9", ""],
  export: ["M12 15V3M7.500 7.500L12 3l4.500 4.500M3 14v7h18v-7", ""],
  download: ["M12 3v12M7.500 10.500L12 15l4.500-4.500M3 14v7h18v-7", ""],
  print: ["M7 8V3h10v5M7 17H3V8h18v9h-4M7 14h10v7h-10z", ""],
  search: ["M3.5 10a6.5 6.5 0 1013 0 6.5 6.5 0 10-13 0zM15 15l6.500 6.500", ""],
  filter: ["M3 5h18M6.500 12h11M10 19h4", ""],
  edit: ["M4 20v-4L16 4l4 4L8 20zM13 7l4 4", ""],
  trash: ["M3 7h18M9 7V3h6v4M6 7v14h12V7M10 11v6M14 11v6", ""],
  undo: ["M4 9h11a5.500 5.500 0 010 11h-5M8.500 4.500L4 9l4.500 4.500", ""],
  lock: ["M4 11h16v10h-16zM8 11V7a4 4 0 018 0v4", "M11 14.5h2.5v3.5h-2.5z"],
  bell: ["M6 17v-7a6 6 0 0112 0v7M3 17h18", "M10 19h4v3h-4z"],
  mail: ["M2 5h20v14h-20zM2.500 6l9.500 7 9.500-7", ""],
  chat: ["M3 4h18v13h-9l-5 4.500V17H3z", "M7 9.5h2v2h-2zM11 9.5h2v2h-2zM15 9.5h2v2h-2z"],
  chart: ["M3 13h4.5v8h-4.5zM16.5 9h4.5v12h-4.5z", "M9 3h6v19h-6z"],
  table: ["M3 3h18v18h-18zM3 9h18M9 9v12", "M12 12h6v6h-6z"],
  language: ["M3 12a9 9 0 1018 0 9 9 0 10-18 0zM3 12h18M12 3c-5 5-5 13 0 18M12 3c5 5 5 13 0 18", ""],
  theme: ["M3 3h18v18h-18z", "M12 4h8v16h-8z"],
  more: ["", "M4 10.5h3v3h-3zM10.5 10.5h3v3h-3zM17 10.5h3v3h-3z"],
  menu: ["M3 6h18M3 12h18M3 18h18", ""],
  plus: ["M12 4v16M4 12h16", ""],
  check: ["M4 12.500l5.500 5.500L20.500 6.500", ""],
  close: ["M5 5l14 14M19 5L5 19", ""],
  next: ["M9 5l7 7-7 7", ""],
  prev: ["M15 5l-7 7 7 7", ""],
  down: ["M5 9l7 7 7-7", ""],
  up: ["M5 15l7-7 7 7", ""],
  forward: ["M3 12h17M14 6l6 6-6 6", ""],
  info: ["M3 3h18v18h-18zM12 11v6", "M11 7h2v2h-2z"],
  alert: ["M12 3L22 21H2zM12 10v5", "M11 17h2v2h-2z"],
  // Added for the app
  help: ["M3 3h18v18h-18zM9 10V7h6v4h-3v3", "M11 16h2v2h-2z"],
  eye: ["M1.5 12L7 6h10l5.500 6L17 18H7z", "M9.2 12a2.8 2.8 0 1 0 5.6 0a2.8 2.8 0 1 0 -5.6 0z"],
  eyeOff: ["M1.5 12L7 6h10l5.500 6L17 18H7zM4 21L20 3", ""],
  camera: ["M2 7h5l2-3h6l2 3h5v13H2z", "M8.6 13a3.4 3.4 0 1 0 6.8 0a3.4 3.4 0 1 0 -6.8 0z"],
  gift: ["M3 8h18v4h-18zM5 12v9h14v-9M12 8v13M12 8L7 3M12 8l5-5", ""],
  star: ["M12 2.500l3 6.300 6.800.8-5 4.700 1.300 6.800-6.100-3.400-6.100 3.400 1.300-6.800-5-4.700 6.800-.8z", ""],
  tree: ["M12 10v4M5 18v-4h14v4", "M8.4 6a3.6 3.6 0 1 0 7.2 0a3.6 3.6 0 1 0 -7.2 0zM2.5 17h5v5h-5zM9.5 17h5v5h-5zM16.5 17h5v5h-5z"],
  certificate: ["M2 4h20v12h-20zM6 8h7M6 12h4M15 17v5l2.500-2 2.500 2v-5", "M14.5 13.5a3 3 0 1 0 6 0a3 3 0 1 0 -6 0z"],
  external: ["M10 5H4v15h15v-6M14 4h6v6M20 4l-9 9", ""],
  wifi: ["M2 9c6-5.500 14-5.500 20 0M5.500 13c4-3.700 9-3.700 13 0", "M10.5 16.5h3v3h-3z"],
  history: ["M4 4v5h5M4.600 9A8.600 8.600 0 113.400 13M12 7.500V13h4", ""],
  badge: ["M4 6h16v16h-16zM9 6V2h6v4M8 19v-.5a4 3.500 0 018 0v.5", "M9.6 12a2.4 2.4 0 1 0 4.8 0a2.4 2.4 0 1 0 -4.8 0z"],
  upload: ["M12 15V3M7.500 7.500L12 3l4.500 4.500M3 14v7h18v-7", ""],
  drag: ["", "M8 4h3v3h-3zM13 4h3v3h-3zM8 10.5h3v3h-3zM13 10.5h3v3h-3zM8 17h3v3h-3zM13 17h3v3h-3z"],
  spin: ["M12 3a9 9 0 109 9", ""],
  // Added for the phone
  offline: ["M2 9c6-5.5 14-5.5 20 0M5.5 13c4-3.7 9-3.7 13 0M4 21L20 3", "M10.5 16.5h3v3h-3z"],
  sync: ["M4 10a8 8 0 0114-3.500M18 2v5h-5M20 14a8 8 0 01-14 3.500M6 22v-5h5", ""],
  server: ["M3 3h18v7.500h-18zM3 13.500h18v7.500h-18z", "M6 5.7h2.2v2.200h-2.200zM6 16.200h2.200v2.200h-2.200z"],
} as const satisfies Record<string, readonly [string, string]>;

export type WaqtiIcon = keyof typeof ICONS;

/** Icons that point somewhere are mirrored in Arabic. */
export const MIRRORED: ReadonlySet<string> = new Set(["next", "prev", "forward", "in", "out", "undo", "talent", "chat", "publish", "external", "history"]);
