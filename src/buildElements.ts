/**
 * buildElements.ts — builds the header as native note-page Elements
 * (TextBox / Picture / Geometry) instead of rendering a React Native view
 * tree and screenshotting it.
 *
 * WHY: react-native-view-shot's native module (RNViewShot) is not
 * registered by the Supernote plugin host, and neither is react-native-svg
 * (RNSVGCircle etc.) — both are third-party native modules the plugin
 * sandbox doesn't provide. There is no host-native screenshot/capture API
 * either. The only supported way to put rich content on a note page is
 * PluginFileAPI.insertElements(notePath, page, elements). An earlier
 * version rendered a React Native view tree off-screen and screenshotted
 * it with view-shot (HeaderCard.tsx/renderHeader.ts, since deleted) —
 * removed once this native-Element approach replaced it.
 *
 * insertElements does NOT accept arbitrary freshly-invented objects: the
 * host looks up each element by `uuid` in an internal native-side cache
 * (`pluginApp.getTrail(uuid)`), and any element whose uuid isn't a real
 * registered Trail is silently dropped (if ALL are dropped, the whole call
 * fails with a generic "Invalid API parameters" error and no indication
 * which element was the problem). So every element must first be minted
 * via PluginCommAPI.createElement(type), which performs that native-side
 * registration and returns the real uuid to use.
 *
 * createElement is a per-element async round-trip with no batch variant,
 * so element count directly drives how long a button tap takes. The
 * notebook grid pattern (dots/lines/quadrille) was dropped for this reason
 * — at typical spacing it needs 300-1600+ elements, which was untested and
 * assumed too slow (and the config options for it were removed from
 * HeaderConfig accordingly). Only the header itself is built
 * (text/clock/weather/chips/calendar).
 *
 * COORDINATE SYSTEMS (unverified beyond Manta — flag if visuals are off):
 * - TextBox.textRect and Geometry.points/ellipse* appear to use plain page
 *   PIXEL coordinates (0..dims.w, 0..dims.h), matching generateNotePng /
 *   getPageSize's pixel-based page size.
 * - Picture elements (type 200) were tried for the weather icon and a
 *   "today" calendar badge, positioned via Picture.rect in EMR coordinates
 *   (a Manta page pixel→EMR scale of 8.45x was confirmed from a device log:
 *   "emr_max_x:16224 emr_max_y:21632" = 16224/1920, 21632/2560). Neither
 *   ever rendered anything visible despite createElement succeeding and the
 *   element landing in the page's element list — Picture support appears
 *   non-functional on this plugin host, so no Picture elements are used
 *   anywhere in this file anymore.
 */
import {PluginCommAPI} from 'sn-plugin-lib';
import type {HeaderData, ReservedSide, DateFormat, WeatherKind} from './types';
import {DEVICE_DIMS} from './types';
import {ICONS, type IconDef} from './icons';

const TOOLBAR_W = 132;
const TOOLBAR_TOP_H = 116;
const TOOLBAR_BOT_H = 76;
// HEADER_H and TOP_BAR_H used to be fixed constants (320/60) — now derived
// from c.topBarHeight/c.mainAreaHeight (configurable in settings) inside
// buildHeaderElements below. 320 = 60 + 260 were the original defaults.

// Geometry/Stroke pen color palette — the native API only supports these
// four discrete tones, not arbitrary RGB (see Stroke.penColor comment).
const PEN_BLACK = 0x00;

type Padding = {top: number; right: number; bottom: number; left: number};

function getPadding(side: ReservedSide): Padding {
  switch (side) {
    case 'Left':   return {top: 2, right: 2, bottom: 2, left: TOOLBAR_W};
    case 'Right':  return {top: 2, right: TOOLBAR_W, bottom: 2, left: 2};
    case 'Top':    return {top: TOOLBAR_TOP_H, right: 2, bottom: 2, left: 2};
    case 'Bottom': return {top: 2, right: 2, bottom: TOOLBAR_BOT_H, left: 2};
    case 'Float':  return {top: 2, right: 2, bottom: 2, left: 2};
  }
}

