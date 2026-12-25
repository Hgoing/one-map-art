import { TONES, shade } from './palette.js';
export const N = 128;

const LIN = Float32Array.from({ length: 256 }, (_, i) => { const v = i / 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; });
const clamp = (v, a = 0, b = 1) => v < a ? a : v > b ? b : v;

function linToLab(r, g, b, out, o) {
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  out[o] = 0.2104542553 * l + 0.7936177850 * m - 0.0040720468 * s;
  out[o + 1] = 1.9779984951 * l - 2.4285922050 * m + 0.4505937099 * s;
  out[o + 2] = 0.0259040371 * l + 0.7827717662 * m - 0.8086757660 * s;
}
export function lab([r, g, b]) { const o = [0, 0, 0]; linToLab(LIN[r], LIN[g], LIN[b], o, 0); return o; }

// Averages k*k pixels per map pixel in linear light. `lines` pulls a cell toward its dark part,
// so outlines thinner than one map pixel survive.
function downsample(px, k, lines) {
  const out = new Float32Array(N * N * 3), W = N * k, lum = new Float32Array(k * k), t = [0, 0, 0], d = [0, 0, 0];
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    let r = 0, g = 0, b = 0, sum = 0;
    for (let i = 0; i < k * k; i++) {
      const p = ((y * k + (i / k | 0)) * W + x * k + i % k) * 4;
      const R = LIN[px[p]], G = LIN[px[p + 1]], B = LIN[px[p + 2]];
      r += R; g += G; b += B; sum += lum[i] = 0.2126 * R + 0.7152 * G + 0.0722 * B;
    }
    const n = k * k, o = (y * N + x) * 3, mean = sum / n;
    linToLab(r / n, g / n, b / n, t, 0);
    if (lines > 0 && k > 1) {
      let dr = 0, dg = 0, db = 0, c = 0;
      for (let i = 0; i < n; i++) if (lum[i] < mean * 0.6) {
        const p = ((y * k + (i / k | 0)) * W + x * k + i % k) * 4;
        dr += LIN[px[p]]; dg += LIN[px[p + 1]]; db += LIN[px[p + 2]]; c++;
      }
      if (c / n >= 0.2) {
        linToLab(dr / c, dg / c, db / c, d, 0);
        const w = lines * clamp((t[0] - d[0]) / 0.2);
        for (let j = 0; j < 3; j++) t[j] += (d[j] - t[j]) * w;
      }
    }
    out[o] = t[0]; out[o + 1] = t[1]; out[o + 2] = t[2];
  }
  return out;
}

function sharpen(img, amount) {
  if (!amount) return;
  const L = Float32Array.from({ length: N * N }, (_, i) => img[i * 3]);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    let s = 0, c = 0;
    for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
      const X = x + i, Y = y + j;
      if (X >= 0 && Y >= 0 && X < N && Y < N) { s += L[Y * N + X]; c++; }
    }
    const p = y * N + x;
    img[p * 3] = clamp(L[p] + (L[p] - s / c) * amount);
  }
}

// Hue shifts read worse than small lightness shifts at 128 px, so chroma weighs more.
const CHROMA = 2.5;
const dist = (a, i, t) => { const l = a[i] - t[0], x = a[i + 1] - t[1], y = a[i + 2] - t[2]; return l * l + CHROMA * (x * x + y * y); };

// Drops the color whose removal costs least until `max` remain and none is trivial.
// TRIVIAL keeps the shopping list short: a color must earn its place, not just win 6 pixels.
const TRIVIAL = 0.4;
function limitColors(img, colors, tones, max) {
  let alive = colors.map((_, i) => i);
  const C = colors.length, P = N * N, cost = new Float32Array(P * C);
  const labs = colors.map(c => tones.map(t => lab(shade(c.rgb, t))));
  for (let p = 0; p < P; p++) for (let c = 0; c < C; c++) {
    let m = Infinity;
    for (const t of labs[c]) m = Math.min(m, dist(img, p * 3, t));
    cost[p * C + c] = m;
  }
  while (alive.length > 2) {
    const loss = new Float64Array(C);
    for (let p = 0; p < P; p++) {
      let a = Infinity, b = Infinity, ai = 0;
      for (const c of alive) { const v = cost[p * C + c]; if (v < a) { b = a; a = v; ai = c; } else if (v < b) b = v; }
      loss[ai] += b - a;
    }
    const drop = alive.reduce((m, c) => loss[c] < loss[m] ? c : m);
    if (alive.length <= max && loss[drop] >= TRIVIAL) break;
    alive = alive.filter(c => c !== drop);
  }
  return alive;
}

