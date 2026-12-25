import { COLORS, shade } from './lib/palette.js';
import { N, convert, mapOrigin } from './lib/convert.js';
import { build, structureNbt, gzip, FILLER } from './lib/schematic.js';
import { loadTextures, face } from './lib/textures.js';

const $ = id => document.getElementById(id);
const PRESETS = {
  art: { maxColors: 20, lines: 0.6, sharpen: 0.4, dither: 0, despeckle: 3, saturation: 1.1, contrast: 1.05, brightness: 0 },
  photo: { maxColors: 28, lines: 0, sharpen: 0.6, dither: 0.45, despeckle: 0, saturation: 1.15, contrast: 1.1, brightness: 0 },
  pixel: { maxColors: 16, lines: 0, sharpen: 0, dither: 0, despeckle: 0, saturation: 1, contrast: 1, brightness: 0 },
};
const KNOBS = Object.keys(PRESETS.art);
const K = 4; // source samples per map pixel, per axis
const FILLER_HEX = '#707070';

const state = { img: null, cx: 0.5, cy: 0.5, removed: new Set(), choice: {}, focus: null, result: null, showOriginal: false };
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
  const w = img.naturalWidth, h = img.naturalHeight;
  $('zoom').value = 100 * Math.log(Math.max(w, h) / Math.min(w, h)) / Math.log(8); // start with the square filled
  say('message', '끌어서 자리를 맞추세요. 얼굴처럼 중요한 부분만 크게 담으면 한 장에서도 또렷해요.');
  refresh();
  return true;
}
const loadFile = f => f && load(URL.createObjectURL(f), true).then(ok => { if (ok) $('name').value = f.name.replace(/\.[^.]*$/, '').slice(0, 40) || '맵아트'; });

function drawCrop(ctx, size, smooth) {
  const { img, cx, cy } = state, w = img.naturalWidth, h = img.naturalHeight;
  const s = size / Math.max(w, h) * 8 ** ($('zoom').value / 100);
  ctx.fillStyle = $('bg').value;
  ctx.fillRect(0, 0, size, size);
  ctx.imageSmoothingEnabled = smooth;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, size / 2 - cx * w * s, size / 2 - cy * h * s, w * s, h * s);
}
function pan(dx, dy) { // in crop widths
  const { naturalWidth: w, naturalHeight: h } = state.img, z = 8 ** ($('zoom').value / 100), m = Math.max(w, h);
  state.cx = Math.min(1, Math.max(0, state.cx - dx * m / w / z));
  state.cy = Math.min(1, Math.max(0, state.cy - dy * m / h / z));
  refresh();
}

/* Conversion */
const blockOf = i => {
  const c = COLORS[i];
  let [id, name, how] = c.blocks.find(b => b[0] === state.choice[c.key]) ?? c.blocks[0];
  if ($('carpet').checked && id.endsWith('_wool')) { id = id.replace('_wool', '_carpet'); name = name.replace('양털', '양탄자'); }
  return { id, name, how };
};

function compute() {
  const cropCtx = $('crop').getContext('2d');
  drawCrop(cropCtx, 344, radio('preset') !== 'pixel');
  const src = canvas(N * K), ctx = src.getContext('2d', { willReadFrequently: true });
  drawCrop(ctx, N * K, radio('preset') !== 'pixel');
  const pool = COLORS.map((c, i) => ({ ...c, i })).filter(c => c.tier <= +radio('tier') && !state.removed.has(c.key));
  const opts = Object.fromEntries(KNOBS.map(k => [k, +$(k).value]));
  const r = convert(ctx.getImageData(0, 0, N * K, N * K).data, K, pool, { ...opts, stairs: radio('style') === 'stairs' });
  const color = r.color.map(c => pool[c].i);
  const names = COLORS.map((_, i) => blockOf(i));
  const built = build(Array.from(color, c => names[c].id), r.tone);
  const counts = new Map();
  for (const c of color) counts.set(c, (counts.get(c) ?? 0) + 1);
  const small = canvas(N), sctx = small.getContext('2d'), out = sctx.createImageData(N, N);
  for (let p = 0; p < N * N; p++) out.data.set([...shade(COLORS[color[p]].rgb, r.tone[p]), 255], p * 4);
  sctx.putImageData(out, 0, 0);
  if (state.focus !== null && !counts.has(state.focus)) state.focus = null;
  state.result = { color, tone: r.tone, built, names, counts, small, src, filler: built.blocks.length - N * N, poolSize: pool.length };
}