function formatDate(fmt: DateFormat, dayName: string, monthName: string, day: number, month0: number, year: number): string {
  const dd = String(day).padStart(2, '0');
  const mm = String(month0 + 1).padStart(2, '0');
  const yyyy = String(year);
  const yy = yyyy.slice(-2);
  switch (fmt) {
    case 'MonthYear': return `${monthName.toUpperCase()} ${year}`;
    case 'MonthDayYear': return `${monthName.toUpperCase()} ${day}, ${year}`;
    case 'WeekdayMonthDayYearCaps': return `${dayName.toUpperCase()}, ${monthName.toUpperCase()} ${day}, ${year}`;
    case 'WeekdayMonthDayYear': return `${dayName}, ${monthName} ${day}, ${year}`;
    case 'MM-DD-YYYY': return `${mm}-${dd}-${yyyy}`;
    case 'MM-DD-YY': return `${mm}-${dd}-${yy}`;
    case 'YYYY-MM-DD': return `${yyyy}-${mm}-${dd}`;
    case 'DD/MM/YYYY': return `${dd}/${mm}/${yyyy}`;
  }
}

// TYPE_GEO=700, TYPE_TEXT=500, TYPE_PICTURE=200 (see Element.ts).
async function makeElement(type: number, payload: Object): Promise<Object> {
  const trailRes: any = await PluginCommAPI.createElement(type);
  if (!trailRes?.success) {
    throw new Error(`createElement(${type}) failed: ${JSON.stringify(trailRes?.error)}`);
  }
  return {...trailRes.result, ...payload};
}

// Set once at the top of buildHeaderElements. textEl is a plain top-level
// function (not nested in buildHeaderElements) so it can't receive
// pluginDirPath as a normal argument without threading it through every
// call site — module state is fine here since the plugin only ever runs
// one buildHeaderElements() at a time (single button press at a time).
let pluginDirPath = '';

// Raw android/app/src/main/assets/fonts/*.ttf files — same raw-asset
// pattern as the (now-removed) weather icons, landing at
// `${pluginDirPath}/assets/fonts/*.ttf` on disk. TextBox.fontPath is
// unverified territory (like Picture.rect was, which turned out to not
// render at all) — flag if custom fonts don't show up on-device.
type FontWeight = 'regular' | 'medium' | 'semibold' | 'bold';
const FONT_FILES: Record<FontWeight, string> = {
  regular: 'SpaceGrotesk-Regular.ttf',
  medium: 'SpaceGrotesk-Medium.ttf',
  semibold: 'SpaceGrotesk-SemiBold.ttf',
  bold: 'SpaceGrotesk-Bold.ttf',
};

function textEl(text: string, rect: {left: number; top: number; right: number; bottom: number}, opts: {
  fontSize: number; bold?: boolean; weight?: FontWeight; align?: 0 | 1 | 2;
}): Promise<Object> {
  // weight picks the font file explicitly; otherwise bold maps to the
  // Bold file. textBold (the renderer's own faux-bold flag) is only set
  // when bold is requested WITHOUT an explicit weight, so intermediate
  // weights aren't faux-bolded on top of an already-heavier font file.
  const weight: FontWeight = opts.weight ?? (opts.bold ? 'bold' : 'regular');
  return makeElement(500, {
    textBox: {
      fontSize: opts.fontSize,
      fontPath: `${pluginDirPath}/assets/fonts/${FONT_FILES[weight]}`,
      textContentFull: text,
      textRect: {
        left: Math.round(rect.left), top: Math.round(rect.top),
        right: Math.round(rect.right), bottom: Math.round(rect.bottom),
      },
      textAlign: opts.align ?? 0,
      textBold: !opts.weight && opts.bold ? 1 : 0,
    },
  });
}

function lineEl(x1: number, y1: number, x2: number, y2: number, penColor: number, penWidth = 100): Promise<Object> {
  return makeElement(700, {
    geometry: {
      penColor, penType: 10, penWidth, type: 'straightLine',
      points: [{x: Math.round(x1), y: Math.round(y1)}, {x: Math.round(x2), y: Math.round(y2)}],
    },
  });
}

