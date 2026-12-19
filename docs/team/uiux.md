# UI/UX memo: Waqti employee app (native)

**Position:** the native app should look like the web app's employee space (Carbon g10, cobalt, IBM Plex), adapted for touch: rounder hit areas, one large clock button, and a bottom tab bar instead of top tabs. The mobile screenshots currently show Carbon's default blue (`#0f62fe`) on primary buttons. The app uses Waqti cobalt `#1747c9` everywhere, which is the value `carbon.scss` intends.

## Tokens (one TS file `theme.ts`, light = Carbon g10, dark = g100 with a re-pointed cobalt)

| Token | Light | Dark | Use |
|---|---|---|---|
| `bg` | `#f4f4f4` | `#161616` | screen background |
| `layer` | `#ffffff` | `#262626` | cards, tab bar |
| `layerAlt` | `#e8e8e8` | `#393939` | rows, input fill |
| `border` | `#c6c6c6` | `#525252` | dividers, input underline |
| `text` | `#161616` | `#f4f4f4` | primary text |
| `textMuted` | `#525252` | `#c6c6c6` | secondary text |
| `primary` | `#1747c9` | `#6f93f0` | buttons, links, focus, clock-in |
| `primaryPressed` | `#0c2a7a` | `#a6c0ff` | pressed state |
| `primarySoft` | `#e4ebfb` | `#16224a` | info banners, chips |
| `success` | `#198038` | `#42be65` | IN state, synced |
| `warning` | `#8e6a00` text / `#fdf1dc` bg | `#f1c21b` / `#33240c` | on break, offline queued |
| `danger` | `#da1e28` | `#ff8389` | clock-out, errors (the flag red, kept rare) |

- **Type:** IBM Plex Sans for Latin text and IBM Plex Sans Arabic for Arabic. Both are bundled in the app, not downloaded at runtime. Weights are 400, 600 and 700. All numbers use tabular figures.
- **Type scale (size/line height, in sp):**
  - label 12/16
  - body-sm 14/20
  - body 16/24 (the default)
  - title 20/28
  - heading 28/36
  - timer 48/56 in bold.
- **Spacing:** the Carbon steps 2, 4, 8, 12, 16, 24, 32, 48. Screen gutter 16, gap between cards 12, card padding 16.
- **Radii:** inputs and chips 4, cards and buttons 8, sheets 16 (top corners only), clock button fully round. The web is square, but on a phone 8 reads as Carbon while still feeling native.
- **Elevation:** flat, like Carbon. Cards are separated by the `bg`/`layer` contrast, not by shadow. The only shadows are on bottom sheets and the tab bar (y=-1, 4% black).
- **Motifs:** the DoorStuds band appears at 6% opacity behind the home greeting and the login screen, and nowhere else.

## Screens

1. **Login:** logo, server URL field (prefilled; a "Mode démo" link sits below it), email and password, a single cobalt button, and the language switch in the top corner.
2. **Home / Pointer (hero):**
   - Greeting ("Aslema, Amira" / "عسلامة أميرة") with the date in both Gregorian and Hijri.
   - Today's shift card: "08:00–17:00 · pause 60 min · Site Sousse".
   - The clock button, centred.
   - Under it, the running worked time in the timer style, and the geofence chip.
   - Today's punches timeline, with a sync chip on each punch.
3. **Planning:** a week strip at the top, with one card per day below it (shift colours as on the web). Open shifts appear as a dashed card with "Prendre". A swap request opens from the shift's sheet.
4. **Mes heures:** a ring showing worked hours against contracted hours, the week's bars, overtime, and lateness. Each day opens its punches and a "Signaler un oubli" (missing punch, a fix request) sheet.
5. **Congés:** balance tiles, the list of my requests with status tags, and a "Demander" floating button (FAB) that opens a 3-step sheet: type → dates → confirm.
6. **Plus:** notifications, documents, profile, language, theme, server/demo info, and logout.

The bottom tab bar has 4 tabs (Pointer, Planning, Heures, Congés), plus a bell with a badge in the header.

## Clock-in interaction

- **The button:** 200 dp circle. Label and icon follow the next action:
  - **OUT:** cobalt, "Pointer l'entrée".
  - **IN:** a split pair, "Pause" as an amber outline and "Sortie" filled in danger red. The worked timer runs above it.
  - **ON BREAK:** amber with "Reprendre", plus the break countdown ("reste 42 min").
- **Confirmation:** one tap starts it. Then a 1.5 s confirm sheet shows the time and site, with an "Annuler" button. There is no long-press: it is hard to discover and hard to use with gloves. Success plays a haptic tick and a check-ring animation.
- **Geofence chip:**
  - "Sur site · Sousse" in green.
  - "Localisation…" with a spinner.
  - "Hors zone (350 m)" in red. The button is disabled and a "Pourquoi ?" link opens help.
  - "Position requise" with a button that opens settings.
- **Offline:**
  - An amber banner says "Hors ligne — vos pointages seront envoyés".
  - The punch is recorded locally with the device time and shows an amber "En attente" chip, which turns into a green "Synchronisé".
  - The button itself never blocks while offline.

## RTL

- Use logical start/end everywhere, and mirror the layout and the arrows.
- Do **not** mirror the clock icon, the timer, or media controls.
- Times, durations and amounts sit in LTR isolates (`08:00–17:00`, `45 h 30`).
- Digits stay Western Arabic (0–9) in both languages, as on the web.
- Arabic gets +2 sp line height. Use Tunisian month names.

## Dark mode

**Yes, following the system setting, in v1.** Night-shift workers clock in in the dark, and the dark tokens above cost little.

## Accessibility

- Touch targets at least 48 dp, and 56 dp for primary buttons.
- Respect system font scaling up to 200%. The timer is capped at 1.3×. Layouts must reflow, never truncate the button label.
- WCAG AA contrast. All tokens above pass on their own surface.
- State is never shown by colour alone: always an icon plus text.
- Screen readers (TalkBack/VoiceOver) announce the clock result.
- Honour the system reduced-motion setting.

## States

- **Loading:** skeleton blocks in `layerAlt`. No full-screen spinners after first launch; show cached data with an "il y a 3 min" stamp.
- **Empty:** a StarTile illustration with one line and one action ("Aucun planning publié — revenez vendredi").
- **Error:** an inline Carbon-style notification with Retry. Server error 422 codes map to human sentences.
- **Demo mode:** a persistent thin cobalt banner, "Mode démo".

## Icon and splash

- **Icon:** the Waqti logo mark (the clock between two figures, with the red dot) in white on cobalt `#1747c9`.
- **Android adaptive icon:**
  - foreground is the mark at 66% safe zone
  - background is solid cobalt
  - the monochrome layer is the mark alone.
- **iOS:** a full-bleed square with the system mask. Drop the SVG's own rounded rect.
- **Splash:** cobalt background with the white mark centred, using the Android 12+ SplashScreen API and the iOS LaunchScreen. No text, so it works in both languages.
