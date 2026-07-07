# Supernote Header Plugin — wiring guide

This folder contains the **complete source files** for a Supernote header
plugin. It is **not a standalone RN project** — you drop these files into a
fresh plugin scaffold.

## Features (full parity with the DC design)

- **Clock**: Analog (daylight-tinted face) or Flip (daylight-tinted cards)
- **Time format**: 24h or 12h
- **Show/hide toggles**: location, weather, clock, digital time, day name, calendar
- **Custom chips**: Meeting / Personal / Idea with configurable labels, each independently toggleable
- **Device support**: Manta (1920×2560) and Nomad (1404×1872)
- **Toolbar position**: Left / Right / Top / Bottom / Float — with dashed-border reserve indicator
- **Grid styles**: Dots / Lines / Quadrille / Blank
- **Grid darkness**: Faint / Light / Medium / Dark / Black
- **Grid spacing**: Extra Tight / Tight / Normal / Wide / Extra Wide (auto-fits whole cells)
- **Live weather**: IP geolocation → Open-Meteo (temperature, condition, sunrise/sunset)
- **Daylight-aware tinting**: clock face and flip cards shade from white (noon) to black (midnight)

## File structure

```
plugin/
├── README.md          ← this file
├── buildPlugin.sh     ← build script
└── src/
    ├── index.js       ← plugin entry (button registration + event listener)
    ├── App.tsx        ← RN host, mounts off-screen HeaderCard
    ├── HeaderCard.tsx ← full-page renderer (header + grid + toolbar reserve)
    ├── renderHeader.ts← view-shot capture at native page size
    ├── config.ts      ← default config + AsyncStorage persistence
    ├── types.ts       ← shared TypeScript types
    └── weather.ts     ← geo + Open-Meteo weather fetching
```

## 1. Scaffold the project

```bash
npx @react-native-community/cli init header_plugin \
  --template @supernote-plugin/sn-plugin-template \
  --version 0.79.2
```

Then copy these files in:

```
header_plugin/
├── index.js              ← from plugin/src/index.js  (replaces template)
├── App.tsx               ← from plugin/src/App.tsx   (replaces template)
├── src/
│   ├── HeaderCard.tsx
│   ├── renderHeader.ts
│   ├── config.ts
│   ├── types.ts
│   └── weather.ts
└── assets/icon/icon.png  ← keep template default or replace
```

Update import paths in `index.js` / `App.tsx` if you restructure — they
currently import as siblings; either keep them flat or adjust the strings.

## 2. Install deps

```bash
cd header_plugin
npm install react-native-svg react-native-view-shot react-native-fs \
  @react-native-async-storage/async-storage
```

All four are stable RN libs with autolinking. Run `npx pod-install` for iOS
if you ever target it (the Supernote runs Android only).

## 3. Permissions

Edit `android/app/src/main/AndroidManifest.xml` and add inside `<manifest>`:

```xml
<uses-permission android:name="android.permission.INTERNET" />
```

Without this, `fetch()` to the geo + weather APIs will silently fail and the
plugin will fall back to the hard-coded default location.

## 4. Bundle the font

The header uses **Space Grotesk**. Download the family from Google Fonts,
drop the `.ttf` files in:

```
android/app/src/main/assets/fonts/
  SpaceGrotesk-Regular.ttf
  SpaceGrotesk-Medium.ttf
  SpaceGrotesk-SemiBold.ttf
  SpaceGrotesk-Bold.ttf
```

Then either add to `android/app/build.gradle`:

```gradle
apply from: "../../node_modules/react-native/react.gradle"
project.ext.react = [ enableHermes: true ]
project.ext.vectoricons = [
  iconFontNames: [
    'SpaceGrotesk-Regular.ttf',
    'SpaceGrotesk-Medium.ttf',
    'SpaceGrotesk-SemiBold.ttf',
    'SpaceGrotesk-Bold.ttf'
  ]
]
```

…or use `npx react-native-asset` after listing the fonts in `react-native.config.js`:

```js
module.exports = { assets: ['./android/app/src/main/assets/fonts/'] };
```

## 5. Create app.json

The `index.js` imports `{name}` from `app.json`. Make sure you have:

```json
{
  "name": "header_plugin",
  "displayName": "Supernote Header"
}
```

## 6. Build & install

From `header_plugin/`:

```bash
./buildPlugin.sh    # macOS/Linux
```

Copy `build/outputs/plugin.snplg` to the device's `MyStyle` folder, then on
device: Settings → Apps → Plugins → Add Plugin → select the file → Install.

## 7. How it runs

1. User taps **New Header Page** in the NOTE toolbar.
2. `index.js` listener:
   - loads saved config from AsyncStorage (or uses defaults)
   - reads `getCurrentFilePath()` and `getCurrentPageNum()`
   - calls `fetchLive()` (geojs + Open-Meteo)
   - calls `captureHeader(data)` — pushes data into the off-screen
     `<HeaderCard />` mounted in `App.tsx`, waits one frame, then
     `react-native-view-shot` captures at **full page size** (e.g. 1920×2560)
   - calls `PluginFileAPI.insertNotePage({ template: 'style_blank' })`
   - calls `PluginNoteAPI.insertImage(pngPath)` → `saveCurrentNote()`

## 8. Customizing defaults

Edit `config.ts` → `DEFAULT_CONFIG` to change the out-of-box settings.
At runtime, config is persisted via AsyncStorage — any saved preferences
override the defaults on the next generation.

To let users change settings from the device, you would add a second button
with `showType: 1` that opens a settings panel (a future enhancement).

## 9. The page-target gotcha

`insertImage` targets the **current** page, not the page you just inserted.
Two clean flows:

- **A — append after current page, stay put**: keep `insertNotePage` (page+1),
  call `reloadFile()`, then nav the user to the new page from your UX.
- **B — image-only, no new page**: skip `insertNotePage` entirely. Just
  `insertImage` on whatever page the user is currently on.

Flow A is in the code as a starting point.

## 10. Tweaking the visual

`HeaderCard.tsx` is a 1:1 port of `Supernote Header.dc.html`. Key constants:

```ts
TOOLBAR_W = 132      // left/right gutter the device toolbar overlays
TOOLBAR_TOP_H = 116  // top system bar
TOOLBAR_BOT_H = 76   // bottom page-number bar
HEADER_H = 296       // header card height
GRID_GAP = 30        // space between header and grid
```

The full page is captured as a PNG, so the header card, grid, and toolbar
reserve indicator all land in the correct positions on the note page.
