import { TONES, shade } from './palette.js';
export const MAP = 128; // blocks per map, per side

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
export function downsample(px, k, w, h, lines) {
  const out = new Float32Array(w * h * 3), W = w * k, lum = new Float32Array(k * k), t = [0, 0, 0], d = [0, 0, 0];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let r = 0, g = 0, b = 0, sum = 0;
    for (let i = 0; i < k * k; i++) {
      const p = ((y * k + (i / k | 0)) * W + x * k + i % k) * 4;
      const R = LIN[px[p]], G = LIN[px[p + 1]], B = LIN[px[p + 2]];
      r += R; g += G; b += B; sum += lum[i] = 0.2126 * R + 0.7152 * G + 0.0722 * B;
    }
    const n = k * k, o = (y * w + x) * 3, mean = sum / n;
    linToLab(r / n, g / n, b / n, t, 0);
    if (lines > 0 && k > 1) {
      let dr = 0, dg = 0, db = 0, c = 0;
      for (let i = 0; i < n; i++) if (lum[i] < mean * 0.6) {
        const p = ((y * k + (i / k | 0)) * W + x * k + i % k) * 4;
        dr += LIN[px[p]]; dg += LIN[px[p + 1]]; db += LIN[px[p + 2]]; c++;
      }
      if (c / n >= 0.2) {
        linToLab(dr / c, dg / c, db / c, d, 0);
        const pull = lines * clamp((t[0] - d[0]) / 0.2);
        for (let j = 0; j < 3; j++) t[j] += (d[j] - t[j]) * pull;
      }
    }
    out[o] = t[0]; out[o + 1] = t[1]; out[o + 2] = t[2];
  }
  return out;
}

// Never brighter than the brightest neighbor: light halos turn into stray white blocks. Dark lines may deepen.
function sharpen(img, w, h, amount) {
  if (!amount) return;
  const L = Float32Array.from({ length: w * h }, (_, i) => img[i * 3]);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let s = 0, c = 0, top = 0;
    for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
      const X = x + i, Y = y + j;
      if (X >= 0 && Y >= 0 && X < w && Y < h) { const v = L[Y * w + X]; s += v; c++; if (v > top) top = v; }
    }
    const p = y * w + x;
    img[p * 3] = clamp(L[p] + (L[p] - s / c) * amount, 0, top);
  }
}

// Hue shifts read worse than small lightness shifts at 128 px, so chroma weighs more.
const CHROMA = 2.5;
const dist = (a, i, t) => { const l = a[i] - t[0], x = a[i + 1] - t[1], y = a[i + 2] - t[2]; return l * l + CHROMA * (x * x + y * y); };

/**
 * How much each block matters: 1 on plain areas, more where the hue stands out from its surroundings.
 * Center-surround contrast, as in visual saliency models. Without it blue eyes lose to a large warm background.
 */
export function salience(img, w, h) {
  const R = 16, W = w + 1, sum = [1, 2].map(ch => {
    const s = new Float64Array(W * (h + 1));
    for (let y = 0; y < h; y++) for (let x = 0, row = 0; x < w; x++) { row += img[(y * w + x) * 3 + ch]; s[(y + 1) * W + x + 1] = s[y * W + x + 1] + row; }
    return s;
  });
  const out = new Float32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const x0 = Math.max(0, x - R), x1 = Math.min(w, x + R + 1), y0 = Math.max(0, y - R), y1 = Math.min(h, y + R + 1), n = (x1 - x0) * (y1 - y0);
    const mean = s => (s[y1 * W + x1] - s[y0 * W + x1] - s[y1 * W + x0] + s[y0 * W + x0]) / n, p = y * w + x;
    out[p] = 1 + STANDOUT * clamp((Math.hypot(img[p * 3 + 1] - mean(sum[0]), img[p * 3 + 2] - mean(sum[1])) - 0.03) / 0.07);
  }
  return out;
}
const STANDOUT = 8;

