import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { COLORS, shade } from './lib/palette.js';
import { MAP as N, convert, heights, mapOrigin } from './lib/convert.js';
import { classify, tune, tuneStyle, viewDistance } from './lib/auto.js';
import { light } from './lib/light.js';
import { project } from './lib/project.js';
import { build, structureNbt, FILLER } from './lib/schematic.js';

const opts = { stairs: false, maxColors: 99, dither: 0, despeckle: 0, lines: 0, sharpen: 0, saturation: 1, contrast: 1, brightness: 0 };
const square = f => { const a = new Uint8ClampedArray(N * N * 4); for (let i = 0; i < N * N; i++) a.set([...f(i % N, i / N | 0), 255], i * 4); return a; };

// Every palette color maps to itself on a stairs build (no range scaling there).
for (const [i, c] of COLORS.entries()) {
  const r = convert(square(() => c.rgb), 1, N, N, COLORS, { ...opts, stairs: true });
  assert.deepEqual(shade(COLORS[r.color[0]].rgb, r.tone[0]), c.rgb, c.key);
}

// Heights reproduce every tone and stay as low as possible.
const tone = Uint8Array.from({ length: N * N }, () => Math.random() * 3 | 0), H = heights(tone, N, N);
for (let x = 0; x < N; x++) {
  let min = 255;
  for (let z = 1; z <= N; z++) {
    assert.equal(Math.sign(H[z * N + x] - H[(z - 1) * N + x]), tone[(z - 1) * N + x] - 1);
    min = Math.min(min, H[z * N + x], H[(z - 1) * N + x]);
  }
  assert.equal(min, 0);
}
assert.equal(Math.max(...heights(new Uint8Array(N * N).fill(2), N, N)), 128);

// A lone low-contrast speck merges; a high-contrast one stays.
const speck = c => convert(square((x, y) => x === 9 && y === 9 ? c : [112, 112, 112]), 1, N, N, COLORS, { ...opts, stairs: true, despeckle: 2 });
assert.equal(new Set(speck([100, 100, 100]).color).size, 1);
assert.equal(new Set(speck([255, 255, 255]).color).size, 2);

// The color limit holds.
const many = convert(square((x, y) => [x * 2, y * 2, 128]), 1, N, N, COLORS, { ...opts, maxColors: 6 });
assert.ok(new Set(many.color).size <= 6);

// A few off-color pixels do not add a block to the shopping list.
const stray = convert(square((x, y) => y === 5 && x < 6 ? [120, 80, 60] : [112, 112, 112]), 1, N, N, COLORS, { ...opts, stairs: true });
assert.ok(new Set(stray.color).size <= 2);

// A small spot whose hue stands out keeps its color, as blue eyes on a warm face must. By area alone it would lose.
const eye = convert(square((x, y) => {
  if (x >= 60 && x < 64 && y >= 60 && y < 62) return [92, 128, 190];
  const l = (x * 3 % 128) / 127; // warm, from hair to skin
  return [30 + l * 210, 25 + l * (120 + y), 20 + l * (150 - y / 2)];
}), 1, N, N, COLORS, { ...opts, maxColors: 12 });
assert.equal(COLORS[eye.color[60 * N + 60]].key, 'light_blue');

// Sharpening adds no light halo: along a dark-light edge nothing gets brighter than the light side.
const halo = convert(square(x => x < 64 ? [40, 40, 40] : [150, 150, 150]), 1, N, N, COLORS, { ...opts, sharpen: 1.5 });
assert.equal(halo.color[60 * N + 64], halo.color[60 * N + 100]);

// Structure: carpets get a floor, helper row is present, size fits.
const flat = new Uint8Array(N * N).fill(1);
const b = build(Array(N * N).fill('red_carpet'), heights(flat, N, N), N, N);
assert.deepEqual(b.size, [128, 2, 129]);
assert.equal(b.blocks.length, N * N * 2 + N);
assert.equal(b.blocks.filter(q => q[2] === 0 && q[3] === FILLER).length, N);
assert.equal(structureNbt(b)[0], 10);