let queued = 0;
function refresh() {
  if (!state.img || queued) return;
  queued = requestAnimationFrame(() => { queued = 0; compute(); drawMap(); drawView(); listMaterials(); showOrigin(); });
}

/* Wall view: one block is B px, the camera uses the default 70 degree field of view */
const B = 128, look = { yaw: 0, pitch: 0 };
const ROOM = { w: 33, h: 4, d: 14, mapRow: 2.5 };
const WALLS = { oak: ['oak_planks', '#a2824e'], brick: ['stone_bricks', '#7a7a7a'], white: ['white_concrete', '#cfd5d6'] };
function surface(el, tile, w, h, transform) {
  el.width = w * 16; el.height = h * 16;
  const ctx = el.getContext('2d');
  ctx.fillStyle = ctx.createPattern(tile, 'repeat');
  ctx.fillRect(0, 0, el.width, el.height);
  Object.assign(el.style, { width: w * B + 'px', height: h * B + 'px', transform });
}
// The frame of a hung map: a one-pixel-deep birch rim whose front the map covers.
const RIM = [...document.querySelectorAll('.rim')];
function drawRoom() {
  const { w, h, d, mapRow } = ROOM, x = -w * B / 2, top = -mapRow * B, half = B / 2;
  const wood = face('spruce_planks', 'top', '#725430'), birch = face('birch_planks', 'top', '#c0af79');
  const [id, hex] = WALLS[$('wallType').value];
  surface($('wallface'), face(id, 'side', hex), w, h, `translate3d(${x}px, ${top}px, 0)`);
  surface($('floor'), wood, w, d, `translate3d(${x}px, ${top + h * B}px, 0) rotateX(-90deg) scaleY(-1)`);
  surface($('ceiling'), wood, w, d, `translate3d(${x}px, ${top}px, 0) rotateX(-90deg) scaleY(-1)`);
  Object.assign($('map').style, { width: B + 'px', height: B + 'px', transform: `translate3d(${-half}px, ${-half}px, ${B / 16}px)` });
  RIM.forEach((el, i) => {
    surface(el, birch, 1, 1, `rotateZ(${i * 90}deg) translate3d(${-half}px, ${-half}px, 0) rotateX(-90deg) scaleY(-1)`);
    el.height = 1; el.style.height = B / 16 + 'px';
    el.getContext('2d').drawImage(birch, 0, 0);
  });
}
function drawCamera() {
  const h = $('room').clientHeight || 600, P = h / 2 / Math.tan(35 * Math.PI / 180), dist = +$('distance').value;
  $('room').style.perspective = P + 'px';
  $('world').style.transform = `translateZ(${P - dist * B}px) rotateX(${look.pitch}deg) rotateY(${look.yaw}deg)`;
  const light = +$('light').value;
  // The game shades faces by direction: up 1, south 0.8, sides 0.6, down 0.5.
  for (const [id, f] of [['wallface', 0.8], ['floor', 1], ['ceiling', 0.5]]) $(id).style.filter = `brightness(${light * f})`;
  RIM.forEach((el, i) => { el.style.filter = `brightness(${light * [1, 0.6, 0.5, 0.6][i]})`; });
  $('map').style.filter = `brightness(${$('glow').checked ? 1 : light})`;
  $('distOut').textContent = dist + '블록';
}
function drawMap() {
  const ctx = $('map').getContext('2d'), r = state.result;
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(state.showOriginal ? r.src : r.small, 0, 0, 512, 512);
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
  const { ctx, u, ox, oy, w, h, get } = isoGeom, { built, color, names } = state.result, { H, base } = built;
  const put = (id, hex, x, y, z) => {
    const s = get(id, hex), X = ox + (x - z - 1) * u, Y = oy + (x + z) * u / 2 - y * u * RISE - s.up;
    if (X < w && Y < h && X + s.w > 0 && Y + s.h > 0) ctx.drawImage(s.c, X, Y, s.w + 0.5, s.h + 0.5); // overlap hides seams
  };
  for (let z = from; z < to; z++) for (let x = 0; x < N; x++) {
    const i = z ? color[(z - 1) * N + x] : -1, id = z ? names[i].id : FILLER, y = H[z * N + x] + base;
    if (id.endsWith('_carpet')) put(FILLER, FILLER_HEX, x, y - 1, z);
    put(id, z ? hexOf(i) : FILLER_HEX, x, y, z);
  }
}
function drawIso() {
  const c = $('iso'), dpr = devicePixelRatio || 1, high = state.result.built.size[1] * RISE;
  c.width = c.clientWidth * dpr; c.height = c.clientHeight * dpr;
  const u = Math.min(c.width / 270, (c.height - 90 * dpr) / (132 + high)) * cam.zoom, sprites = new Map();
  isoGeom = {
    ctx: c.getContext('2d'), u, w: c.width, h: c.height,
    ox: c.width / 2 + cam.x * u, oy: 35 * dpr + c.height / 2 - (64 - high / 2 + cam.y) * u,
    get: (id, hex) => sprites.get(id) ?? sprites.set(id, sprite(id, hex, u)).get(id),
  };
  isoGeom.ctx.imageSmoothingEnabled = u < 16;
  const rows = +$('rows').value;
  isoRows(0, rows);
  $('rowOut').textContent = `${rows}/129줄`;
}
let playing = 0;
function stop() { cancelAnimationFrame(playing); playing = 0; $('play').textContent = '깔기 재생'; }
function play() {
  if (playing) return stop();
  $('rows').value = 0; drawIso(); $('play').textContent = '멈추기';
  const t0 = performance.now(), step = now => {
    const done = +$('rows').value, next = Math.min(129, Math.max(done, Math.floor((now - t0) / 45)));
    isoRows(done, next); $('rows').value = next; $('rowOut').textContent = `${next}/129줄`;
    if (next < 129) playing = requestAnimationFrame(step); else stop();
  };
  playing = requestAnimationFrame(step);
}

