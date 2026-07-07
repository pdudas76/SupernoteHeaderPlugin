#!/usr/bin/env node
/**
 * svgToIcons.js — dev-time only. Converts a folder of simple stroke-based
 * SVG icons (Tabler Icons: <path>-only, no fills/groups/transforms — see
 * tools/icon-svgs/) into src/icons.ts: plain data (circles, dots, lines,
 * polylines) in the icon's native viewBox coordinate space.
 *
 * This never runs inside the plugin/RN bundle — it's a one-off build tool
 * you re-run by hand (`node tools/svgToIcons.js`) whenever icons change.
 * buildElements.ts only ever imports the generated src/icons.ts, which has
 * zero dependencies, so nothing here touches the Metro bundle.
 *
 * Curves (<path> arcs/beziers) have no native equivalent on the Supernote
 * plugin host (only straight lines + circles/ellipses render), so path data
 * is flattened into polylines — see parsePaths() below for the subpath
 * handling this requires for Tabler specifically.
 */
const fs = require('fs');
const path = require('path');
const {svgPathProperties} = require('svg-path-properties');

const SRC_DIR = path.join(__dirname, 'icon-svgs');
const OUT_FILE = path.join(__dirname, '..', 'src', 'icons.ts');
// SVG's round-linecap zero-length-line dot trick (e.g. cloud-snow.svg's
// "8 16" -> "8.01 16", or Tabler's "m0 3v.01") — treat anything shorter
// than this as a dot.
const DOT_LENGTH_EPS = 0.05;

function attr(tagSrc, name) {
  const m = tagSrc.match(new RegExp(`${name}="([^"]+)"`));
  return m ? m[1] : null;
}

function parseCircles(svg) {
  const out = [];
  for (const m of svg.matchAll(/<circle([^>]*)\/>/g)) {
    out.push({
      cx: parseFloat(attr(m[1], 'cx')),
      cy: parseFloat(attr(m[1], 'cy')),
      r: parseFloat(attr(m[1], 'r')),
    });
  }
  return out;
}

function parseLines(svg) {
  const lines = [];
  const dots = [];
  for (const m of svg.matchAll(/<line([^>]*)\/>/g)) {
    const x1 = parseFloat(attr(m[1], 'x1'));
    const y1 = parseFloat(attr(m[1], 'y1'));
    const x2 = parseFloat(attr(m[1], 'x2'));
    const y2 = parseFloat(attr(m[1], 'y2'));
    const len = Math.hypot(x2 - x1, y2 - y1);
    if (len < DOT_LENGTH_EPS) {
      dots.push({cx: x1, cy: y1});
    } else {
      lines.push([{x: x1, y: y1}, {x: x2, y: y2}]);
    }
  }
  return {lines, dots};
}

function parsePolylines(svg) {
  const out = [];
  for (const m of svg.matchAll(/<polyline([^>]*)\/>/g)) {
    // "points" is a flat list of numbers — SVG allows either
    // comma-pairs ("13,11 9,17") or plain whitespace-separated
    // ("13 11 9 17"), so split on any run of commas/whitespace first.
    const nums = attr(m[1], 'points')
      .trim()
      .split(/[\s,]+/)
      .map(Number);
    const pts = [];
    for (let i = 0; i + 1 < nums.length; i += 2) {
      pts.push({x: nums[i], y: nums[i + 1]});
    }
    out.push(pts);
  }
  return out;
}

const SEGS_PER_PART = 6;