// Several maps in a row: a 3x2 picture keeps its layout, and tall climbs do not overflow.
{
  const w = 3 * N, h = 2 * N, px = new Uint8ClampedArray(w * h * 4), at = (x, y) => (x / N | 0) + 3 * (y / N | 0);
  const six = COLORS.slice(0, 6);
  for (let p = 0; p < w * h; p++) px.set([...six[at(p % w, p / w | 0)].rgb, 255], p * 4);
  const r = convert(px, 1, w, h, six, { ...opts, stairs: true });
  for (const p of [0, N, 2 * N, w * N, w * N + N, w * h - 1]) assert.equal(r.color[p], at(p % w, p / w | 0));
  const s = build(Array(w * h).fill('stone'), heights(new Uint8Array(w * h).fill(2), w, h), w, h);
  assert.deepEqual(s.size, [384, 257, 257]);
}

// A height cap holds on noise, on climbs and on even areas, and leaves pictures that already fit alone.
{
  const noise = square(() => [0, 1, 2].map(() => Math.random() * 256 | 0)), o = { ...opts, stairs: true };
  const free = convert(noise, 1, N, N, COLORS, o), top = r => Math.max(...heights(r.tone, N, N)) + 1;
  for (const layers of [2, 5, 20]) assert.ok(top(convert(noise, 1, N, N, COLORS, { ...o, layers })) <= layers);
  assert.deepEqual(convert(noise, 1, N, N, COLORS, { ...o, layers: top(free) }), free);
  // White climbs 128 blocks when free. Capped, it stays one even tone instead of striping.
  const white = square(() => [255, 255, 255]);
  assert.equal(top(convert(white, 1, N, N, COLORS, o)), 129);
  const flatWhite = convert(white, 1, N, N, COLORS, { ...o, layers: 10 });
  assert.equal(new Set(flatWhite.tone).size, 1);
  assert.equal(top(flatWhite), 1);
}

// Automatic fit: tells the kinds apart, and follows the map count.
{
  const wave = (x, y) => [128 + 120 * Math.sin(x / 19), 128 + 120 * Math.sin(y / 23), 128 + 120 * Math.sin((x + y) / 31)];
  const flat = (x, y) => (x >> 4) + (y >> 4) & 1 ? [250, 250, 250] : [30, 90, 200];
  const kind = f => classify(square(f), square(f), N, N);
  assert.equal(kind(wave), 'photo');
  assert.equal(kind(flat), 'pixel');
  // A drawing: flat areas, plus a few blended edge pixels in many shades.
  assert.equal(kind((x, y) => x === 64 ? [y, y, y] : flat(x, y)), 'art');
  // Shaded like anime: soft gradients in many colors, split by dark outlines. The same without outlines but with grain is a photo.
  const soft = (x, y) => [120 + x, 90 + y / 2 + x / 4, 200 - y], grain = (x, y) => (x * 7919 + y * 104729) % 31 - 15;
  assert.equal(kind((x, y) => x % 24 < 2 || y % 24 < 2 ? [25, 20, 30] : soft(x, y)), 'art');
  assert.equal(kind((x, y) => soft(x, y).map(v => v + grain(x, y))), 'photo');

  const big = (f, m, k) => { const s = N * m * k, a = new Uint8ClampedArray(s * s * 4); for (let p = 0; p < s * s; p++) a.set([...f((p % s) / s, (p / s | 0) / s), 255], p * 4); return a; };
  const fit = (f, m, k, kind) => tune(big(f, m, k), k, N * m, N * m, COLORS, { kind, stairs: false, shrink: 4 / m }).knobs;
  const sky = (x, y) => [40 + 200 * y, 90 + 90 * x, 200 - 120 * y];
  assert.ok(fit(sky, 4, 1, 'photo').dither > fit(sky, 1, 4, 'photo').dither); // seen from afar, mixed blocks blend
  const thin = (x, y) => (x * 24 % 1) < 0.05 ? [20, 20, 20] : [240, 200, 80]; // lines of 0.27 blocks on one map
  assert.ok(fit(thin, 1, 4, 'art').lines > 0.5);
  assert.equal(fit(thin, 4, 1, 'art').lines, 0);
  const gray = fit((x, y) => Array(3).fill(60 + 120 * x), 1, 1, 'photo');
  assert.equal(gray.saturation, 0);
  for (const v of Object.values(fit(() => [0, 0, 0], 1, 1, 'photo'))) assert.ok(Number.isFinite(v));
  // Stairs for shading they can show; flat when large even areas could not climb under the cap.
  const easy = COLORS.filter(c => c.tier === 1), style = (f, cap) => tuneStyle(big(f, 1, 1), 1, N, N, easy, { kind: 'photo', shrink: 1, caps: [cap] }).stairs;
  assert.equal(style((x, y) => { const l = 0.5 + 0.4 * Math.sin(y * 40) * Math.cos(x * 9); return [230 * l, 180 * l, 150 * l]; }, 32), true);
  assert.equal(style((x, y) => x < 0.5 ? [102, 153, 216] : [89, 47, 24], 8), false);
  // The height stops where more does not help: 30 rows up and 30 rows down need about 30 layers, not 200.
  const bands = tune(big((x, y) => (y * N / 30 | 0) % 2 ? [17, 17, 17] : [209, 177, 161], 1, 1), 1, N, N, easy, { kind: 'pixel', stairs: true, shrink: 1, caps: [8, 16, 32, 64, 128, 200] });
  assert.equal(bands.layers, 32);
  assert.ok(viewDistance(8, 8) > viewDistance(1, 1));
}