/* Plan view */
function drawPlan() {
  const z = +$('planZoom').value, c = $('planCanvas'), ctx = c.getContext('2d'), { names, color } = state.result;
  c.width = c.height = N * z;
  ctx.imageSmoothingEnabled = z < 16; ctx.imageSmoothingQuality = 'high';
  ctx.fillStyle = '#20301a'; ctx.fillRect(0, 0, N * z, N * z); // shows through leaves
  const tiles = new Map();
  for (const i of new Set(color)) {
    const t = canvas(z), tc = t.getContext('2d');
    tc.imageSmoothingEnabled = z < 16; tc.imageSmoothingQuality = 'high';
    tc.drawImage(face(names[i].id, 'top', hexOf(i)), 0, 0, z, z);
    tiles.set(i, t);
  }
  for (let p = 0; p < N * N; p++) ctx.drawImage(tiles.get(color[p]), p % N * z, (p / N | 0) * z);
  if (state.focus !== null) {
    ctx.fillStyle = '#14161fd9';
    for (let p = 0; p < N * N; p++) if (color[p] !== state.focus) ctx.fillRect(p % N * z, (p / N | 0) * z, z, z);
  }
  for (let i = 0; i <= N; i++) {
    if (i % 16 && z < 8) continue;
    ctx.fillStyle = i % 16 ? '#0003' : '#fff9';
    ctx.fillRect(i * z, 0, 1, N * z); ctx.fillRect(0, i * z, N * z, 1);
  }
  $('zoomOut').textContent = `${z}배`;
}
function hover(e) {
  const z = +$('planZoom').value, x = e.offsetX / z | 0, y = e.offsetY / z | 0;
  if (!state.result || x >= N || y >= N) return;
  const { color, names, built } = state.result, h = built.H[(y + 1) * N + x];
  $('hover').textContent = `${names[color[y * N + x]].name}, 왼쪽에서 ${x + 1}칸, 위에서 ${y + 1}칸${radio('style') === 'stairs' ? `, 높이 ${h}` : ''}`;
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
  const { built, counts } = state.result, list = rowsOf();
  const total = list.reduce((s, r) => s + r.n, 0);
  $('summary').textContent = `블록 ${counts.size}종으로 그렸고, 도우미 줄까지 모두 ${fmt(total)}개예요. 높이는 ${built.size[1]}칸이에요.`;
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
  const o = mapOrigin(x, z), base = state.result?.built.base ?? 0;
  $('origin').replaceChildren(
    Object.assign(document.createElement('b'), { textContent: `${o.x}, ${y - base}, ${o.z}` }),
    `배치 기준에 X, Y, Z 순서로 넣으세요. 지도에 찍히는 곳은 X ${o.x}부터 ${o.x + 127}, Z ${o.z + 1}부터 ${o.z + 128}까지예요.`);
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
function applyPreset() { for (const [k, v] of Object.entries(PRESETS[radio('preset')])) $(k).value = v; labelKnobs(); refresh(); }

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
  document.querySelector(`input[name=preset][value=${b.dataset.sample === 'cat' ? 'art' : 'photo'}]`).checked = true;
  applyPreset(); load(`samples/${b.dataset.sample}.svg`); $('name').value = b.dataset.sample === 'cat' ? '고양이' : '호수';
};
drag($('crop'), (x, y) => { const w = $('crop').clientWidth; pan(x / w, y / w); });
$('crop').onkeydown = e => { const m = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key]; if (m) { e.preventDefault(); pan(m[0] / N, m[1] / N); } };
$('crop').addEventListener('wheel', e => { e.preventDefault(); $('zoom').value = +$('zoom').value - e.deltaY / 12; refresh(); }, { passive: false });
for (const id of ['zoom', 'bg', 'carpet', ...KNOBS]) $(id).oninput = () => { labelKnobs(); refresh(); };
$('preset').onchange = applyPreset;
$('tier').onchange = $('style').onchange = refresh;

