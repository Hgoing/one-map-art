import { TONES, shade } from './palette.js';
import { MAP, lab, tonesOf, downsample, prepare, limitColors, quantize, salience } from './convert.js?v=12';

const clamp = (v, a = 0, b = 1) => v < a ? a : v > b ? b : v;
const step = (v, s) => +(Math.round(v / s) * s).toFixed(2); // slider notches

/** Blocks between the eye and the wall that fit the whole picture in the game's default view. */
export const viewDistance = (cols, rows) => Math.max(2, Math.ceil(Math.max(cols, rows * 1.3) * 1.1));

/**
 * 'pixel', 'photo' or 'art'. px: RGBA at the picture's own resolution. view: the same part about VIEW pixels wide,
 * so the size of the file does not matter.
 * Pixel art has few colors and no blended edges. Drawings have sharp edges between plain areas, photos have texture
 * all over (Athitsos, Swain & Frankel 1997). Many colors on plain areas point to a drawing too: a plain photo is a dull one.
 */
export function classify(px, view, w, h) {
  const exact = new Set();
  for (let i = 0; i < px.length && exact.size <= 64; i += 4) exact.add(px[i] << 16 | px[i + 1] << 8 | px[i + 2]);
  if (exact.size <= 64) return 'pixel';
  const n = w * h, light = new Float32Array(n), bins = new Uint32Array(4096), range = new Float32Array((w - 2) * (h - 2));
  for (let p = 0; p < n; p++) {
    const r = view[p * 4], g = view[p * 4 + 1], b = view[p * 4 + 2];
    light[p] = 0.299 * r + 0.587 * g + 0.114 * b;
    bins[(r >> 4) << 8 | (g >> 4) << 4 | b >> 4]++;
  }
  for (let y = 1, i = 0; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    let lo = 255, hi = 0;
    for (let Y = y - 1; Y <= y + 1; Y++) for (let X = x - 1; X <= x + 1; X++) { const v = light[Y * w + X]; if (v < lo) lo = v; if (v > hi) hi = v; }
    range[i++] = hi - lo;
  }
  range.sort();
  const at = q => range[Math.floor(q * (range.length - 1))];
  let left = n * 0.9, used = 0;
  for (const v of bins.sort().reverse()) { if (left <= 0) break; left -= v; used++; }
  return at(0.95) / (at(0.5) + 1) * Math.sqrt(used) > DRAWN ? 'art' : 'photo';
}
export const VIEW = 512;
// Measured on 45 drawings and 88 photos: 42 and 72 of them come out right. Leans to 'art', since a photo survives that better.
const DRAWN = 95;

/* S-CIELAB idea (Zhang & Wandell 1996): blur both pictures as the eye does at that distance, then compare colors.
   The eye blurs color more than lightness. Spreads are in degrees. */
const SPREAD = [0.05, 0.1, 0.1];
function blur(img, w, h, distance) {
  const perBlock = Math.atan(1 / MAP / distance) * 180 / Math.PI, out = new Float32Array(img.length), tmp = new Float32Array(w * h);
  for (let ch = 0; ch < 3; ch++) {
    const s = SPREAD[ch] / perBlock, r = Math.ceil(s * 2.5), kernel = Array.from({ length: 2 * r + 1 }, (_, i) => Math.exp(-((i - r) ** 2) / (2 * s * s)));
    const sum = kernel.reduce((a, b) => a + b);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      let v = 0;
      for (let i = -r; i <= r; i++) v += kernel[i + r] * img[(y * w + clamp(x + i, 0, w - 1)) * 3 + ch];
      tmp[y * w + x] = v / sum;
    }
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      let v = 0;
      for (let i = -r; i <= r; i++) v += kernel[i + r] * tmp[clamp(y + i, 0, h - 1) * w + x];
      out[(y * w + x) * 3 + ch] = v / sum;
    }
  }
  return out;
}