// Merging specks keeps a small iris whose hue stands out, and still removes a speck of nearly the same color.
{
  const by = k => COLORS.find(c => c.key === k), pool = ['t_white', 'light_gray', 'light_blue'].map(by), tone = 1;
  const at = (x, y) => y === 60 && x > 59 && x < 62 ? 2 : 0, r = convert(square((x, y) => shade(pool[at(x, y)].rgb, tone)), 1, N, N, pool, { ...opts, despeckle: 3 });
  assert.equal(r.color[60 * N + 60], 2);
}

// A mouth on a face that must step down from HIGH to NORMAL steps down too, instead of vanishing.
{
  const skin = COLORS.find(c => c.key === 't_white').rgb, mouth = (x, y) => y === 80 && x > 50 && x < 70;
  const r = convert(square((x, y) => mouth(x, y) ? shade(skin, 1) : skin), 1, N, N, COLORS, { ...opts, stairs: true, layers: 16 });
  assert.equal(r.tone[70 * N + 60], 1);
  assert.equal(r.tone[80 * N + 60], 0);
}

// Light colors match lightmap.fsh evaluated with the game's own constants.
const near = (a, b) => a.forEach((v, i) => assert.ok(Math.abs(v - b[i]) < 0.006, `${a} vs ${b}`));
near(light('day').map, [1, 1, 1]);
near(light('torch').map, [0.95, 0.88, 0.74]);
near(light('night').map, [0.28, 0.28, 0.5]);
near(light('night', true).map, [1, 0.959, 0.952]); // level 210/16 = 13.125
near(light('night', true).wall, [0.28, 0.28, 0.5]);

// Seen straight on at one screen pixel per map pixel, the wall view is the map itself. Turned, it never blends.
{
  const px = Uint32Array.from({ length: N * N }, (_, i) => i + 1), src = { w: N, h: N, px }, view = { w: N, h: N, focal: N * 2 };
  const at = cam => { const out = new Uint32Array(N * N); project(out, view, src, { cols: 1, rows: 1, z: 0 }, cam); return out; };
  assert.deepEqual(at({ eye: 2, yaw: 0, pitch: 0 }), px);
  const turned = at({ eye: 3, yaw: 40, pitch: 10 });
  assert.ok(turned.some(v => v) && turned.every(v => v <= N * N));
}

assert.deepEqual(mapOrigin(300, 500), { x: 192, z: 447 });
assert.deepEqual(mapOrigin(-64, -65), { x: -64, z: -193 });

// Compare with colors dumped from the game, when a dump is given: node test.mjs dump.txt
const dump = process.argv[2];
if (dump && existsSync(dump)) {
  const hex = {}, block = {};
  for (const l of readFileSync(dump, 'utf8').split('\n')) {
    const f = l.split('\t');
    if (f[0] === 'C') hex[f[1]] = f[3];
    if (f[0] === 'K') block[f[1].match(/minecraft:(\w+)/)[1]] = hex[f[3]];
  }
  for (const c of COLORS) for (const [id] of c.blocks) assert.equal(block[id], c.hex, id);
  for (const c of COLORS) for (const [id] of c.blocks) if (id.endsWith('_wool')) assert.equal(block[id.replace('_wool', '_carpet')], c.hex);
  console.log('game colors ok');
}
console.log('ok');
