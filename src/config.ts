import type {HeaderConfig} from './types';

// NOTE: react-native-fs, react-native-view-shot, react-native-svg, and
// (confirmed on-device) @react-native-async-storage/async-storage all
// crashed the bundle on load — the Supernote plugin host doesn't register
// their native modules. AsyncStorage was tried because another shipped
// Supernote plugin (taoist22/sn-keyworder) uses it successfully, but it
// broke both buttons on this host/build, so it's reverted. sn-plugin-lib/
// rtn-supernote-plugin-core don't expose a generic read/write or key-value
// storage API of their own either (checked PluginCommAPI, PluginFileAPI,
// PluginNoteAPI, FileUtils, NativeUIUtils). So config is session-only: it
// lives in the module-level variable below, editable via the settings
// screen (App.tsx, opened from the config button — see index.js), and
// resets to DEFAULT_CONFIG whenever the plugin process restarts.

export const DEFAULT_CONFIG: HeaderConfig = {
  device: 'Manta',
  reservedSide: 'Left',
  chips: [
    {label: 'Meeting', show: true, checked: false},
    {label: 'Personal', show: true, checked: false},
    {label: 'Idea', show: true, checked: false},
    {label: 'Chip 4', show: false, checked: false},
    {label: 'Chip 5', show: false, checked: false},
  ],
  showLocation: true,
  manualLocation: '',
  showWeather: true,
  showClock: true,
  timeFormat: '24h',
  showTime: true,
  dateFormat: 'MonthYear',
  topBarFontSize: 26,
  // Off by default and no longer exposed in Settings (removed per
  // request, pending the thickness>1 perf fix — today's badge alone can
  // cost 450 elements at the current thickness=3). The rendering code in
  // buildElements.ts is untouched, so flipping this back on still works.
  showCalendar: false,
  sunrise: '05:50',
  sunset: '20:35',
  confirmBeforeInsert: true,
  // Stacked-stroke thickness (~px), not native penWidth — see types.ts.
  headerBorderWidth: 2,
  clockFrameWidth: 2,
  clockHandWidth: 3,
  topBarHeight: 60,
  mainAreaHeight: 260,
  showMainArea: true,
};

let currentConfig: HeaderConfig = {...DEFAULT_CONFIG};

export async function loadConfig(): Promise<HeaderConfig> {
  return {...currentConfig};
}

export function getConfig(): HeaderConfig {
  return {...currentConfig};
}

export function updateConfig(patch: Partial<HeaderConfig>): HeaderConfig {
  currentConfig = {...currentConfig, ...patch};
  return {...currentConfig};
}
