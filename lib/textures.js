import { VERSION, JAR, RANGE, INDEX } from './texture-index.js';

// Plains biome colors, as the game tints them. Spruce has a fixed color.
const TINT = { oak_leaves: '#77ab2f', spruce_leaves: '#619961', grass_block_top: '#91bd59', grass_block_side_overlay: '#91bd59' };
const ALIAS = { snow_block: 'snow' };

const image = async bytes => createImageBitmap(new Blob([bytes], { type: 'image/png' }));

async function fromMojang() {
  const r = await fetch(JAR, { headers: { Range: `bytes=${RANGE.join('-')}` } });
  if (r.status !== 206) throw new Error(`HTTP ${r.status}`);
  const buf = await r.arrayBuffer();
  return Promise.all(Object.entries(INDEX).map(async ([name, [at, size]]) => {
    const png = new Blob([buf.slice(at, at + size)]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
    return [name, await image(await new Response(png).arrayBuffer())];
  }));
}
// Some browsers refuse cross-site range requests. This public mirror serves single files.
const fromMirror = () => Promise.all(Object.keys(INDEX).map(async name => {
  const r = await fetch(`https://assets.mcasset.cloud/${VERSION}/assets/minecraft/textures/block/${name}.png`);
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return [name, await image(await r.arrayBuffer())];
}));

function tile(draw) {
  const c = Object.assign(document.createElement('canvas'), { width: 16, height: 16 });
  draw(c.getContext('2d'));
  return c;
}
function tinted(img, color) {
  return tile(ctx => {
    ctx.drawImage(img, 0, 0);
    if (!color) return;
    ctx.globalCompositeOperation = 'multiply'; ctx.fillStyle = color; ctx.fillRect(0, 0, 16, 16);
    ctx.globalCompositeOperation = 'destination-in'; ctx.drawImage(img, 0, 0);
  });
}

let tiles = null;
export async function loadTextures() {
  const raw = Object.fromEntries(await fromMojang().catch(fromMirror));
  const t = Object.fromEntries(Object.entries(raw).map(([n, img]) => [n, tinted(img, TINT[n])]));
  t.grass_block_side.getContext('2d').drawImage(t.grass_block_side_overlay, 0, 0);
  tiles = t;
}

/** 16x16 canvas for a block face. Falls back to a plain color until textures arrive. */
const plain = new Map();
export function face(id, side, hex) {
  const n = ALIAS[id] ?? id.replace(/_carpet$/, '_wool');
  const found = tiles && (tiles[`${n}_${side}`] ?? tiles[n]);
  if (found) return found;
  if (!plain.has(hex)) plain.set(hex, tile(ctx => { ctx.fillStyle = hex; ctx.fillRect(0, 0, 16, 16); }));
  return plain.get(hex);
}