// Drops the color whose removal costs least until `max` remain and none is trivial.
// TRIVIAL keeps the shopping list short: a color must earn its place, not just win 6 pixels.
const TRIVIAL = 0.25;
// `alive` is where to start from: the result for a higher limit is a valid start for a lower one.
export function limitColors(img, weight, colors, tones, max, alive = colors.map((_, i) => i)) {
  // Large pictures are sampled. An odd stride walks across all columns.
  const total = img.length / 3, stride = Math.ceil(total / 40000) | 1, P = Math.ceil(total / stride);
  const C = colors.length, cost = new Float32Array(P * C);
  const labs = colors.map(c => tones.map(t => lab(shade(c.rgb, t))));
  for (let p = 0; p < P; p++) for (let c = 0; c < C; c++) {
    let m = Infinity;
    for (const t of labs[c]) m = Math.min(m, dist(img, p * stride * 3, t));
    cost[p * C + c] = m;
  }
  while (alive.length > 2) {
    const loss = new Float64Array(C);
    for (let p = 0; p < P; p++) {
      let a = Infinity, b = Infinity, ai = 0;
      for (const c of alive) { const v = cost[p * C + c]; if (v < a) { b = a; a = v; ai = c; } else if (v < b) b = v; }
      loss[ai] += (b - a) * stride * weight[p * stride];
    }
    const drop = alive.reduce((m, c) => loss[c] < loss[m] ? c : m);
    if (alive.length <= max && loss[drop] >= TRIVIAL) break;
    alive = alive.filter(c => c !== drop);
  }
  return alive;
}

// Merges specks into a neighbor color. High-contrast specks (eye highlights, stars) stay, and so do spots whose hue stands out (irises).
function despeckle(idx, img, w, h, targets, maxSize) {
  const weight = maxSize && salience(img, w, h);
  for (let pass = 0; pass < 2 && maxSize; pass++) {
    const seen = new Uint8Array(w * h);
    for (let s = 0; s < w * h; s++) {
      if (seen[s]) continue;
      const comp = [s], around = new Set(); seen[s] = 1;
      for (let q = 0; q < comp.length; q++) {
        const x = comp[q] % w, y = comp[q] / w | 0;
        for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
          const X = x + i, Y = y + j, p = Y * w + X;
          if (X < 0 || Y < 0 || X >= w || Y >= h) continue;
          if (idx[p] !== idx[s]) around.add(idx[p]);
          else if (!seen[p]) { seen[p] = 1; comp.push(p); }
        }
      }
      if (comp.length > maxSize || !around.size) continue;
      let best = -1, bd = Infinity;
      for (const t of around) { let d = 0; for (const p of comp) d += dist(img, p * 3, targets[t].lab); if (d < bd) { bd = d; best = t; } }
      if (dist(targets[idx[s]].lab, 0, targets[best].lab) * comp.reduce((m, p) => Math.max(m, weight[p]), 1) < 0.03) for (const p of comp) idx[p] = best;
    }
  }
}

// Groups of at most LINE blocks of target t that touch the area. `area` already carries t, so it is told apart by a mask.
const LINE = 40;
function touching(area, idx, w, h, t) {
  const taken = new Uint8Array(w * h), found = [];
  for (const p of area) taken[p] = 1;
  const around = p => { const x = p % w, out = []; for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) { const n = p + j * w + i; if (x + i >= 0 && x + i < w && n >= 0 && n < w * h && !taken[n] && idx[n] === t) out.push(n); } return out; };
  for (const p of area) for (const s of around(p)) {
    if (taken[s]) continue;
    const group = [s]; taken[s] = 1;
    for (let q = 0; q < group.length; q++) for (const n of around(group[q])) { taken[n] = 1; group.push(n); }
    if (group.length <= LINE) found.push(group);
  }
  return found;
}