// Like lineEl but with an arbitrary point count — one 'straightLine'
// element drawing a whole open polyline (connected segments, NOT
// auto-closed back to the start) instead of one element per segment.
// Unverified whether the host's 'straightLine' renderer actually supports
// >2 points (every other use in this file only ever passed exactly 2) —
// flag if icon strokes render wrong/incomplete on-device.
function polylineEl(points: {x: number; y: number}[], penColor: number, penWidth = 100): Promise<Object> {
  return makeElement(700, {
    geometry: {
      penColor, penType: 10, penWidth, type: 'straightLine',
      points: points.map(p => ({x: Math.round(p.x), y: Math.round(p.y)})),
    },
  });
}

function polygonEl(points: {x: number; y: number}[], penColor: number, penWidth = 100): Promise<Object> {
  return makeElement(700, {
    geometry: {
      penColor, penType: 10, penWidth, type: 'GEO_polygon',
      points: points.map(p => ({x: Math.round(p.x), y: Math.round(p.y)})),
    },
  });
}

// Closed point list tracing a rounded-rect outline (corners flattened into
// SEGS_PER_CORNER-point arcs) — same "similar to x-square" rounding used
// for the chip boxes and the header border. radius is clamped so it can
// never exceed half the box's shorter side (a too-large radius on a thin
// stacked-stroke inset would otherwise invert the arcs).
const SEGS_PER_CORNER = 4;
function roundedRectPoints(left: number, top: number, right: number, bottom: number, radius: number): {x: number; y: number}[] {
  const r = Math.max(0, Math.min(radius, (right - left) / 2, (bottom - top) / 2));
  if (r === 0) {
    return [{x: left, y: top}, {x: right, y: top}, {x: right, y: bottom}, {x: left, y: bottom}, {x: left, y: top}];
  }
  const corners: [number, number, number, number][] = [
    [right - r, top + r, -90, 0],     // top-right
    [right - r, bottom - r, 0, 90],   // bottom-right
    [left + r, bottom - r, 90, 180],  // bottom-left
    [left + r, top + r, 180, 270],    // top-left
  ];
  const pts: {x: number; y: number}[] = [];
  for (const [cx, cy, startDeg, endDeg] of corners) {
    for (let i = 0; i <= SEGS_PER_CORNER; i++) {
      const deg = startDeg + ((endDeg - startDeg) * i) / SEGS_PER_CORNER;
      const rad = (deg * Math.PI) / 180;
      pts.push({x: cx + r * Math.cos(rad), y: cy + r * Math.sin(rad)});
    }
  }
  pts.push(pts[0]);
  return pts;
}

function circleEl(cx: number, cy: number, r: number, penColor: number, penWidth = 100): Promise<Object> {
  return makeElement(700, {
    geometry: {
      penColor, penType: 10, penWidth, type: 'GEO_circle',
      ellipseCenterPoint: {x: Math.round(cx), y: Math.round(cy)},
      ellipseMajorAxisRadius: Math.round(r),
      ellipseMinorAxisRadius: Math.round(r),
      ellipseAngle: 0,
    },
  });
}

// ── Stacked-stroke thickness helpers ──
// The geometry penWidth parameter has no visible effect on this host (80
// vs 200 rendered identically), so thickness is simulated by stacking N
// concentric/parallel strokes 1px apart. N is small (≤ ~12) so the extra
// per-element createElement round-trips are negligible.

async function thickRoundedRectEls(left: number, top: number, right: number, bottom: number, radius: number, thickness: number): Promise<Object[]> {
  const arr: Object[] = [];
  for (let i = 0; i < Math.max(1, Math.round(thickness)); i++) {
    const pts = roundedRectPoints(left + i, top + i, right - i, bottom - i, radius - i);
    arr.push(await polygonEl(pts, PEN_BLACK));
  }
  return arr;
}

async function thickLineEls(x1: number, y1: number, x2: number, y2: number, thickness: number): Promise<Object[]> {
  const n = Math.max(1, Math.round(thickness));
  const len = Math.hypot(x2 - x1, y2 - y1) || 1;
  // Unit perpendicular; offsets centered around the true line position.
  const px = -(y2 - y1) / len;
  const py = (x2 - x1) / len;
  const arr: Object[] = [];
  for (let i = 0; i < n; i++) {
    const o = i - (n - 1) / 2;
    arr.push(await lineEl(x1 + px * o, y1 + py * o, x2 + px * o, y2 + py * o, PEN_BLACK));
  }
  return arr;
}

