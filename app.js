import { COLORS, shade } from './lib/palette.js';
import { MAP, convert, heights, mapOrigin } from './lib/convert.js?v=12';
import { VIEW, classify, tune, tuneStyle, viewDistance } from './lib/auto.js?v=12';
import { build, structureNbt, gzip, needsFloor, FILLER } from './lib/schematic.js?v=12';
import { loadTextures, face } from './lib/textures.js';
import { light } from './lib/light.js?v=12';
import { project } from './lib/project.js?v=12';

const $ = id => document.getElementById(id);
const PRESETS = {
  art: { maxColors: 20, lines: 0.6, sharpen: 0.4, dither: 0, despeckle: 3, saturation: 1.1, contrast: 1.05, brightness: 0 },
  photo: { maxColors: 28, lines: 0, sharpen: 0.6, dither: 0.45, despeckle: 0, saturation: 1.15, contrast: 1.1, brightness: 0 },
  pixel: { maxColors: 16, lines: 0, sharpen: 0, dither: 0, despeckle: 0, saturation: 1, contrast: 1, brightness: 0 },
};
const KNOBS = Object.keys(PRESETS.art);
const FILLER_HEX = '#707070';
const dim = { cols: 1, rows: 1, w: MAP, h: MAP }; // maps, then blocks

const state = { img: null, cx: 0.5, cy: 0.5, removed: new Set(), choice: {}, focus: null, result: null, auto: true, tune: false, stairs: false }; // auto: knobs follow the map count; tune: fit them on the next draw
const radio = name => document.querySelector(`input[name=${name}]:checked`).value;
const canvas = (w, h = w) => Object.assign(document.createElement('canvas'), { width: w, height: h });
const hexOf = i => '#' + COLORS[i].hex;
const fmt = n => n.toLocaleString('ko-KR');

/* Picture and crop */
function say(id, text, error = false) { $(id).textContent = text; $(id).classList.toggle('error', error); }

async function load(src, revoke) {
  const img = new Image();
  img.src = src;
  try { await img.decode(); } catch { say('message', '이 파일은 그림으로 열 수 없어요. PNG나 JPG로 바꿔서 다시 골라 주세요.', true); return false; }
  finally { if (revoke) URL.revokeObjectURL(src); }
  Object.assign(state, { img, cx: 0.5, cy: 0.5 });
  fillCrop();
  say('message', '끌어서 자리를 맞추세요. 한 장으로 만들 땐 얼굴처럼 중요한 부분만 크게 담으면 또렷해요.');
  autoFit();
  return true;
}
const loadFile = f => f && load(URL.createObjectURL(f), true).then(ok => { if (ok) $('name').value = f.name.replace(/\.[^.]*$/, '').slice(0, 40) || '맵아트'; });

// Zoom 0 shows the whole picture; each step up to 100 enlarges it, 8 times at most.
const fits = () => [dim.w / state.img.naturalWidth, dim.h / state.img.naturalHeight];
const scale = () => { // blocks per source pixel
  const s = Math.min(...fits()) * 8 ** ($('zoom').value / 100), full = Math.max(...fits());
  return s < full && s > full * (1 - SLIVER / Math.max(dim.w, dim.h)) ? full * 1.0001 : s;
};
// Gaps thinner than this many blocks are an accident. They would show as a line of background color.
const SLIVER = 2;
/** Left or top edge of the picture in blocks, for its center c, size and the frame it sits in. */
const edge = (c, size, frame) => {
  const at = frame / 2 - c * size, gap = frame - at - size;
  if (size < frame) return at;
  return at > 0 && at < SLIVER ? 0 : gap > 0 && gap < SLIVER ? frame - size : at;
};
function fillCrop() { const f = fits(); $('zoom').value = 100 * Math.log(Math.max(...f) / Math.min(...f) * 1.0001) / Math.log(8); }
function drawCrop(ctx, k, smooth) { // k: canvas pixels per block
  const { img, cx, cy } = state, w = img.naturalWidth * scale(), h = img.naturalHeight * scale();
  ctx.fillStyle = $('bg').value;
  ctx.fillRect(0, 0, dim.w * k, dim.h * k);
  ctx.imageSmoothingEnabled = smooth;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, edge(cx, w, dim.w) * k, edge(cy, h, dim.h) * k, w * k, h * k);
}
/** The visible part at its own resolution, to tell pixel art. Large ones give 3x3 patches. */
function closeUp() {
  const { img, cx, cy } = state, iw = img.naturalWidth, ih = img.naturalHeight, s = scale();
  const cuts = (size, c, blocks) => {
    const from = Math.floor(Math.max(0, c * size - blocks / 2 / s)), len = Math.max(1, Math.ceil(Math.min(size, c * size + blocks / 2 / s)) - from);
    return len <= 768 ? [[from, len]] : [0, 1, 2].map(i => [from + Math.round((len - 256) * i / 2), 256]);
  };
  const xs = cuts(iw, cx, dim.w), ys = cuts(ih, cy, dim.h), W = xs.length * xs[0][1], H = ys.length * ys[0][1];
  const ctx = canvas(W, H).getContext('2d', { willReadFrequently: true });
  ctx.fillStyle = $('bg').value; ctx.fillRect(0, 0, W, H);
  xs.forEach(([x, w], i) => ys.forEach(([y, h], j) => {
    ctx.save(); ctx.beginPath(); ctx.rect(i * w, j * h, w, h); ctx.clip();
    ctx.drawImage(img, i * w - x, j * h - y, iw, ih);
    ctx.restore();
  }));
  return ctx.getImageData(0, 0, W, H).data;
}
function showCrop(smooth) {
  const c = $('crop'), k = 688 / Math.max(dim.w, dim.h);
  c.width = dim.w * k; c.height = dim.h * k;
  const ctx = c.getContext('2d');
  drawCrop(ctx, k, smooth);
  ctx.fillStyle = '#ffffffb0';
  for (let i = 1; i < dim.cols; i++) ctx.fillRect(i * MAP * k - 1, 0, 2, c.height);
  for (let i = 1; i < dim.rows; i++) ctx.fillRect(0, i * MAP * k - 1, c.width, 2);
}
function pan(dx, dy) { // in blocks
  state.cx = Math.min(1, Math.max(0, state.cx - dx / scale() / state.img.naturalWidth));
  state.cy = Math.min(1, Math.max(0, state.cy - dy / scale() / state.img.naturalHeight));
  refresh();
}

