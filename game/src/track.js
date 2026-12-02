"use strict";
// Ember Ridge Rally -- track geometry, checkpoints and seeded scenery.
// One job: describe the Ember Ridge circuit and answer geometric questions
// about it (nearest point on the racing line, checkpoints, start pose).

// The circuit's control points, in world coordinates (1600 by 1000).
// A long start straight along the bottom, a hairpin on the right, then
// fast S-curves across the top before the loop closes.
const CONTROL_POINTS = [
  [240, 820],
  [560, 830],
  [950, 830],
  [1280, 800],
  [1440, 680],
  [1470, 480],
  [1380, 300],
  [1120, 240],
  [880, 300],
  [700, 190],
  [470, 210],
  [280, 360],
  [190, 560],
];

const WORLD_WIDTH = 1600;
const WORLD_HEIGHT = 1000;
const TRACK_HALF_WIDTH = 55;
const CHECKPOINT_COUNT = 7;
const SAMPLES_PER_SEGMENT = 48;

// A small deterministic generator so scenery and rival behaviour are
// reproducible from the seed in the page's query string.
function mulberry32(seed) {
  let a = seed >>> 0;
  return function next() {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function clamp(value, low, high) {
  return value < low ? low : value > high ? high : value;
}

// One Catmull-Rom sample on a closed loop of control points.
function catmullRomSample(p0, p1, p2, p3, t) {
  const t2 = t * t;
  const t3 = t2 * t;
  const x = 0.5 * (2 * p1[0] + (p2[0] - p0[0]) * t + (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2 + (3 * p1[0] - p0[0] - 3 * p2[0] + p3[0]) * t3);
  const y = 0.5 * (2 * p1[1] + (p2[1] - p0[1]) * t + (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 + (3 * p1[1] - p0[1] - 3 * p2[1] + p3[1]) * t3);
  return [x, y];
}

// Sample the closed spline into evenly spaced arc-length points.
function sampleCenterline() {
  const raw = [];
  const n = CONTROL_POINTS.length;
  for (let i = 0; i < n; i++) {
    const p0 = CONTROL_POINTS[(i - 1 + n) % n];
    const p1 = CONTROL_POINTS[i];
    const p2 = CONTROL_POINTS[(i + 1) % n];
    const p3 = CONTROL_POINTS[(i + 2) % n];
    for (let s = 0; s < SAMPLES_PER_SEGMENT; s++) {
      raw.push(catmullRomSample(p0, p1, p2, p3, s / SAMPLES_PER_SEGMENT));
    }
  }
  // Resample by arc length so progress maps evenly to distance.
  const cum = [0];
  for (let i = 1; i <= raw.length; i++) {
    const a = raw[i - 1];
    const b = raw[i % raw.length];
    cum.push(cum[i - 1] + Math.hypot(b[0] - a[0], b[1] - a[1]));
  }
  const total = cum[raw.length];
  const points = [];
  const step = total / 600;
  let j = 0;
  for (let k = 0; k < 600; k++) {
    const target = k * step;
    while (j < raw.length - 1 && cum[j + 1] < target) j++;
    const a = raw[j];
    const b = raw[(j + 1) % raw.length];
    const segLen = cum[j + 1] - cum[j] || 1;
    const f = clamp((target - cum[j]) / segLen, 0, 1);
    points.push([a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f]);
  }
  return { points, totalLength: total };
}

// Build the whole track object for one seed.
function buildTrack(seed) {
  const line = sampleCenterline();
  const points = line.points;
  const count = points.length;
  const checkpoints = [];
  for (let i = 0; i < CHECKPOINT_COUNT; i++) {
    const at = points[Math.floor(((i + 1) / (CHECKPOINT_COUNT + 1)) * count)];
    checkpoints.push({ x: at[0], y: at[1], index: i });
  }
  // Scenery: pine trees scattered on the grass, kept clear of the asphalt.
  const rng = mulberry32(seed);
  const trees = [];
  let tries = 0;
  while (trees.length < 90 && tries < 3000) {
    tries++;
    const x = 50 + rng() * (WORLD_WIDTH - 100);
    const y = 50 + rng() * (WORLD_HEIGHT - 100);
    let clear = true;
    for (let k = 0; k < count; k += 4) {
      const dx = points[k][0] - x;
      const dy = points[k][1] - y;
      if (dx * dx + dy * dy < 95 * 95) {
        clear = false;
        break;
      }
    }
    if (clear) trees.push({ x, y, r: 12 + rng() * 10 });
  }
  return {
    points,
    count,
    totalLength: line.totalLength,
    checkpoints,
    trees,
    halfWidth: TRACK_HALF_WIDTH,
  };
}

// The centreline point at a progress fraction (0 to 1 around the loop).
function pointAtProgress(track, progress) {
  const p = ((progress % 1) + 1) % 1;
  const idx = Math.floor(p * track.count) % track.count;
  return track.points[idx];
}

// The racing-line direction at a progress fraction, in radians.
function tangentAtProgress(track, progress) {
  const a = pointAtProgress(track, progress - 0.002);
  const b = pointAtProgress(track, progress + 0.002);
  return Math.atan2(b[1] - a[1], b[0] - a[0]);
}

// The nearest centreline sample to (x, y), searching near a hint index
// first and falling back to a full scan. Returns index, distance and
// the progress fraction of that sample.
function nearestOnTrack(track, x, y, hintIndex) {
  const count = track.count;
  let best = -1;
  let bestDist = Infinity;
  const consider = (i) => {
    const idx = ((i % count) + count) % count;
    const dx = track.points[idx][0] - x;
    const dy = track.points[idx][1] - y;
    const d = dx * dx + dy * dy;
    if (d < bestDist) {
      bestDist = d;
      best = idx;
    }
  };
  if (hintIndex !== undefined && hintIndex >= 0) {
    for (let d = -48; d <= 48; d++) consider(hintIndex + d);
    // The hint window can miss a jump across the start line, so widen
    // the search when the best match is still far from the car.
    if (bestDist > 120 * 120) {
      for (let i = 0; i < count; i++) consider(i);
    }
  } else {
    for (let i = 0; i < count; i++) consider(i);
  }
  return { index: best, distance: Math.sqrt(bestDist), progress: best / count };
}

// Where a car starts: on the grid just behind the start/finish line.
function gridPose(track, slot) {
  const back = 0.012 + slot * 0.009;
  const lateral = slot % 2 === 0 ? -26 : 26;
  const base = pointAtProgress(track, -back);
  const angle = tangentAtProgress(track, -back);
  const nx = -Math.sin(angle);
  const ny = Math.cos(angle);
  return {
    x: base[0] + nx * lateral,
    y: base[1] + ny * lateral,
    angle,
    progress: 1 - back,
  };
}
