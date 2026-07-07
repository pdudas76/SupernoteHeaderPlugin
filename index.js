/**
 * index.js — plugin entry. Registers two sidebar buttons:
 *   - "New Header Page": loads config, and either shows a confirmation
 *     popup with an Insert button (when config.confirmBeforeInsert is
 *     true — the default, so first-run users see it) or inserts the
 *     header immediately/headlessly.
 *   - "Header Settings": opens the same popup UI in plain settings mode.
 * Header insertion itself: fetch live data → build native page elements
 * → insertElements onto the CURRENTLY VIEWED page.
 *
 * Workflow: create/navigate to a new page yourself in the Supernote UI
 * first, then tap the button — the header gets inserted at the top of
 * whatever page is currently open. (Earlier versions had the plugin create
 * the page itself via insertNotePage; that's been dropped in favor of
 * targeting the current page directly.)
 *
 * NOTE: .js (not .tsx) because PluginConfig.jsMainPath points to "index".
 * TS/JSX modules are transpiled by Metro at build time.
 *
 * NOTE: An earlier version rendered App.tsx's off-screen HeaderCard and
 * screenshotted it with react-native-view-shot. That's gone — RNViewShot's
 * native module isn't registered by the plugin host, and neither is
 * react-native-svg's, so both crashed the bundle. See buildElements.ts for
 * the full explanation and the native-Element-based replacement.
 */
import {AppRegistry, Image} from 'react-native';
import {
  PluginManager,
  PluginFileAPI,
  PluginCommAPI,
  PluginNoteAPI,
} from 'sn-plugin-lib';
import App from './App';
import {fetchLive} from './src/weather';
import {loadConfig} from './src/config';
import {buildHeaderElements} from './src/buildElements';
import {openSettings} from './src/settingsBridge';

// Must match "pluginKey" in android/app/src/main/assets/PluginConfig.json —
// the host launches the RN app via AppRegistry.runApplication(pluginKey),
// not app.json's "name". A mismatch fails silently (JS exception swallowed
// by the host, button tap does nothing).
AppRegistry.registerComponent('SupernoteHeader', () => App);
PluginManager.init();

const BUTTON_ID = 101;
const SETTINGS_BUTTON_ID = 102;

PluginManager.registerButton(1, ['NOTE'], {
  id: BUTTON_ID,
  name: 'New Header Page',
  icon: Image.resolveAssetSource(require('./assets/icon/icon.png')).uri,
  // showType:0 → run headlessly. All work happens in the listener.
  showType: 0,
});

// Second sidebar button, alongside "New Header Page", for reaching settings
// without leaving the note (the config/gear button below only lives in
// Settings → Apps → Plugins, which is a few taps away from the note view).
// Reuses the same icon — there's only one bundled icon asset.
PluginManager.registerButton(1, ['NOTE'], {
  id: SETTINGS_BUTTON_ID,
  name: 'Header Settings',
  icon: Image.resolveAssetSource(require('./assets/icon/icon.png')).uri,
  showType: 0,
});

// Returns a Date whose LOCAL getters (getHours/getDate/getMonth/getDay/...
// — everything buildElements.ts reads) reflect wall-clock time in
// `timeZone`, not the device's own timezone. Formats the current instant
// in the target zone via Intl.DateTimeFormat, then reconstructs a Date
// from those parts — a Date built from plain (year, month, day, hour,
// minute, second) numbers always reads back via LOCAL getters exactly as
// given, regardless of the device's actual timezone, which is the trick.
// Hermes's Intl/ICU timezone support is unverified on this specific
// plugin host (like several other things in this codebase) — falls back
// to the device's own local time if anything throws.
function zonedNow(timeZone) {
  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone,
      year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', second: '2-digit',
      hour12: false,
    }).formatToParts(new Date());
    const get = type => Number(parts.find(p => p.type === type)?.value);
    const hour = get('hour') % 24; // hour12:false can format midnight as "24"
    return new Date(get('year'), get('month') - 1, get('day'), hour, get('minute'), get('second'));
  } catch (e) {
    console.warn('[plugin] zonedNow failed, using device local time', e);
    return new Date();
  }
}