/* Conversion */
const blockOf = i => {
  const c = COLORS[i];
  let [id, name, how] = c.blocks.find(b => b[0] === state.choice[c.key]) ?? c.blocks[0];
  if ($('carpet').checked && id.endsWith('_wool')) { id = id.replace('_wool', '_carpet'); name = name.replace('양털', '양탄자'); }
  return { id, name, how };
};

/** Heights worth trying, within the build limit above the chosen Y. */
function capChoices() {
  const y = $('py').valueAsNumber, room = Math.max(3, Math.min(384, Number.isFinite(y) ? 320 - y : 384));
  return [...[16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 256].filter(c => c < room), room];
}

function compute() {
  const { w, h } = dim, fit = state.tune;
  state.tune = false;
  if (fit) {
    const s = VIEW / Math.min(w, h), W = Math.round(w * s), H = Math.round(h * s), view = canvas(W, H).getContext('2d', { willReadFrequently: true });
    drawCrop(view, s, true);
    document.querySelector(`input[name=preset][value=${classify(closeUp(), view.getImageData(0, 0, W, H).data, W, H)}]`).checked = true;
  }
  const smooth = radio('preset') !== 'pixel';
  showCrop(smooth);
  const k = Math.max(1, Math.min(4, Math.floor(Math.sqrt(2 ** 22 / (w * h))))); // source samples per block, per axis
  const src = canvas(w * k, h * k), ctx = src.getContext('2d', { willReadFrequently: true });
  drawCrop(ctx, k, smooth);
  const pool = COLORS.map((c, i) => ({ ...c, i })).filter(c => c.tier <= +radio('tier') && !state.removed.has(c.key));
  const style = radio('style'), cap = $('maxHeight').valueAsNumber;
  // Carpets stand on a floor block, which takes one layer of the height the user set.
  const floorLayer = +pool.some(c => needsFloor(blockOf(c.i).id)), autoCap = $('autoHeight').checked;
  let layers = cap > 0 ? Math.min(384, Math.max(3, Math.floor(cap))) - floorLayer : 0;
  const px = ctx.getImageData(0, 0, w * k, h * k).data;
  if (style !== 'auto') state.stairs = style === 'stairs';
  if (fit) {
    const o = { kind: radio('preset'), stairs: state.stairs, shrink: 1 / scale(), caps: autoCap ? capChoices().map(c => c - floorLayer) : [layers] }, best = (style === 'auto' ? tuneStyle : tune)(px, k, w, h, pool, o);
    state.stairs = best.stairs;
    if (autoCap && best.stairs) $('maxHeight').value = (layers = best.layers) + floorLayer;
    setKnobs(best.knobs);
  }
  const { stairs } = state;
  $('capRow').hidden = style === 'flat' || autoCap && !stairs;
  const opts = Object.fromEntries(KNOBS.map(o => [o, +$(o).value]));
  const { color, tone } = convert(px, k, w, h, pool, { ...opts, stairs, layers });
  for (let p = 0; p < color.length; p++) color[p] = pool[color[p]].i;
  const names = COLORS.map((_, i) => blockOf(i)), tally = new Uint32Array(COLORS.length);
  for (const c of color) tally[c]++;
  const counts = new Map([...tally].map((n, i) => [i, n]).filter(([, n]) => n));
  const floor = [...counts].reduce((s, [i, n]) => s + (needsFloor(names[i].id) ? n : 0), 0);
  const H = heights(tone, w, h), base = floor ? 1 : 0;
  const shades = COLORS.map(c => [0, 1, 2].map(t => shade(c.rgb, t)));
  const small = paint(p => shades[color[p]][tone[p]]);
  if (state.focus !== null && !counts.has(state.focus)) state.focus = null;
  state.result = { color, H, base, high: H.reduce((m, v) => Math.max(m, v), 0) + base + 1, names, counts, small, src, filler: w + floor, poolSize: pool.length };
  if (fit) say('tuned', fitNote(opts, counts.size));
}
/** One pixel per block. */
function paint(rgbAt) {
  const c = canvas(dim.w, dim.h), ctx = c.getContext('2d'), d = ctx.createImageData(dim.w, dim.h);
  for (let p = 0, o = 0; p < dim.w * dim.h; p++) { const v = rgbAt(p); d.data[o++] = v[0]; d.data[o++] = v[1]; d.data[o++] = v[2]; d.data[o++] = 255; }
  ctx.putImageData(d, 0, 0);
  return c;
}