async function thickCircleEls(cx: number, cy: number, r: number, thickness: number): Promise<Object[]> {
  const arr: Object[] = [];
  for (let i = 0; i < Math.max(1, Math.round(thickness)); i++) {
    arr.push(await circleEl(cx, cy, r - i, PEN_BLACK));
  }
  return arr;
}

// Tabler-icons-derived line art (src/icons.ts, generated by
// tools/svgToIcons.js) drawn with the same stacked-stroke primitives as
// everything else. icon.viewBox is the source SVG's native box (e.g. 24
// for a 24x24 Tabler icon); the icon is scaled to `size` px and centered
// on (cx, cy). Dots are Tabler's zero-length-round-linecap-line trick
// (e.g. cloud-snow's raindrops) — drawn as small filled dots since there's
// no native line-cap control here. No direct "drizzle" icon in Tabler, so
// it reuses cloud-rain (same as Showers).
const WEATHER_ICONS: Partial<Record<WeatherKind, IconDef>> = {
  Sunny: ICONS.sun,
  'Partly Cloudy': ICONS.cloud,
  Overcast: ICONS.cloud,
  Foggy: ICONS.cloudFog,
  Drizzle: ICONS.cloudRain,
  Rain: ICONS.cloudRain,
  Showers: ICONS.cloudRain,
  Snow: ICONS.cloudSnow,
  Stormy: ICONS.cloudStorm,
};

// Offsets every point of a polyline perpendicular to its LOCAL tangent
// (estimated from each point's neighbors — the same central-difference
// trick used for smoothing/normal estimation on sampled curves), instead
// of one fixed perpendicular for the whole shape. For a single 2-point
// line this reduces to exactly the true perpendicular (matches
// thickLineEls); for a multi-point curve it's an approximation, but a
// good enough one for a stacked-stroke "thicker line" effect.
function offsetPolyline(points: {x: number; y: number}[], offset: number): {x: number; y: number}[] {
  const n = points.length;
  return points.map((p, i) => {
    const prev = points[Math.max(0, i - 1)];
    const next = points[Math.min(n - 1, i + 1)];
    const tx = next.x - prev.x;
    const ty = next.y - prev.y;
    const len = Math.hypot(tx, ty) || 1;
    return {x: p.x + (-ty / len) * offset, y: p.y + (tx / len) * offset};
  });
}

// Draws one open stroke (2+ points) as exactly `thickness` polylineEl
// calls — ALWAYS, regardless of point count — by offsetting every point
// (see offsetPolyline) instead of stacking a separate element per tiny
// sampled segment. The per-segment approach used to multiply cost by
// (points-1)*thickness: a single two-digit calendar-day glyph at
// thickness=3 could hit 450 elements on its own, and a thickness=2
// weather/location icon alone cost ~100-160 elements — each createElement
// call is its own async round-trip (see the file header comment), so
// that's what made a "just the top bar" header take ~21s. This makes
// every icon cost `thickness` elements per stroke, full stop.
async function strokeEls(points: {x: number; y: number}[], thickness: number): Promise<Object[]> {
  const n = Math.max(1, Math.round(thickness));
  const arr: Object[] = [];
  for (let i = 0; i < n; i++) {
    const o = i - (n - 1) / 2;
    arr.push(await polylineEl(o === 0 ? points : offsetPolyline(points, o), PEN_BLACK));
  }
  return arr;
}

async function iconEls(icon: IconDef, cx: number, cy: number, size: number, thickness: number): Promise<Object[]> {
  const scale = size / icon.viewBox;
  const left = cx - size / 2;
  const top = cy - size / 2;
  const tx = (x: number) => left + x * scale;
  const ty = (y: number) => top + y * scale;
  const dotR = Math.max(2, thickness);

  const arr: Object[] = [];
  for (const c of icon.circles) {
    arr.push(...await thickCircleEls(tx(c.cx), ty(c.cy), c.r * scale, thickness));
  }
  for (const d of icon.dots) {
    arr.push(...await thickCircleEls(tx(d.cx), ty(d.cy), dotR, thickness));
  }
  for (const line of icon.lines) {
    arr.push(...await strokeEls([{x: tx(line[0].x), y: ty(line[0].y)}, {x: tx(line[1].x), y: ty(line[1].y)}], thickness));
  }
  for (const poly of icon.polylines) {
    arr.push(...await strokeEls(poly.map(p => ({x: tx(p.x), y: ty(p.y)})), thickness));
  }
  return arr;
}