const clampLook = () => { look.yaw = Math.max(-55, Math.min(55, look.yaw)); look.pitch = Math.max(-25, Math.min(25, look.pitch)); };
drag($('room'), (x, y) => { look.yaw += x / 5; look.pitch -= y / 5; clampLook(); drawCamera(); });
$('room').addEventListener('wheel', e => { e.preventDefault(); $('distance').value = +$('distance').value + Math.sign(e.deltaY) * 0.5; drawCamera(); }, { passive: false });
drag($('iso'), (x, y) => { const k = (devicePixelRatio || 1) / isoGeom.u; cam.x += x * k; cam.y -= y * k; stop(); drawIso(); });
const zoomIso = z => { cam.zoom = Math.max(1, Math.min(20, z)); if (cam.zoom === 1) cam.x = cam.y = 0; $('isoZoom').value = cam.zoom; stop(); drawIso(); };
$('iso').addEventListener('wheel', e => { e.preventDefault(); zoomIso(cam.zoom * Math.exp(-e.deltaY / 400)); }, { passive: false });
$('isoZoom').oninput = () => zoomIso(+$('isoZoom').value);
$('distance').oninput = $('light').onchange = $('glow').onchange = drawCamera;
$('wallType').onchange = drawRoom;
$('compare').onclick = () => { state.showOriginal = !state.showOriginal; $('compare').setAttribute('aria-pressed', state.showOriginal); drawMap(); };
$('play').onclick = play;
$('rows').oninput = () => { stop(); drawIso(); };
$('planZoom').oninput = drawPlan;
$('planCanvas').onpointermove = hover;
for (const id of ['px', 'py', 'pz']) $(id).oninput = showOrigin;
addEventListener('resize', drawView);

$('saveNbt').onclick = async () => download(await gzip(structureNbt(state.result.built)), fileName() + '.nbt');
$('savePng').onclick = () => state.result.small.toBlob(b => download(b, fileName() + '.png'));
$('copyList').onclick = async () => {
  const text = rowsOf().map(r => `${r.name}: ${r.n}개${stacks(r.n) ? ` (${stacks(r.n)})` : ''}`).join('\n');
  try { await navigator.clipboard.writeText(text); say('saved', '재료 목록을 복사했어요.'); }
  catch { say('saved', '브라우저가 복사를 막았어요. 주소창에서 클립보드 권한을 허용해 주세요.', true); }
};

drawRoom();
applyPreset();
load('samples/cat.svg');
loadTextures().then(() => { drawRoom(); if (state.result) { drawView(); listMaterials(); } })
  .catch(() => { $('texNote').hidden = false; });