let queued = 0;
function refresh() {
  if (!state.img || queued) return;
  const run = () => { queued = 0; compute(); drawView(); listMaterials(); showOrigin(); };
  queued = requestAnimationFrame(state.tune ? () => setTimeout(run) : run); // fitting takes a while: let the note show first
}

/* Automatic fit */
function autoFit() {
  if (!state.img) return;
  state.auto = state.tune = true;
  say('tuned', '그림을 살펴보고 맞추는 중이에요…');
  refresh();
}
function byHand() {
  state.auto = state.tune = false;
  say('tuned', '직접 고른 값이에요. 지도 장수를 바꿔도 그대로 둬요.');
}
function fitNote(o, kinds) {
  const kind = { art: '그림·캐릭터로', photo: '사진으로', pixel: '픽셀·로고로' }[radio('preset')];
  const why = [o.lines >= 0.3 && '얇은 선을 살렸어요', o.dither >= 0.25 && '색을 섞어 찍어 부드럽게 했어요',
    radio('style') === 'auto' && (state.stairs ? '계단식이 원본에 더 가까워서 골랐어요' : '높이 쌓는 수고에 비해 나아지는 게 적어서 평평하게 골랐어요'),
    state.stairs && $('autoHeight').checked && `높이는 ${$('maxHeight').value}칸으로 맞췄어요`].filter(Boolean);
  return `${kind} 보고 ${dim.cols}×${dim.rows}장에 맞췄어요. 블록은 ${kinds}종이에요.${why.map(t => ` ${t}.`).join('')}`;
}