// Merges specks into a neighbor color. High-contrast specks (eye highlights, stars) stay.
function despeckle(idx, img, targets, maxSize) {
  for (let pass = 0; pass < 2 && maxSize; pass++) {
    const seen = new Uint8Array(N * N);
    for (let s = 0; s < N * N; s++) {
      if (seen[s]) continue;
      const comp = [s], around = new Set(); seen[s] = 1;
      for (let q = 0; q < comp.length; q++) {
        const x = comp[q] % N, y = comp[q] / N | 0;
        for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
          const X = x + i, Y = y + j, p = Y * N + X;
          if (X < 0 || Y < 0 || X >= N || Y >= N) continue;
          if (idx[p] !== idx[s]) around.add(idx[p]);
          else if (!seen[p]) { seen[p] = 1; comp.push(p); }
        }
      }
      if (comp.length > maxSize || !around.size) continue;
      let best = -1, bd = Infinity;
      for (const t of around) { let d = 0; for (const p of comp) d += dist(img, p * 3, targets[t].lab); if (d < bd) { bd = d; best = t; } }
      if (dist(targets[idx[s]].lab, 0, targets[best].lab) < 0.03) for (const p of comp) idx[p] = best;
    }
  }
}

/** px: RGBA of a (128k)^2 square. Returns per-pixel color index and tone, plus the unquantized reference. */
export function convert(px, k, colors, o) {
  const tones = o.stairs ? [0, 1, 2] : [1];
  const img = downsample(px, k, o.lines);
  sharpen(img, o.sharpen);
  // Map white tops out at 220/255 on flat builds; scale the picture into the reachable range.
  const top = Math.cbrt(LIN[TONES[tones.at(-1)]]);
  for (let i = 0; i < img.length; i += 3) {
    img[i] = clamp((img[i] - 0.5) * o.contrast + 0.5 + o.brightness) * top;
    img[i + 1] *= o.saturation * top; img[i + 2] *= o.saturation * top;
  }
  const alive = limitColors(img, colors, tones, o.maxColors);
  const targets = alive.flatMap(c => tones.map(tone => ({ c, tone, lab: lab(shade(colors[c].rgb, tone)) })));
  const work = img.slice(), idx = new Uint16Array(N * N);
  for (let y = 0; y < N; y++) for (let s = 0; s < N; s++) {
    const dir = y & 1 ? -1 : 1, x = dir > 0 ? s : N - 1 - s, p = y * N + x;
    let best = 0, bd = Infinity;
    for (let t = 0; t < targets.length; t++) { const d = dist(work, p * 3, targets[t].lab); if (d < bd) { bd = d; best = t; } }
    idx[p] = best;
    if (!o.dither) continue;
    // Dither only smooth areas, so edges stay clean.
    let g = 0;
    for (const [i, j] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const X = x + i, Y = y + j;
      if (X >= 0 && Y >= 0 && X < N && Y < N) g = Math.max(g, Math.sqrt(dist(img, p * 3, img.subarray((Y * N + X) * 3))));
    }
    const w = o.dither * (1 - clamp(g / 0.12));
    for (const [i, j, f] of [[dir, 0, 7], [-dir, 1, 3], [0, 1, 5], [dir, 1, 1]]) {
      const X = x + i, Y = y + j;
      if (X < 0 || X >= N || Y >= N) continue;
      for (let ch = 0; ch < 3; ch++) work[(Y * N + X) * 3 + ch] += (work[p * 3 + ch] - targets[best].lab[ch]) * w * f / 16;
    }
  }
  despeckle(idx, img, targets, o.despeckle);
  return { color: Uint8Array.from(idx, i => targets[i].c), tone: Uint8Array.from(idx, i => targets[i].tone) };
}

/**
 * Lowest heights that give every pixel its tone. Row 0 is the helper row north of the map.
 * A pixel is HIGH when it stands above its north neighbor, LOW when below, NORMAL when level.
 */
export function heights(tone) {
  const H = new Uint8Array(N * (N + 1));
  for (let x = 0; x < N; x++) {
    const up = new Uint8Array(N + 1), down = new Uint8Array(N + 1);
    for (let z = 1; z <= N; z++) { const t = tone[(z - 1) * N + x]; up[z] = t === 2 ? up[z - 1] + 1 : t === 1 ? up[z - 1] : 0; }
    for (let z = N - 1; z >= 0; z--) { const t = tone[z * N + x]; down[z] = t === 0 ? down[z + 1] + 1 : t === 1 ? down[z + 1] : 0; }
    for (let z = 0; z <= N; z++) H[z * N + x] = Math.max(up[z], down[z]);
  }
  return H;
}

/** Placement origin (northwest corner, helper row included) of the map area that contains x, z. */
export function mapOrigin(x, z) {
  const a = v => Math.floor((v + 64) / 128) * 128 - 64;
  return { x: a(x), z: a(z) - 1 };
}