// What one more block kind or a fully speckled picture may cost, in Lab distance. A kind is spread over all maps.
// Drawings pay nothing per kind: a black outline or a blue iris is a kind of its own and hardly moves the average.
const KIND_COST = { art: 0, photo: 0.0001, pixel: 0.0001 }, SPECK_COST = { art: 0.06, photo: 0.02, pixel: 0 };
// Drawings look best as clean shapes, so kinds are chosen with specks up to this size already merged.
// Otherwise fewer kinds win just for making fewer specks, and black hair turns brown.
const CLEAN = 3;
/** The build as the eye sees it, with its block indexes. */
function render(img, w, h, colors, alive, o, distance) {
  const { idx, targets } = quantize(img, w, h, colors, alive, o), got = new Float32Array(img.length);
  for (let p = 0; p < idx.length; p++) { const c = targets[idx[p]].lab; got[p * 3] = c[0]; got[p * 3 + 1] = c[1]; got[p * 3 + 2] = c[2]; }
  return { idx, seen: blur(got, w, h, distance) };
}
function score(ref, img, weight, w, h, colors, alive, o, distance, speckCost) {
  const { idx, seen } = render(img, w, h, colors, alive, o, distance);
  let lone = 0, error = 0, total = 0;
  for (let p = 0; p < idx.length; p++) {
    const x = p % w, c = idx[p];
    if ((!x || idx[p - 1] !== c) && (x === w - 1 || idx[p + 1] !== c) && idx[p - w] !== c && idx[p + w] !== c) lone++;
  }
  for (let i = 0; i < seen.length; i += 3) {
    total += weight[i / 3];
    error += weight[i / 3] * ((seen[i] - ref[i]) ** 2 + (seen[i + 1] - ref[i + 1]) ** 2 + (seen[i + 2] - ref[i + 2]) ** 2);
  }
  // Root mean square, so a small but plainly wrong spot (a pink ear) still counts.
  return Math.sqrt(error / total) + speckCost * lone / idx.length;
}

// Building higher is work: ten more layers must bring the picture 1% closer.
const LAYER_COST = 0.001;
/**
 * Color error of a finished build, height cap included. The eye adapts to overall brightness and flat builds are
 * darker as a whole, so the reference is first scaled to fit. That makes flat and stairs comparable.
 */
function mismatch(ref, img, weight, w, h, colors, alive, o, distance) {
  const { seen } = render(img, w, h, colors, alive, o, distance);
  let gg = 0, gr = 0, rr = 0, total = 0;
  for (let i = 0; i < seen.length; i++) { const v = weight[i / 3 | 0]; gg += v * seen[i] ** 2; gr += v * seen[i] * ref[i]; rr += v * ref[i] ** 2; total += v / 3; }
  const gain = gr / rr || 1;
  return Math.sqrt(Math.max(0, gg - gain * gr) / total) / gain;
}

/** Up to 2x2 map-sized windows, so large pictures are tried at true scale without converting all of them. */
function sample(img, w, h) {
  const nx = Math.min(2, w / MAP), ny = Math.min(2, h / MAP), W = nx * MAP, H = ny * MAP, out = new Float32Array(W * H * 3);
  for (let y = 0; y < H; y++) for (let i = 0; i < nx; i++) {
    const x0 = Math.round((i + 0.5) / nx * w - MAP / 2), y0 = Math.round(((y / MAP | 0) + 0.5) / ny * h - MAP / 2);
    const from = ((y0 + y % MAP) * w + x0) * 3;
    out.set(img.subarray(from, from + MAP * 3), (y * W + i * MAP) * 3);
  }
  return { img: out, w: W, h: H };
}

// ponytail: knobs are tried without a height cap, only the final error sees it. Large pictures see it on sample windows
// of 256 rows, so even areas taller than that count too little. Use full columns if that shows.
/**
 * Knobs for this picture, map count and block pool. px, k, w, h, colors: as in convert.
 * shrink: source pixels per block along one side. caps: height caps to choose from on a stairs build, low to high, 0 for none.
 * Returns the knobs, the cap taken and value: how far the finished build is from the picture, height counted in.
 */