/* Wall view: one block is B px, the camera uses the default 70 degree field of view */
const B = 128, look = { yaw: 0, pitch: 0 };
const DEPTH = 26;
const WALLS = { oak: ['oak_planks', '#a2824e'], brick: ['stone_bricks', '#7a7a7a'], white: ['white_concrete', '#cfd5d6'] };
// shade: the game's brightness for that direction: up 1, south 0.8, sides 0.6, down 0.5.
function surface(el, tile, w, h, shade, transform) {
  el.width = w * 16; el.height = h * 16;
  const ctx = el.getContext('2d'), lit = light($('light').value).wall.map(v => Math.round(v * shade * 255));
  ctx.fillStyle = ctx.createPattern(tile, 'repeat');
  ctx.fillRect(0, 0, el.width, el.height);
  ctx.globalCompositeOperation = 'multiply'; ctx.fillStyle = `rgb(${lit})`;
  ctx.fillRect(0, 0, el.width, el.height);
  Object.assign(el.style, { width: w * B + 'px', height: h * B + 'px', transform });
}
// The frame of a hung map: a one-pixel-deep birch rim whose front the map covers.
const RIM = [...document.querySelectorAll('.rim')];
function drawRoom() {
  const { cols, rows } = dim, w = 32 + cols % 2, h = Math.max(4, rows + 2), d = DEPTH; // the picture sits on whole blocks
  const x = -w * B / 2, top = -(h - 1 - rows / 2) * B; // one block above the floor
  const wood = face('spruce_planks', 'top', '#725430'), birch = face('birch_planks', 'top', '#c0af79');
  const [id, hex] = WALLS[$('wallType').value];
  surface($('wallface'), face(id, 'side', hex), w, h, 0.8, `translate3d(${x}px, ${top}px, 0)`);
  surface($('floor'), wood, w, d, 1, `translate3d(${x}px, ${top + h * B}px, 0) rotateX(-90deg) scaleY(-1)`);
  surface($('ceiling'), wood, w, d, 0.5, `translate3d(${x}px, ${top}px, 0) rotateX(-90deg) scaleY(-1)`);
  RIM.forEach((el, i) => {
    const [long, off] = i % 2 ? [rows, cols] : [cols, rows];
    surface(el, birch, long, 1 / 16, [1, 0.6, 0.5, 0.6][i], `rotateZ(${i * 90}deg) translate3d(${-long * B / 2}px, ${-off * B / 2}px, 0) rotateX(-90deg) scaleY(-1)`);
  });
}
function drawCamera() {
  const room = $('room'), P = (room.clientHeight || 600) / 2 / Math.tan(35 * Math.PI / 180), dist = +$('distance').value;
  room.style.perspective = P + 'px';
  $('world').style.transform = `translateZ(${P - dist * B}px) rotateX(${look.pitch}deg) rotateY(${look.yaw}deg)`;
  $('distOut').textContent = dist + '블록';
  if (!state.result) return;
  const c = $('map'), dpr = devicePixelRatio || 1, w = c.width = Math.round(room.clientWidth * dpr), h = c.height = Math.round(room.clientHeight * dpr);
  if (!w || !h) return;
  const ctx = c.getContext('2d'), img = ctx.createImageData(w, h);
  // The map floats a hair above the frame, 1.01/128 of a block, as in the game.
  project(new Uint32Array(img.data.buffer), { w, h, focal: P * dpr }, mapPixels(), { ...dim, z: 1 / 16 + 1.01 / 128 }, { eye: dist, ...look });
  ctx.putImageData(img, 0, 0);
}
/** The hung picture under the chosen light, one 32-bit value per pixel. */
let lit = {};
function mapPixels() {
  const from = $('original').checked ? state.result.src : state.result.small, key = $('light').value + $('glow').checked;
  if (lit.from === from && lit.key === key) return lit;
  const tint = light($('light').value, $('glow').checked).map, { width: w, height: h } = from;
  const { data } = from.getContext('2d').getImageData(0, 0, w, h);
  for (let i = 0; i < data.length; i += 4) for (let ch = 0; ch < 3; ch++) data[i + ch] = Math.round(data[i + ch] * tint[ch]);
  return lit = { from, key, w, h, px: new Uint32Array(data.buffer) };
}

/** Block tops of the picture, each drawn d x d px. Small sizes are filtered down. */
function blockTiles(d) {
  const { names, counts } = state.result, tiles = [];
  for (const i of counts.keys()) {
    const t = canvas(d), c = t.getContext('2d');
    c.fillStyle = '#20301a'; c.fillRect(0, 0, d, d); // shows through leaves
    c.imageSmoothingEnabled = d < 16; c.imageSmoothingQuality = 'high';
    c.drawImage(face(names[i].id, 'top', hexOf(i)), 0, 0, d, d);
    tiles[i] = t;
  }
  return tiles;
}