// Changes tones until every column fits in `layers` heights. targets come as [LOW, NORMAL, HIGH] per color.
function limitHeight(idx, img, w, h, targets, layers) {
  // The closest target of each tone for every target.
  const alt = targets.map((a, i) => [0, 1, 2].map(tone => tone === a.tone ? i
    : targets.reduce((m, t, j) => t.tone === tone && (m < 0 || dist(a.lab, 0, t.lab) < dist(a.lab, 0, targets[m].lab)) ? j : m, -1)));
  // An even area that climbs too far on its own turns NORMAL as a whole. Resets inside it would show as stripes.
  const seen = new Uint8Array(w * h);
  for (let s = 0; s < w * h; s++) {
    if (seen[s] || targets[idx[s]].tone === 1) continue;
    const comp = [s], from = idx[s]; seen[s] = 1;
    let tall = false;
    for (let q = 0; q < comp.length; q++) {
      const p = comp[q], x = p % w;
      for (const n of [x ? p - 1 : -1, x < w - 1 ? p + 1 : -1, p - w, p + w]) if (n >= 0 && n < w * h && !seen[n] && idx[n] === from) { seen[n] = 1; comp.push(n); }
      if (!tall && idx[p - w] !== from) { let n = 1; while (idx[p + n * w] === from) n++; tall = n >= layers; }
    }
    if (!tall) continue;
    for (const p of comp) idx[p] = alt[from][1];
    // Thin lines of that very NORMAL tone inside it, such as a mouth, would vanish. They step down as well.
    if (targets[from].tone === 2) for (const line of touching(comp, idx, w, h, alt[from][1])) for (const p of line) idx[p] = alt[from][1] - 1; // LOW of the same block
  }
  // Each column still too tall gets the cheapest tones that fit: dynamic programming over (row, height).
  const from = idx.slice(), H = heights(Uint8Array.from(idx, i => targets[i].tone), w, h);
  const back = new Uint16Array(h * layers), cost = [0, 0, 0];
  for (let x = 0; x < w; x++) {
    let top = 0;
    for (let z = 0; z <= h; z++) top = Math.max(top, H[z * w + x]);
    if (top < layers) continue;
    let prev = new Float64Array(layers), next = new Float64Array(layers);
    for (let y = 0; y < h; y++) {
      const p = y * w + x, own = targets[from[p]];
      for (let t = 0; t < 3; t++) {
        cost[t] = t === own.tone ? 0 : 1e-4 + Math.max(0, dist(img, p * 3, targets[alt[from[p]][t]].lab) - dist(img, p * 3, own.lab));
        // Follow the column to the left inside an even area, so changes do not look ragged.
        if (x && from[p - 1] === from[p] && targets[idx[p - 1]].tone !== t) cost[t] += SEAM;
      }
      for (let v = 0; v < layers; v++) { next[v] = prev[v] + cost[1]; back[y * layers + v] = v; }
      for (let v = 1, m = 0; v < layers; v++) { if (prev[v - 1] < prev[m]) m = v - 1; if (prev[m] + cost[2] < next[v]) { next[v] = prev[m] + cost[2]; back[y * layers + v] = m; } }
      for (let v = layers - 2, m = layers - 1; v >= 0; v--) { if (prev[v + 1] < prev[m]) m = v + 1; if (prev[m] + cost[0] < next[v]) { next[v] = prev[m] + cost[0]; back[y * layers + v] = m; } }
      [prev, next] = [next, prev];
    }
    let v = prev.indexOf(Math.min(...prev));
    for (let y = h - 1; y >= 0; y--) { const p = y * w + x, b = back[y * layers + v]; idx[p] = alt[from[p]][Math.sign(v - b) + 1]; v = b; }
  }
}
const SEAM = 0.01;

export const tonesOf = o => o.stairs ? [0, 1, 2] : [1];

/** The picture as Lab per block, with sharpness, tone and color knobs applied. */
export function prepare(px, k, w, h, o) {
  const img = downsample(px, k, w, h, o.lines);
  sharpen(img, w, h, o.sharpen);
  // Map white tops out at 220/255 on flat builds; scale the picture into the reachable range.
  const top = Math.cbrt(LIN[TONES[tonesOf(o).at(-1)]]);
  for (let i = 0; i < img.length; i += 3) {
    img[i] = clamp((img[i] - 0.5) * o.contrast + 0.5 + o.brightness) * top;
    img[i + 1] *= o.saturation * top; img[i + 2] *= o.saturation * top;
  }
  return img;
}