export async function buildHeaderElements(data: HeaderData, pluginDirPathArg: string): Promise<Object[]> {
  pluginDirPath = pluginDirPathArg;
  const {now, weather, config: c} = data;
  const dims = DEVICE_DIMS[c.device];
  const pad = getPadding(c.reservedSide);
  const els: Object[] = [];
  const TOP_BAR_H = c.topBarHeight;
  const HEADER_H = c.showMainArea ? c.topBarHeight + c.mainAreaHeight : c.topBarHeight;

  // ── Time ──
  const hh = now.getHours();
  const mm = now.getMinutes();
  const displayH = c.timeFormat === '12h' ? (hh % 12 || 12) : hh;
  const H = String(displayH).padStart(2, '0');
  const M = String(mm).padStart(2, '0');
  const ampm = hh >= 12 ? 'PM' : 'AM';
  const timeFull = c.timeFormat === '12h' ? `${H}:${M} ${ampm}` : `${H}:${M}`;

  // ── Date ──
  const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June',
                  'July', 'August', 'September', 'October', 'November', 'December'];
  const dayName = DAYS[now.getDay()];
  const todayD = now.getDate();
  const year = now.getFullYear();
  const dateLabel = formatDate(c.dateFormat, dayName, MONTHS[now.getMonth()], todayD, now.getMonth(), year);

  // ── Clock angles ──
  const hourAng = (hh % 12) * 30 + mm * 0.5;
  const minAng = mm * 6;

  // ── Header box border ──
  // Spans the page width MINUS the toolbar-reserved area — not edge to
  // edge (an earlier version wrongly went full width, drawing under where
  // the on-screen toolbar sits). Height/HEADER_H is unchanged either way.
  // A few px of breathing room added on the top and right edges per
  // request — hbTop/hbBottom both shift down together so HEADER_H (and
  // everything measured relative to hbTop below) is unaffected.
  const HEADER_TOP_INSET = 12;
  const HEADER_RIGHT_INSET = 20;
  const hbLeft = pad.left, hbTop = pad.top + HEADER_TOP_INSET,
    hbRight = dims.w - pad.right - HEADER_RIGHT_INSET, hbBottom = hbTop + HEADER_H;

  // NOTE: tried a solid-white Picture here (stretched over the header rect)
  // to make it opaque instead of a translucent outline — it crashed the
  // Note app process outright: SIGABRT, OpenCV assertion
  // "roi.x + roi.width <= m.cols" in matrix.cpp. The 100x100 source PNG
  // stretched into a ~150x-larger EMR rect apparently gets treated as a
  // crop region against the source bitmap's own (much smaller) bounds, not
  // a destination to stretch into. Reverted for stability — the real
  // size relationship Picture.rect expects vs. the source image's native
  // pixel size isn't documented, and guessing again risks repeating this.
  // Rounded corners (similar proportion to Feather's x-square glyph, scaled
  // up to the header's much larger box) instead of the old sharp-cornered
  // thickRectEls.
  const HEADER_RADIUS = 24;
  els.push(...await thickRoundedRectEls(hbLeft, hbTop, hbRight, hbBottom, HEADER_RADIUS, c.headerBorderWidth));
  // No divider (or anything below it) when the main area is turned off —
  // hbBottom above already shrank to just the top bar via HEADER_H, so
  // the rounded corners apply to that shorter standalone box.
  if (c.showMainArea) {
    els.push(...await thickLineEls(hbLeft, hbTop + TOP_BAR_H, hbRight, hbTop + TOP_BAR_H, c.headerBorderWidth));
  }

  // The whole top bar (date+time, weather, location) shares one font
  // size/weight now via c.topBarFontSize, instead of the date line having
  // its own size and weather/location being stuck at a fixed 26/regular.
  const topBarCy = hbTop + TOP_BAR_H / 2;
  const topBarBoxH = Math.ceil(c.topBarFontSize * 1.3);
  // Text renders slightly LOW within a symmetric top/bottom box on this
  // host (same asymmetric-baseline behavior seen elsewhere in this file —
  // e.g. the day name/calendar digit fixes) — nudging the whole box up a
  // bit compensates. Proportional to font size like those other fixes;
  // may need a small further nudge either direction once seen on-device.
  const topBarVOffset = Math.round(c.topBarFontSize * 0.22);
  const topBarTop = topBarCy - topBarBoxH / 2 - topBarVOffset;
  const topBarBottom = topBarCy + topBarBoxH / 2 - topBarVOffset;
  const topBarTextOpts = {fontSize: c.topBarFontSize, weight: 'semibold' as const};
  // Text boxes below were sized (330/300/etc.) for the ~26pt default —
  // fixed pixel widths don't scale with a bigger topBarFontSize, so a
  // wider font silently clips (doesn't wrap) inside the same box. Scale
  // every box width by how much bigger/smaller the current size is.
  const topBarScale = c.topBarFontSize / 26;

  // ── Top bar: location / weather (left-aligned) ──
  // Was date+time on the left, weather/location on the right — swapped
  // per request. Location leads (leftmost/outermost), then the weather
  // icon, then the weather text (icon back to leading the text — briefly
  // moved to trail it, reverted per request).
  // Text that doesn't fit its textRect gets silently clipped (not wrapped),
  // which is why "PORTLAND, OREGON" was showing as "PORTLAND," and "54°F
  // PARTLY CLOUDY" was trailing off — both boxes needed to be wider.
  let metaX = hbLeft + 28;
  if (c.showLocation) {
    const iconSize = Math.min(TOP_BAR_H - 8, 44);
    const iconCx = metaX + iconSize / 2;
    els.push(...await iconEls(ICONS.signRight, iconCx, topBarCy, iconSize, 2));
    if (weather.locationAvailable) {
      metaX += iconSize + 8;
      const cityW = 330 * topBarScale;
      els.push(await textEl(weather.city.toUpperCase(), {
        left: metaX, top: topBarTop, right: metaX + cityW, bottom: topBarBottom,
      }, topBarTextOpts));
      metaX += cityW + 10;
    } else {
      // Location unavailable (lookup failed, or manual entry didn't
      // resolve) — no dedicated "sign-right-off" glyph exists in Tabler,
      // so a strike is drawn across the icon by hand (same corner-to-
      // corner convention Tabler's own *-off icons use, e.g.
      // location-off.svg's "M3 3l18 18") instead of switching to an
      // entirely different icon. No city text — there's nothing real to
      // show.
      els.push(...await thickLineEls(
        iconCx - iconSize / 2, topBarCy - iconSize / 2,
        iconCx + iconSize / 2, topBarCy + iconSize / 2,
        2,
      ));
      metaX += iconSize + 8;
    }
  }
  // ── Top bar: weather (right-aligned) ──
  // Moved here from where date/time used to be — date/time now centers
  // in the bar instead (below). Location (above) is unmoved.
  if (c.showWeather) {
    let weatherX = hbRight - 28;
    // Tabler-icons-derived line art (see WEATHER_ICONS/iconEls above) —
    // the old Picture-element attempt never rendered anything on this host
    // (Picture is unsupported), so this replaces it with real vector
    // Geometry/Stroke-equivalent primitives, which do render.
    // Icon now trails the text (to its right) — was leading it.
    const icon = WEATHER_ICONS[weather.condition];
    if (icon) {
      const iconSize = Math.min(TOP_BAR_H - 8, 44);
      weatherX -= iconSize;
      els.push(...await iconEls(icon, weatherX + iconSize / 2, topBarCy, iconSize, 2));
      weatherX -= 8;
    }
    const weatherW = 300 * topBarScale;
    weatherX -= weatherW; // reserve space for temp+condition text
    els.push(await textEl(`${Math.round(weather.tempF)}°F ${weather.condition.toUpperCase()}`, {
      left: weatherX, top: topBarTop, right: weatherX + weatherW, bottom: topBarBottom,
    }, {...topBarTextOpts, align: 2}));
  }

  // ── Top bar: date + time (centered) ──
  // Digital time is folded directly into this same line (the old separate
  // digital-time text next to the analog clock, and its showTime/
  // timePosition settings, are gone — one clock, one place the time is
  // shown) — c.showTime just controls whether it's appended here, not a
  // separate display.
  const barMidX = (hbLeft + hbRight) / 2;
  const dateTimeHalfW = 300 * topBarScale;
  els.push(await textEl(c.showTime ? `${dateLabel}   ${timeFull}` : dateLabel, {
    left: barMidX - dateTimeHalfW, top: topBarTop, right: barMidX + dateTimeHalfW, bottom: topBarBottom,
  }, {...topBarTextOpts, align: 1}));

  // Nothing below here runs with the main area turned off — the header
  // box already shrank to just the top bar (see HEADER_H above), and
  // there's no divider drawn to put anything below anyway.
  if (!c.showMainArea) {
    return els;
  }

  // ── Main area: single left column — chip checklist, then the 7-day
  //    calendar strip stacked underneath (clock stays independently
  //    anchored to the right via mainCy below). Day name/date used to live
  //    here (big bold word + small date line); both are gone now that the
  //    date is shown compactly in the top bar instead — chips took over
  //    the vertical space the day name used to occupy. ──
  const mainTop = hbTop + TOP_BAR_H;
  const mainH = HEADER_H - TOP_BAR_H;
  const mainCy = mainTop + mainH / 2;
  const mainLeft = hbLeft + 12;
  // Hoisted so the calendar section (below) can reserve exactly the width
  // the clock section (further below) actually uses, regardless of draw
  // order — used to be a local `size` const inside the clock block only.
  const CLOCK_SIZE = 160;

  // ── Main area: chip checklist — vertical list, left-aligned, and
  // vertically centered as a block within the FULL main area height (now
  // that the calendar moved beside the chips instead of below them, the
  // whole main area is available, not just a fixed allotment above the
  // calendar) regardless of how many chips are shown, per request
  // ("always align the boxes and keep centered vertically in the
  // section"). Label case is preserved exactly as typed in Settings —
  // was force-uppercased, which fought whatever case the user chose.
  const chips = c.chips
    .map(ch => ({label: ch.label, on: ch.checked, show: ch.show}))
    .filter(ch => ch.show);
  const chipBoxSize = 36;
  const chipRowH = 52;
  const chipBlockTop = mainTop + (mainH - chips.length * chipRowH) / 2;
  for (let i = 0; i < chips.length; i++) {
    const ch = chips[i];
    const rowCy = chipBlockTop + i * chipRowH + chipRowH / 2;
    const boxLeft = mainLeft, boxTop = rowCy - chipBoxSize / 2;
    const boxRight = mainLeft + chipBoxSize, boxBottom = rowCy + chipBoxSize / 2;
    // Feather's square/x-square glyphs: a rounded-corner box outline,
    // unchecked = just the box, checked = box + an X inset to the middle
    // third (matches x-square's own line-to-rect proportions: lines span
    // 9..15 within a 3..21 rect, i.e. the middle 1/3).
    const CHIP_RADIUS = 5;
    els.push(...await thickRoundedRectEls(boxLeft, boxTop, boxRight, boxBottom, CHIP_RADIUS, c.headerBorderWidth));
    if (ch.on) {
      const xLeft = boxLeft + chipBoxSize / 3, xRight = boxLeft + (chipBoxSize * 2) / 3;
      const xTop = boxTop + chipBoxSize / 3, xBottom = boxTop + (chipBoxSize * 2) / 3;
      els.push(...await thickLineEls(xLeft, xTop, xRight, xBottom, c.headerBorderWidth));
      els.push(...await thickLineEls(xRight, xTop, xLeft, xBottom, c.headerBorderWidth));
    }
    // SemiBold (was Bold) — full bold read a touch too heavy at this size.
    els.push(await textEl(ch.label, {
      left: boxRight + 12, top: rowCy - 22, right: boxRight + 320, bottom: rowCy + 22,
    }, {fontSize: 30, weight: 'semibold'}));
  }
  // ── Main area: full-month calendar — moved to the right of the chip
  //    list (same row/vertical band, not stacked below it anymore).
  //    Each day is a Tabler "number-N-small" icon (both digits of a
  //    two-digit day combined into one compact glyph — see src/icons.ts)
  //    drawn at a FIXED grid-cell center; today's icon is simply bigger +
  //    thicker at that same center, so making it larger never shifts any
  //    other day's position (per request — the earlier 7-day strip needed
  //    a hand-tuned baseline-offset hack for this with text elements;
  //    icons drawn via iconEls center exactly by construction, no hack
  //    needed). No weekday-abbreviation row (removed per earlier request —
  //    the top bar's date line already conveys today's weekday). ──
  if (c.showCalendar) {
    const CHIP_COLUMN_W = 260; // wider now that chips render larger (see above)
    const CAL_GAP = 24;
    const calLeft = mainLeft + CHIP_COLUMN_W + CAL_GAP;
    // Right bound stops before the clock (CLOCK_SIZE/its gap match the
    // clock section below — hoisted so both agree on the reserved width).
    const calRight = hbRight - 28 - CLOCK_SIZE - 24;
    const daysInMonth = new Date(year, now.getMonth() + 1, 0).getDate();
    const firstWeekday = new Date(year, now.getMonth(), 1).getDay(); // 0=Sun
    const cols = 7;
    const rows = Math.ceil((daysInMonth + firstWeekday) / cols);
    // Fill the available box (between the chip column and the clock,
    // and the full main-area height) as much as possible: pitch is
    // whichever of width/height is more constraining, so cells stay
    // square. Re-deriving this from mainH on every build is also what
    // keeps the grid vertically centered when mainAreaHeight changes —
    // gridTop below is a function of mainH, not a fixed offset.
    const pitch = Math.min((calRight - calLeft) / cols, mainH / rows);
    const cellGap = Math.max(2, Math.round(pitch * 0.12));
    const cellSize = pitch - cellGap;
    const todaySize = Math.round(cellSize * (48 / 28));
    const gridH = rows * pitch;
    const gridTop = mainTop + (mainH - gridH) / 2;
    for (let d = 1; d <= daysInMonth; d++) {
      const idx = firstWeekday + d - 1;
      const row = Math.floor(idx / cols);
      const col = idx % cols;
      const cx = calLeft + col * pitch + cellSize / 2;
      const cy = gridTop + row * pitch + cellSize / 2;
      const isToday = d === todayD;
      const icon = ICONS[`number${d}Small`];
      if (!icon) continue;
      els.push(...await iconEls(icon, cx, cy, isToday ? todaySize : cellSize, isToday ? 3 : 1));
    }
  }

  // ── Main area: analog clock (right) ──
  // Digital time now lives in the top bar, folded into the date line
  // (see above) instead of drawn separately here — one clock, one place
  // the time is shown, so this is just the analog face + hands.
  if (c.showClock) {
    // Used to grow when showDayName/showCalendar were off (more "room" to
    // fill) — per request the clock now always stays one fixed size
    // regardless of what else is shown.
    const size = CLOCK_SIZE;
    const ccx = hbRight - 28 - size / 2;
    const ccy = mainCy;
    const r = size / 2;
    els.push(...await thickCircleEls(ccx, ccy, r, c.clockFrameWidth));
    const hourLen = r * (21 / 47);
    const minLen = r * (33 / 47);
    const hourRad = (hourAng * Math.PI) / 180;
    const minRad = (minAng * Math.PI) / 180;
    // Hour hand renders one stroke thicker than the minute hand.
    els.push(...await thickLineEls(ccx, ccy, ccx + hourLen * Math.sin(hourRad), ccy - hourLen * Math.cos(hourRad), c.clockHandWidth + 1));
    els.push(...await thickLineEls(ccx, ccy, ccx + minLen * Math.sin(minRad), ccy - minLen * Math.cos(minRad), c.clockHandWidth));
    // Solid center dot (nested circles — same fill trick as the chips).
    els.push(...await thickCircleEls(ccx, ccy, 4, 4));
  }

  // Notebook grid (dots/lines/quadrille) intentionally omitted — see file
  // header comment.

  return els;
}