/* Built view: 2:1 dimetric, one pre-drawn sprite per block */
const RISE = 1.2247; // block height over half its on-screen width, for a 30 degree view
const cam = { zoom: 1, x: 0, y: 0 };
let isoGeom = null;
function sprite(id, hex, u) {
  const tall = id.endsWith('_carpet') ? 1 / 16 : 1, s = Math.max(4, Math.ceil(u)), v = s * RISE * tall;
  const c = canvas(2 * s, Math.ceil(s + v)), ctx = c.getContext('2d');
  ctx.imageSmoothingEnabled = s < 16; ctx.imageSmoothingQuality = 'high';
  const side = (img, m, light, h) => {
    ctx.setTransform(...m.map((k, i) => i < 4 ? k / 16 : k));
    ctx.drawImage(img, 0, 16 - 16 * h, 16, 16 * h, 0, 0, 16, 16);
    if (light < 1) { ctx.globalCompositeOperation = 'source-atop'; ctx.fillStyle = `rgba(0,0,0,${1 - light})`; ctx.fillRect(0, 0, 16, 16); ctx.globalCompositeOperation = 'source-over'; }
  };
  const flank = face(id, 'side', hex);
  side(flank, [s, s / 2, 0, v, 0, s / 2], 0.8, tall);
  side(flank, [s, -s / 2, 0, v, s, s], 0.6, tall);
  side(face(id, 'top', hex), [s, s / 2, -s, s / 2, s, 0], 1, 1);
  return { c, w: 2 * u, h: c.height * u / s, up: u * RISE * tall };
}
function isoRows(from, to) {
  const { ctx, u, n, ox, oy, w, h, get } = isoGeom, { color, names, H, base } = state.result;
  const put = (id, hex, x, y, z) => {
    const s = get(id, hex), X = ox + (x - z - n) * u, Y = oy + (x + z) * u / 2 - y * u * RISE - s.up;
    if (X < w && Y < h && X + s.w > 0 && Y + s.h > 0) ctx.drawImage(s.c, X, Y, s.w + 0.5, s.h + 0.5); // overlap hides seams
  };
  for (let z = Math.ceil(from / n) * n; z < to; z += n) for (let x = 0; x < dim.w; x += n) {
    const i = z ? color[(z - 1) * dim.w + x] : -1, id = z ? names[i].id : FILLER, y = H[z * dim.w + x] + base;
    if (needsFloor(id)) put(FILLER, FILLER_HEX, x, y - 1, z);
    put(id, z ? hexOf(i) : FILLER_HEX, x, y, z);
  }
}
const rowLabel = n => { $('rowOut').textContent = `${n}/${dim.h + 1}줄`; };
function drawIso() {
  const c = $('iso'), dpr = devicePixelRatio || 1, high = state.result.high * RISE, { w, h } = dim;
  c.width = c.clientWidth * dpr; c.height = c.clientHeight * dpr;
  const u = Math.min(c.width / (w + h + 14), (c.height - 90 * dpr) / ((w + h) / 2 + 4 + high)) * cam.zoom, sprites = new Map();
  const n = Math.max(1, Math.ceil(1.2 / u)); // when blocks are tiny on screen, one sprite stands for n x n of them
  isoGeom = {
    ctx: c.getContext('2d'), u, n, w: c.width, h: c.height,
    ox: c.width / 2 + ((h - w) / 2 + cam.x) * u, oy: 35 * dpr + c.height / 2 - ((w + h) / 4 - high / 2 + cam.y) * u,
    get: (id, hex) => sprites.get(id) ?? sprites.set(id, sprite(id, hex, u * n)).get(id),
  };
  isoGeom.ctx.imageSmoothingEnabled = u < 16;
  isoRows(0, +$('rows').value);
  rowLabel($('rows').value);
}
let playing = 0;
function stop() { cancelAnimationFrame(playing); playing = 0; $('play').textContent = '깔기 재생'; }
function play() {
  if (playing) return stop();
  const all = dim.h + 1;
  $('rows').value = 0; drawIso(); $('play').textContent = '멈추기';
  const t0 = performance.now(), step = now => {
    const done = +$('rows').value, next = Math.min(all, Math.max(done, Math.floor((now - t0) / 6000 * all)));
    isoRows(done, next); $('rows').value = next; rowLabel(next);
    if (next < all) playing = requestAnimationFrame(step); else stop();
  };
  playing = requestAnimationFrame(step);
}

/* The picture as the map records it: one flat color per block. Textures are optional. x, y: block at the center */
const plan = { zoom: 1, x: MAP / 2, y: MAP / 2 };
let planGeom = null;
function drawPlan() {
  const c = $('planCanvas'), dpr = devicePixelRatio || 1, { color } = state.result, W = dim.w, H = dim.h, top = 68 * dpr, pad = 12 * dpr;
  const w = c.width = Math.round(c.clientWidth * dpr), h = c.height = Math.round(c.clientHeight * dpr);
  // Whole device pixels per block; from 16 up only multiples of 16, so texture pixels stay square.
  const want = Math.min((w - 2 * pad) / W, (h - top - pad) / H) * plan.zoom;
  const d = want < 4 ? want : want < 16 ? Math.floor(want) : Math.round(want / 16) * 16;
  const hx = w / 2 / d, hy = (h - top - pad) / 2 / d, hold = (v, half, n) => half * 2 >= n ? n / 2 : Math.max(half, Math.min(n - half, v));
  plan.x = hold(plan.x, hx, W); plan.y = hold(plan.y, hy, H);
  const ox = Math.round(w / 2 - plan.x * d), oy = Math.round(top + (h - top - pad) / 2 - plan.y * d);
  planGeom = { d, ox, oy, dpr };
  const ctx = c.getContext('2d'), faded = i => state.focus !== null && i !== state.focus;
  if (!$('texture').checked || d < 4) { // textures need at least 4 px per block
    ctx.imageSmoothingEnabled = d < 1; ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(state.focus === null ? state.result.small : focused(), ox, oy, W * d, H * d);
  } else {
    const tiles = blockTiles(d);
    const x0 = Math.max(0, Math.floor(-ox / d)), x1 = Math.min(W, Math.ceil((w - ox) / d));
    const y0 = Math.max(0, Math.floor(-oy / d)), y1 = Math.min(H, Math.ceil((h - oy) / d));
    ctx.fillStyle = '#14161fd9';
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
      const i = color[y * W + x];
      ctx.drawImage(tiles[i], ox + x * d, oy + y * d);
      if (faded(i)) ctx.fillRect(ox + x * d, oy + y * d, d, d);
    }
  }
  if (!$('grid').checked) return;
  // Lines per block, per chunk, per map. The first two appear only when there is room.
  for (const [every, style, thick] of [[1, '#0004', 1], [16, '#fff9', 1], [MAP, '#fff', 2 * dpr]]) {
    if (every < MAP && every * d < 16 * dpr * (every > 1 ? 3 : 1)) continue;
    ctx.fillStyle = style;
    for (let i = 0; i <= W; i += every) ctx.fillRect(Math.round(ox + i * d - thick / 2), oy, thick, H * d);
    for (let i = 0; i <= H; i += every) ctx.fillRect(ox, Math.round(oy + i * d - thick / 2), W * d, thick);
  }
}
function focused() {
  const { small, color } = state.result, { data } = small.getContext('2d').getImageData(0, 0, dim.w, dim.h);
  return paint(p => { const f = color[p] === state.focus ? 1 : 0.15; return [data[p * 4] * f, data[p * 4 + 1] * f, data[p * 4 + 2] * f]; });
}
function planCell(e) {
  const { d, ox, oy, dpr } = planGeom;
  return [(e.offsetX * dpr - ox) / d, (e.offsetY * dpr - oy) / d];
}
function hover(e) {
  if (!planGeom) return;
  const [x, y] = planCell(e).map(Math.floor);
  if (x < 0 || y < 0 || x >= dim.w || y >= dim.h) return;
  const { color, names, H } = state.result, h = H[(y + 1) * dim.w + x];
  $('hover').textContent = `${names[color[y * dim.w + x]].name}, 왼쪽에서 ${x + 1}칸, 위에서 ${y + 1}칸${state.stairs ? `, 높이 ${h}` : ''}`;
}
function zoomPlan(z, e) {
  const at = e && planCell(e);
  plan.zoom = Math.max(1, Math.min(+$('planZoom').max, z)); $('planZoom').value = plan.zoom;
  drawPlan();
  if (!at) return;
  const now = planCell(e); // keep the block under the cursor in place
  plan.x += at[0] - now[0]; plan.y += at[1] - now[1];
  drawPlan();
}