// Builds the header and inserts it onto the currently-viewed page. Shared
// by the immediate (no popup) and confirmInsert (popup's Insert button)
// paths.
// Perf logging: each phase is its own createElement/API round-trip (or,
// for buildHeaderElements, hundreds of them now that the calendar draws
// full-month day icons instead of 7 text digits) — timed independently so
// a slow run's log tells you WHICH phase grew, not just "it's slower".
function markStart() {
  return Date.now();
}
function markEnd(label, t0) {
  console.log(`[plugin][perf] ${label}: ${Date.now() - t0}ms`);
}

// sn-plugin-lib's own verifyParams() (VerifyUtils.js) has an unconditional
// `console.log('verifyParams', schema, params, options)` at the top,
// called recursively for every element/geometry/point being validated —
// for a few hundred elements with several points each, that's thousands
// of synchronous log calls dumping full objects, and is the prime suspect
// for insertElements/createElement's real-world slowness (confirmed via
// device logcat: a single insertElements call produced a 3.6MB log dump
// and twice overflowed adb logcat's own read buffer). We can't patch
// their library, so this silences console.log — ONLY for the duration of
// the wrapped call — to skip that cost. Restored in `finally` so our own
// [plugin] logs immediately before/after are unaffected.
async function silenceSdkLogs(fn) {
  const original = console.log;
  console.log = () => {};
  try {
    return await fn();
  } finally {
    console.log = original;
  }
}

async function insertHeaderNow() {
  console.log('[plugin] insertHeaderNow');
  const tTotal = markStart();
  try {
    // 1. Load saved configuration.
    let t = markStart();
    const config = await loadConfig();
    markEnd('loadConfig', t);
    console.log('[plugin] config loaded', config);

    // 2. Identify the file + current page.
    t = markStart();
    const fpRes = await PluginCommAPI.getCurrentFilePath();
    const cpRes = await PluginCommAPI.getCurrentPageNum();
    markEnd('getCurrentFilePath+getCurrentPageNum', t);
    console.log('[plugin] fpRes', fpRes, 'cpRes', cpRes);
    if (!fpRes.success || !cpRes.success) {
      console.warn('[plugin] could not read current file/page');
      return;
    }
    const notePath = fpRes.result;
    const targetPage = cpRes.result; // insert onto the page currently being viewed

    // 3. Fetch live weather + location data (or the manually-set location,
    //    if configured — see weather.ts).
    t = markStart();
    const live = await fetchLive(config.manualLocation);
    markEnd('fetchLive', t);
    console.log('[plugin] live data', live);

    // 4. Resolve this plugin's on-disk directory — needed to build a real
    //    filesystem path to the bundled SpaceGrotesk font files for
    //    TextBox.fontPath (see buildElements.ts's fontPath comment).
    t = markStart();
    const pluginDirPath = await PluginManager.getPluginDirPath();
    markEnd('getPluginDirPath', t);
    console.log('[plugin] pluginDirPath', pluginDirPath);

    // 5. Build the header as native text/geometry elements and place them
    //    directly on the current page — no screenshot involved. Each
    //    element is its own async createElement() round-trip (see
    //    buildElements.ts header comment), so this can take a moment —
    //    this is the phase most likely to have gotten slower (full-month
    //    calendar icons vs. the old 7-day text strip).
    t = markStart();
    // Only follow the location's timezone when location is actually being
    // shown/used — with the Location toggle off, or when the lookup
    // failed (locationAvailable false, whether that's the automatic IP
    // lookup or a manual entry that didn't resolve), there's no location
    // basis for the time either, so fall back to the device's own clock.
    const now = (config.showLocation && live.locationAvailable) ? zonedNow(live.timezone) : new Date();
    const elements = await silenceSdkLogs(() => buildHeaderElements({
      now,
      weather: {
        city: live.city,
        tempF: live.tempF,
        condition: live.condition,
        sunrise: live.sunrise,
        sunset: live.sunset,
        lat: live.lat,
        lon: live.lon,
        locationAvailable: live.locationAvailable,
      },
      config,
    }, pluginDirPath));
    markEnd(`buildHeaderElements (${elements.length} elements)`, t);
    console.log('[plugin] built', elements.length, 'elements');

    t = markStart();
    const place = await silenceSdkLogs(() => PluginFileAPI.insertElements(notePath, targetPage, elements));
    markEnd('insertElements', t);
    console.log('[plugin] insertElements result', place);
    if (!place.success) {
      console.warn('[plugin] insertElements failed', place.error);
    }

    // 6. insertElements reported success but nothing rendered on-device
    //    without this — confirm the elements actually landed on the page,
    //    then reload + save so the note viewer picks up the change.
    t = markStart();
    const countRes = await PluginFileAPI.getElementCounts(notePath, targetPage);
    markEnd('getElementCounts', t);
    console.log('[plugin] element count on page', countRes);

    t = markStart();
    await PluginCommAPI.reloadFile();
    markEnd('reloadFile', t);

    t = markStart();
    const saveRes = await PluginNoteAPI.saveCurrentNote();
    markEnd('saveCurrentNote', t);
    console.log('[plugin] saveCurrentNote result', saveRes);
  } catch (err) {
    console.error('[plugin] header generation failed', err);
  } finally {
    markEnd('TOTAL insertHeaderNow', tTotal);
  }
}