/** Gives each block of a prepared picture one of the `alive` colors. idx points into targets. */
export function quantize(img, w, h, colors, alive, o) {
  const targets = alive.flatMap(c => tonesOf(o).map(tone => ({ c, tone, lab: lab(shade(colors[c].rgb, tone)) })));
  const work = img.slice(), idx = new Uint16Array(w * h);
  for (let y = 0; y < h; y++) for (let s = 0; s < w; s++) {
    const dir = y & 1 ? -1 : 1, x = dir > 0 ? s : w - 1 - s, p = y * w + x;
    let best = 0, bd = Infinity;
    for (let t = 0; t < targets.length; t++) { const d = dist(work, p * 3, targets[t].lab); if (d < bd) { bd = d; best = t; } }
    idx[p] = best;
    if (!o.dither) continue;
    // Dither only smooth areas, so edges stay clean.
    let g = 0;
    for (const [i, j] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const X = x + i, Y = y + j;
      if (X >= 0 && Y >= 0 && X < w && Y < h) g = Math.max(g, Math.sqrt(dist(img, p * 3, img.subarray((Y * w + X) * 3))));
    }
    const amount = o.dither * (1 - clamp(g / 0.12));
    for (const [i, j, f] of [[dir, 0, 7], [-dir, 1, 3], [0, 1, 5], [dir, 1, 1]]) {
      const X = x + i, Y = y + j;
      if (X < 0 || X >= w || Y >= h) continue;
      for (let ch = 0; ch < 3; ch++) work[(Y * w + X) * 3 + ch] += (work[p * 3 + ch] - targets[best].lab[ch]) * amount * f / 16;
    }
  }
  despeckle(idx, img, w, h, targets, o.despeckle);
  if (o.stairs && o.layers) limitHeight(idx, img, w, h, targets, Math.max(2, o.layers));
  return { idx, targets };
}

/**
 * px: RGBA of a (w*k) x (h*k) picture. Returns the color index and tone of each block.
 * o.layers caps the number of block heights on a stairs build; 0 means no cap.
 */
export function convert(px, k, w, h, colors, o) {
  const img = prepare(px, k, w, h, o);
  const { idx, targets } = quantize(img, w, h, colors, limitColors(img, salience(img, w, h), colors, tonesOf(o), o.maxColors), o);
  return { color: Uint8Array.from(idx, i => targets[i].c), tone: Uint8Array.from(idx, i => targets[i].tone) };
}

/**
 * Lowest heights that give every pixel its tone. Row 0 is the helper row north of the map.
 * A pixel is HIGH when it stands above its north neighbor, LOW when below, NORMAL when level.
 */
export function heights(tone, w, h) {
  const H = new Uint16Array(w * (h + 1)), up = new Uint16Array(h + 1), down = new Uint16Array(h + 1);
  for (let x = 0; x < w; x++) {
    up[0] = down[h] = 0;
    for (let z = 1; z <= h; z++) { const t = tone[(z - 1) * w + x]; up[z] = t === 2 ? up[z - 1] + 1 : t === 1 ? up[z - 1] : 0; }
    for (let z = h - 1; z >= 0; z--) { const t = tone[z * w + x]; down[z] = t === 0 ? down[z + 1] + 1 : t === 1 ? down[z + 1] : 0; }
    for (let z = 0; z <= h; z++) H[z * w + x] = Math.max(up[z], down[z]);
  }
  return H;
}

/** Placement origin (northwest corner, helper row included) when the first map contains x, z. */
export function mapOrigin(x, z) {
  const a = v => Math.floor((v + 64) / MAP) * MAP - 64;
  return { x: a(x), z: a(z) - 1 };
}