const view = () => document.querySelector('[role=tab][aria-selected=true]').getAttribute('aria-controls');
function drawView() { if (!state.result) return; stop(); ({ wall: drawCamera, site: drawIso, plan: drawPlan })[view()](); }

/* Materials */
const stacks = n => n < 64 ? '' : `${Math.floor(n / 64)}세트${n % 64 ? ` ${n % 64}개` : ''}`;
function rowsOf() {
  const { counts, names, filler } = state.result;
  const list = [...counts].sort((a, b) => b[1] - a[1]).map(([i, n]) => ({ i, n, ...names[i] }));
  // The helper row and carpet floor share cobblestone with the picture itself.
  const same = list.find(r => r.id === FILLER);
  if (same) same.n += filler; else list.push({ i: null, n: filler, id: FILLER, name: '조약돌', how: '도우미 줄과 받침' });
  return list;
}
function listMaterials() {
  const { high, counts } = state.result, list = rowsOf();
  const total = list.reduce((s, r) => s + r.n, 0);
  $('summary').textContent = `블록 ${counts.size}종으로 그렸고, 도우미 줄까지 모두 ${fmt(total)}개예요. 높이는 ${high}칸이에요.`;
  $('materials').replaceChildren(...list.map(r => {
    const li = document.createElement('li'), c = r.i === null ? null : COLORS[r.i];
    const sw = Object.assign(document.createElement('button'), { className: 'swatch', title: '도안에서 이 블록만 보기' });
    sw.style.backgroundImage = `url(${face(r.id, 'top', c ? hexOf(r.i) : FILLER_HEX).toDataURL()})`;
    sw.setAttribute('aria-label', `${r.name} 위치 보기`);
    sw.setAttribute('aria-pressed', c !== null && state.focus === r.i);
    sw.disabled = !c;
    sw.onclick = () => { state.focus = state.focus === r.i ? null : r.i; select('plan'); listMaterials(); };
    const name = document.createElement('div');
    if (c && c.blocks.length > 1) {
      const s = document.createElement('select');
      s.setAttribute('aria-label', `${r.name} 대신 쓸 블록`);
      const carpet = r.id.endsWith('_carpet');
      for (const [id, n] of c.blocks) s.add(new Option(carpet && id.endsWith('_wool') ? n.replace('양털', '양탄자') : n, id, false, id === r.id.replace('_carpet', '_wool')));
      s.onchange = () => { state.choice[c.key] = s.value; refresh(); };
      name.append(s);
    } else name.append(r.name);
    name.append(Object.assign(document.createElement('small'), { textContent: r.how }));
    const count = Object.assign(document.createElement('div'), { className: 'count', textContent: `${fmt(r.n)}개` });
    count.append(Object.assign(document.createElement('small'), { textContent: stacks(r.n) }));
    li.append(sw, name, count);
    if (c && state.result.poolSize > 2) {
      const x = Object.assign(document.createElement('button'), { className: 'drop', textContent: '빼기' });
      x.setAttribute('aria-label', `${r.name} 빼기`);
      x.onclick = () => { state.removed.add(c.key); refresh(); };
      li.append(x);
    }
    return li;
  }));
  const back = COLORS.map((c, i) => [c, i]).filter(([c]) => state.removed.has(c.key)).map(([c, i]) => {
    const b = Object.assign(document.createElement('button'), { textContent: `${blockOf(i).name} 다시 넣기` });
    b.onclick = () => { state.removed.delete(c.key); refresh(); };
    return b;
  });
  $('removed').replaceChildren(...back);
}