// Tabler icons (unlike Feather) routinely pack several disconnected
// strokes into ONE <path>'s `d` string via multiple "M"/"m" jumps — e.g.
// sun.svg's 8 rays, or cloud-snow.svg's 5 dots, are each a single <path>
// with repeated "m dx dy v.01" segments. Naively sampling such a path by
// total arc length (as if it were one continuous curve) draws spurious
// lines connecting unrelated rays/dots together. Instead, split the
// path's parsed segments (svg-path-properties' getParts(), which already
// resolves relative/absolute coords and implicit-repeat commands to
// absolute start/end points) into subpath "chains": a new chain starts
// whenever a segment's start point doesn't match the previous segment's
// end (i.e. a moveto broke continuity). Each chain becomes its own
// polyline (or a dot, if the whole chain is ~zero-length).
function parsePaths(svg) {
  const polylines = [];
  const dots = [];
  for (const m of svg.matchAll(/<path([^>]*)\/>/g)) {
    const d = attr(m[1], 'd');
    if (!d) continue;
    const props = new svgPathProperties(d);
    const parts = props.getParts();
    if (parts.length === 0) continue;

    const chains = [];
    let current = null;
    for (const part of parts) {
      if (current && Math.hypot(part.start.x - current.lastEnd.x, part.start.y - current.lastEnd.y) < 0.01) {
        current.parts.push(part);
        current.lastEnd = part.end;
        current.length += part.length;
      } else {
        current = {parts: [part], lastEnd: part.end, length: part.length};
        chains.push(current);
      }
    }

    for (const chain of chains) {
      if (chain.length < DOT_LENGTH_EPS) {
        dots.push({cx: chain.parts[0].start.x, cy: chain.parts[0].start.y});
        continue;
      }
      const pts = [chain.parts[0].start];
      for (const part of chain.parts) {
        for (let i = 1; i <= SEGS_PER_PART; i++) {
          pts.push(part.getPointAtLength((part.length * i) / SEGS_PER_PART));
        }
      }
      polylines.push(pts.map(p => ({x: round(p.x), y: round(p.y)})));
    }
  }
  return {polylines, dots};
}

function round(n) {
  return Math.round(n * 100) / 100;
}

function convert(file) {
  const svg = fs.readFileSync(path.join(SRC_DIR, file), 'utf8');
  const viewBoxAttr = attr(svg, 'viewBox') || '0 0 24 24';
  const viewBox = parseFloat(viewBoxAttr.split(/\s+/)[2]);
  const circles = parseCircles(svg).map(c => ({
    cx: round(c.cx),
    cy: round(c.cy),
    r: round(c.r),
  }));
  const {lines, dots: lineDots} = parseLines(svg);
  const {polylines: pathPolylines, dots: pathDots} = parsePaths(svg);
  const dots = [...lineDots, ...pathDots];
  const polylines = [...parsePolylines(svg), ...pathPolylines];
  return {
    viewBox,
    circles,
    dots: dots.map(d => ({cx: round(d.cx), cy: round(d.cy)})),
    lines: lines.map(l => l.map(p => ({x: round(p.x), y: round(p.y)}))),
    polylines,
  };
}

function toCamel(fileName) {
  const base = fileName.replace(/\.svg$/, '');
  // \w (not just [a-z]) so "number-0" -> "number0" instead of leaving a
  // literal hyphen in the object key (uppercasing a digit is a no-op).
  return base.replace(/-(\w)/g, (_, c) => c.toUpperCase());
}

function main() {
  const files = fs.readdirSync(SRC_DIR).filter(f => f.endsWith('.svg'));
  const icons = {};
  for (const file of files) {
    icons[toCamel(file)] = convert(file);
  }

  const body = Object.entries(icons)
    .map(([name, def]) => `  ${name}: ${JSON.stringify(def)},`)
    .join('\n');

  const out = `/**
 * icons.ts — GENERATED by tools/svgToIcons.js from tools/icon-svgs/*.svg
 * (Tabler Icons, MIT license: https://github.com/tabler/tabler-icons).
 * Do not hand-edit; re-run \`node tools/svgToIcons.js\` instead.
 *
 * Coordinates are in the source SVG's native viewBox space (0..viewBox).
 * buildElements.ts scales + translates them to wherever the icon is drawn.
 * Curves are pre-flattened into polylines (see tools/svgToIcons.js) since
 * the plugin host only renders straight lines and circles/ellipses.
 */
export interface IconPoint {
  x: number;
  y: number;
}
export interface IconDef {
  viewBox: number;
  circles: {cx: number; cy: number; r: number}[];
  dots: {cx: number; cy: number}[];
  lines: IconPoint[][];
  polylines: IconPoint[][];
}

export const ICONS: Record<string, IconDef> = {
${body}
};
`;
  fs.writeFileSync(OUT_FILE, out);
  console.log(`Wrote ${OUT_FILE} (${Object.keys(icons).length} icons: ${Object.keys(icons).join(', ')})`);
}

main();
