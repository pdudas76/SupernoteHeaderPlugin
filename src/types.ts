/**
 * types.ts — shared type definitions for the Supernote Header Plugin.
 */

export type WeatherKind =
  | 'Sunny'
  | 'Partly Cloudy'
  | 'Overcast'
  | 'Foggy'
  | 'Drizzle'
  | 'Rain'
  | 'Showers'
  | 'Snow'
  | 'Stormy';

export type Device = 'Manta' | 'Nomad';
export type ReservedSide = 'Left' | 'Right' | 'Top' | 'Bottom' | 'Float';
export type TimeFormat = '24h' | '12h';

/** Format for the date line shown in the top bar (time is always appended
 * after it — see buildElements.ts). Examples given for Wednesday, July 1,
 * 2026. */
export type DateFormat =
  | 'MonthYear' // JULY 2026
  | 'MonthDayYear' // JULY 1, 2026
  | 'WeekdayMonthDayYearCaps' // WEDNESDAY, JULY 1, 2026
  | 'WeekdayMonthDayYear' // Wednesday, July 1, 2026
  | 'MM-DD-YYYY' // 07-01-2026
  | 'MM-DD-YY' // 07-01-26
  | 'YYYY-MM-DD' // 2026-07-01
  | 'DD/MM/YYYY'; // 01/07/2026

/** One of the (up to 5) note-type chips shown as a vertical checklist in
 * the header's main area. */
export type ChipConfig = {
  label: string;
  show: boolean;
  /** Whether this chip's checkbox renders filled-in (multi-select). */
  checked: boolean;
};

export const CHIP_SLOTS = 5;

export type HeaderConfig = {
  device: Device;
  reservedSide: ReservedSide;
  chips: ChipConfig[];
  showLocation: boolean;
  /** When non-empty, overrides IP-based geolocation entirely — weather.ts
   * geocodes this string instead of looking up the IP's location, so both
   * the displayed city AND the weather data reflect the manual location. */
  manualLocation: string;
  showWeather: boolean;
  showClock: boolean;
  timeFormat: TimeFormat;
  /** Whether the time is appended after the date in the top bar's
   * centered date/time line (independent of dateFormat). */
  showTime: boolean;
  dateFormat: DateFormat;
  /** Font size for the ENTIRE top bar (date+time, weather, location all
   * share this one size/weight now — see buildElements.ts). */
  topBarFontSize: number;
  showCalendar: boolean;
  sunrise: string;
  sunset: string;
  /** Whether tapping "New Header Page" shows the settings popup (with an
   * Insert button) first, vs. inserting immediately/headlessly. Defaults
   * true so first-run users see it; the popup's own "Don't show again"
   * checkbox (or the dedicated settings screen) flips this off/on. */
  confirmBeforeInsert: boolean;
  /** Thicknesses below are in stacked strokes (~px): the native penWidth
   * parameter turned out to have no visible effect on this host, so
   * thickness is drawn by stacking N concentric/parallel strokes 1px
   * apart (see buildElements.ts's thick* helpers). */
  /** Header's outer box + top-bar divider thickness. */
  headerBorderWidth: number;
  /** Analog clock face outline thickness. */
  clockFrameWidth: number;
  /** Minute hand thickness; the hour hand renders one step thicker. */
  clockHandWidth: number;
  /** Height (px) of the top bar — date+time/location/weather row. */
  topBarHeight: number;
  /** Height (px) of the main area below the top bar — chip checklist,
   * calendar, clock. Total header box height = topBarHeight + this. */
  mainAreaHeight: number;
  /** When false, the header box is just the top bar (date/time, weather,
   * location) — no divider line, no chips/calendar/clock, and the box's
   * rounded corners apply to that shorter standalone box. */
  showMainArea: boolean;
};

export type LiveWeather = {
  city: string;
  tempF: number;
  condition: WeatherKind;
  sunrise: string;
  sunset: string;
  lat: number;
  lon: number;
  /** False when the IP geolocation lookup failed and city/lat/lon are the
   * hardcoded Portland,OR fallback — see weather.ts. */
  locationAvailable: boolean;
  /** IANA timezone of the location (e.g. "Asia/Tokyo") — Open-Meteo
   * resolves this for us since the forecast call passes timezone=auto.
   * Used so the header's date/time follows the location, not the
   * device's own clock (see index.js's zonedNow). */
  timezone: string;
};

export type HeaderData = {
  now: Date;
  weather: LiveWeather;
  config: HeaderConfig;
};

/** Device screen dimensions in px */
export const DEVICE_DIMS: Record<Device, {w: number; h: number}> = {
  Manta: {w: 1920, h: 2560},
  Nomad: {w: 1404, h: 1872},
};