/* Saving */
const fileName = () => $('name').value.trim().replace(/[\\/:*?"<>|\x00-\x1f]/g, '_') || '맵아트';
function download(blob, name) {
  const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: name });
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
  say('saved', `${name} 파일을 저장했어요.`);
}
function showOrigin() {
  const [x, y, z] = ['px', 'py', 'pz'].map(id => $(id).valueAsNumber);
  if (![x, y, z].every(Number.isFinite)) return $('origin').replaceChildren('맵 아트를 깔 곳의 좌표를 넣어 주세요.');
  const o = mapOrigin(x, z), base = state.result?.base ?? 0, top = y - base + (state.result?.high ?? 1);
  $('origin').replaceChildren(
    Object.assign(document.createElement('b'), { textContent: `${o.x}, ${y - base}, ${o.z}` }),
    `배치 기준에 X, Y, Z 순서로 넣으세요. 지도에 찍히는 곳은 X ${o.x}부터 ${o.x + dim.w - 1}, Z ${o.z + 1}부터 ${o.z + dim.h}까지예요. 완성한 지도는 이 구역 밖에 거세요. 안에 걸면 그림 위에 초록색 액자 표식이 찍혀요.`
    + (dim.cols * dim.rows > 1 ? ' 넣은 좌표가 왼쪽 위 지도예요. 빈 지도는 칸마다 하나씩 그 안에서 펴세요.' : '')
    + (top > 320 ? ` 맨 위 높이(Y ${top - 1})가 건축 한계(Y 319)를 넘어요. 깔 높이 Y나 최대 높이를 낮추세요.` : ''));
}

/* Events */
function select(id) {
  for (const t of document.querySelectorAll('[role=tab]')) {
    const on = t.getAttribute('aria-controls') === id;
    t.setAttribute('aria-selected', on); t.tabIndex = on ? 0 : -1; $(t.getAttribute('aria-controls')).hidden = !on;
  }
  drawView();
}
function drag(el, move) {
  el.addEventListener('pointerdown', e => { el.setPointerCapture(e.pointerId); });
  el.addEventListener('pointermove', e => { if (el.hasPointerCapture(e.pointerId)) move(e.movementX, e.movementY); });
}
function labelKnobs() { for (const k of KNOBS) $(k).parentElement.querySelector('output').textContent = k === 'maxColors' ? `최대 ${$(k).value}종` : $(k).value; }
function setKnobs(values) { for (const [k, v] of Object.entries(values)) $(k).value = v; labelKnobs(); }

const tabs = [...document.querySelectorAll('[role=tab]')];
tabs.forEach((t, i) => {
  t.onclick = () => select(t.getAttribute('aria-controls'));
  t.onkeydown = e => {
    const d = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
    if (d) { const n = tabs[(i + d + tabs.length) % tabs.length]; n.click(); n.focus(); }
  };
});
$('file').onchange = e => { loadFile(e.target.files[0]); e.target.value = ''; };
addEventListener('paste', e => loadFile([...e.clipboardData.files].find(f => f.type.startsWith('image/'))));
addEventListener('dragover', e => { e.preventDefault(); document.body.classList.add('drag'); });
addEventListener('dragleave', e => { if (!e.relatedTarget) document.body.classList.remove('drag'); });
addEventListener('drop', e => { e.preventDefault(); document.body.classList.remove('drag'); loadFile(e.dataTransfer.files[0]); });
for (const b of document.querySelectorAll('[data-sample]')) b.onclick = () => {
  load(`samples/${b.dataset.sample}.svg`); $('name').value = b.dataset.sample === 'cat' ? '고양이' : '호수';
};
drag($('crop'), (x, y) => { const k = dim.w / $('crop').clientWidth; pan(x * k, y * k); });
$('crop').onkeydown = e => { const m = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key]; if (m) { e.preventDefault(); pan(...m); } };
$('crop').addEventListener('wheel', e => { e.preventDefault(); $('zoom').value = +$('zoom').value - e.deltaY / 12; refresh(); }, { passive: false });
for (const id of ['zoom', 'bg', 'carpet']) $(id).oninput = refresh;
$('maxHeight').oninput = () => { $('autoHeight').checked = false; refresh(); };
$('autoHeight').onchange = () => { if ($('autoHeight').checked) autoFit(); };
for (const id of KNOBS) $(id).oninput = () => { byHand(); labelKnobs(); refresh(); };
$('preset').onchange = () => { byHand(); setKnobs(PRESETS[radio('preset')]); refresh(); };
$('autoFit').onclick = autoFit;
$('cols').onchange = $('mapRows').onchange = () => {
  const cols = +$('cols').value, rows = +$('mapRows').value, big = Math.max(cols, rows);
  Object.assign(dim, { cols, rows, w: cols * MAP, h: rows * MAP });
  Object.assign(plan, { zoom: 1, x: dim.w / 2, y: dim.h / 2 }); Object.assign(cam, { zoom: 1, x: 0, y: 0 });
  $('planZoom').value = $('isoZoom').value = 1;
  $('planZoom').max = 12 * big; $('isoZoom').max = 20 * big;
  $('rows').max = dim.h + 1; // before the value, which the range input clamps to it
  $('rows').value = dim.h + 1;
  $('distance').value = viewDistance(cols, rows);
  if (state.img) fillCrop();
  drawRoom();
  if (state.auto) autoFit(); else refresh();
};
// Blocks, build style and height change which knobs fit best.
$('tier').onchange = $('maxHeight').onchange = () => { if (state.auto) autoFit(); else refresh(); };
$('style').onchange = () => { if (state.auto || radio('style') === 'auto') autoFit(); else refresh(); };