async function openSettingsScreen(opts) {
  await PluginManager.showPluginView();
  openSettings(opts);
}

// Calling showPluginView() synchronously inside onButtonPress (a regular
// sidebar-button handler) froze the device — likely a bridge deadlock,
// since onButtonPress's promise may be something the native side blocks on
// while showPluginView() itself needs the UI thread free. Deferring to the
// next macrotask lets onButtonPress resolve and return control to native
// code FIRST, before showPluginView() runs. The config button's onClick
// handler doesn't hit this (see below) so it still calls it directly.
function openSettingsScreenDeferred(opts) {
  setTimeout(() => {
    openSettingsScreen(opts).catch(err => console.error('[plugin] deferred showPluginView failed', err));
  }, 0);
}

// Config/gear button (shown in Settings → Apps → Plugins for this plugin) —
// opens App.tsx's SettingsScreen. showPluginView() brings the normally-idle
// RN view to the foreground; App.tsx swaps in the settings UI via the
// settingsBridge pub-sub since this listener lives outside the React tree.
PluginManager.registerConfigButton();
PluginManager.registerConfigButtonListener({
  onClick: async () => {
    console.log('[plugin] config button pressed');
    await openSettingsScreen({mode: 'settings'});
  },
});

// NOTE: registerEventListener(event: string, registerType: number, listener)
// is for generic native events (pen-up, motion) — passing a numeric button
// ID into its `event: string` slot threw a ClassCastException on every tap
// and silently no-opped. Button clicks are delivered via a *global*
// registerButtonListener callback instead; filter on event.id ourselves.
PluginManager.registerButtonListener({
  onButtonPress: async event => {
    if (event?.id === SETTINGS_BUTTON_ID) {
      console.log('[plugin] settings button pressed');
      openSettingsScreenDeferred({mode: 'settings'});
      return;
    }
    if (event?.id !== BUTTON_ID) {
      return;
    }
    console.log('[plugin] New Header Page button pressed');
    const config = await loadConfig();
    if (config.confirmBeforeInsert) {
      openSettingsScreenDeferred({mode: 'confirmInsert', onInsert: insertHeaderNow});
    } else {
      await insertHeaderNow();
    }
  },
});