export function tune(px, k, w, h, colors, { kind, stairs, shrink, caps = [0] }) {
  const cols = w / MAP, rows = h / MAP, distance = viewDistance(cols, rows), n = w * h;
  const o = { stairs, lines: 0, sharpen: 0, saturation: 1, contrast: 1, brightness: 0, dither: 0, despeckle: kind === 'art' ? CLEAN : 0 };
  if (kind !== 'pixel') {
    const plain = downsample(px, k, w, h, 0), chroma = new Float32Array(n), light = new Float32Array(n);
    for (let p = 0; p < n; p++) { light[p] = plain[p * 3]; chroma[p] = Math.hypot(plain[p * 3 + 1], plain[p * 3 + 2]); }
    if (kind === 'art') { // the more outlines fall below one block, the more they need help
      const lined = downsample(px, k, w, h, 1);
      let thin = 0;
      for (let p = 0; p < n; p++) if (light[p] - lined[p * 3] > 0.05) thin++;
      o.lines = step(0.8 * clamp(thin / n / 0.06), 0.05);
    }
    // Shrinking softens a picture, so sharpen by how much it shrinks.
    const small = clamp(Math.log2(shrink) / 2);
    o.sharpen = step((kind === 'art' ? 0.6 : 0.8) * small, 0.05);
    light.sort(); chroma.sort();
    const at = (a, q) => a[Math.floor(q * (n - 1))], lo = at(light, 0.02), hi = at(light, 0.98);
    // Lift shadows to the darkest block, so they keep detail, and widen a dull range.
    const tones = tonesOf(o), lightness = (c, t) => lab(shade(c.rgb, t))[0];
    const floor = Math.min(...colors.map(c => lightness(c, tones[0]))) / lab(Array(3).fill(TONES[tones.at(-1)]))[0];
    const lo2 = Math.max(lo, floor), hi2 = Math.min(1, Math.max(hi, lo2 + 0.5));
    o.contrast = step(clamp((hi2 - lo2) / Math.max(hi - lo, 0.01), 0.75, 1.3), 0.05);
    o.brightness = step(clamp((lo2 + hi2) / 2 - 0.5 - ((lo + hi) / 2 - 0.5) * o.contrast, -0.3, 0.3), 0.01);
    // Shrinking also grays small colored spots, such as eyes. Pictures already vivid need no push.
    // Unmixed drawings need it at any size, or pale skin turns into gray blocks.
    const vivid = at(chroma, 0.98);
    o.saturation = vivid < 0.02 ? 0 : step(1.1 + (kind === 'art' ? clamp(0.2 / vivid - 1.1, 0, 0.2) : small * clamp(0.2 / vivid - 1.1, 0, 0.3)), 0.05); // tinted grays would look dirty
  }
  const full = prepare(px, k, w, h, o), weight = salience(full, w, h), s = sample(full, w, h), seen = salience(s.img, s.w, s.h), ref = blur(s.img, s.w, s.h, distance);
  let best = { value: Infinity }, alive;
  const attempt = (kinds, extra) => {
    const c = { ...o, ...extra };
    const value = score(ref, s.img, seen, s.w, s.h, colors, kinds, c, distance, SPECK_COST[kind]) + KIND_COST[kind] * kinds.length / Math.sqrt(cols * rows);
    if (value < best.value) best = { value, kinds, o: c };
  };
  const pools = [];
  for (const max of [40, 32, 26, 20, 16, 12, 9, 6]) {
    alive = limitColors(full, weight, colors, tonesOf(o), max, alive);
    if (alive.length !== pools.at(-1)?.length) pools.push(alive);
  }
  // One knob after the other, since trying every pair takes long. Mixed blocks need other kinds, so those come up twice.
  for (const kinds of pools) attempt(kinds, {});
  if (kind === 'photo') for (const dither of [0.25, 0.5, 0.75]) attempt(best.kinds, { dither });
  if (best.o.dither) for (const kinds of pools) attempt(kinds, { dither: best.o.dither });
  if (kind !== 'pixel') for (const despeckle of kind === 'art' ? [5] : [1, 2, 3, 5]) attempt(best.kinds, { dither: best.o.dither, despeckle });
  const { stairs: _, ...knobs } = best.o;
  const error = layers => mismatch(ref, s.img, seen, s.w, s.h, colors, best.kinds, { ...best.o, layers }, distance);
  const free = error(0);
  let value = Infinity, layers = 0;
  if (!stairs) value = free;
  else for (const cap of caps) {
    const e = error(cap), v = e * (1 + LAYER_COST * cap);
    if (v < value) { value = v; layers = cap; }
    if (e <= free * 1.005) break; // higher only costs more
  }
  return { stairs, layers, value, knobs: { ...knobs, maxColors: Math.max(3, best.kinds.length) } };
}

/** Tunes a flat and a stairs build and takes the better one, height counted in. */
export function tuneStyle(px, k, w, h, colors, o) {
  const flat = tune(px, k, w, h, colors, { ...o, stairs: false }), stairs = tune(px, k, w, h, colors, { ...o, stairs: true });
  return stairs.value < flat.value ? stairs : flat;
}