const clampLook = () => { look.yaw = Math.max(-55, Math.min(55, look.yaw)); look.pitch = Math.max(-25, Math.min(25, look.pitch)); };
drag($('room'), (x, y) => { look.yaw += x / 5; look.pitch -= y / 5; clampLook(); drawCamera(); });
$('room').addEventListener('wheel', e => { e.preventDefault(); $('distance').value = +$('distance').value + Math.sign(e.deltaY) * 0.5; drawCamera(); }, { passive: false });
drag($('iso'), (x, y) => { const k = (devicePixelRatio || 1) / isoGeom.u; cam.x += x * k; cam.y -= y * k; stop(); drawIso(); });
const zoomIso = z => { cam.zoom = Math.max(1, Math.min(+$('isoZoom').max, z)); if (cam.zoom === 1) cam.x = cam.y = 0; $('isoZoom').value = cam.zoom; stop(); drawIso(); };
$('iso').addEventListener('wheel', e => { e.preventDefault(); zoomIso(cam.zoom * Math.exp(-e.deltaY / 400)); }, { passive: false });
$('isoZoom').oninput = () => zoomIso(+$('isoZoom').value);
$('distance').oninput = $('glow').onchange = $('original').onchange = drawCamera;
$('light').onchange = () => { drawRoom(); drawCamera(); };
$('wallType').onchange = drawRoom;
$('play').onclick = play;
$('rows').oninput = () => { stop(); drawIso(); };
$('planZoom').oninput = () => zoomPlan(+$('planZoom').value);
$('grid').onchange = $('texture').onchange = drawPlan;
$('planCanvas').addEventListener('pointermove', hover);
drag($('planCanvas'), (x, y) => { const k = planGeom.dpr / planGeom.d; plan.x -= x * k; plan.y -= y * k; drawPlan(); });
$('planCanvas').addEventListener('wheel', e => { e.preventDefault(); zoomPlan(plan.zoom * Math.exp(-e.deltaY / 400), e); }, { passive: false });
for (const id of ['px', 'py', 'pz']) $(id).oninput = showOrigin;
$('py').onchange = () => { if (state.auto && $('autoHeight').checked) autoFit(); }; // the build limit moves
addEventListener('resize', drawView);

$('saveNbt').onclick = async () => {
  const { color, names, H } = state.result;
  download(await gzip(structureNbt(build(Array.from(color, c => names[c].id), H, dim.w, dim.h))), fileName() + '.nbt');
};
$('savePng').onclick = () => state.result.small.toBlob(b => download(b, fileName() + '.png'));
$('copyList').onclick = async () => {
  const text = rowsOf().map(r => `${r.name}: ${r.n}개${stacks(r.n) ? ` (${stacks(r.n)})` : ''}`).join('\n');
  try { await navigator.clipboard.writeText(text); say('saved', '재료 목록을 복사했어요.'); }
  catch { say('saved', '브라우저가 복사를 막았어요. 주소창에서 클립보드 권한을 허용해 주세요.', true); }
};

drawRoom();
setKnobs(PRESETS.art);
load('samples/cat.svg');
loadTextures().then(() => { drawRoom(); if (state.result) { drawView(); listMaterials(); } })
  .catch(() => { $('texNote').hidden = false; });
