import { N, heights } from './convert.js';

export const FILLER = 'cobblestone';
const needsFloor = id => id.endsWith('_carpet');

/** ids: block id per map pixel. Returns placed blocks, including the helper row and carpet floor. */
export function build(ids, tone) {
  const H = heights(tone);
  const base = ids.some(needsFloor) ? 1 : 0;
  const blocks = [];
  let top = 0;
  for (let z = 0; z <= N; z++) for (let x = 0; x < N; x++) {
    const id = z ? ids[(z - 1) * N + x] : FILLER, y = H[z * N + x] + base;
    if (needsFloor(id)) blocks.push([x, y - 1, z, FILLER]);
    blocks.push([x, y, z, id]);
    top = Math.max(top, y);
  }
  return { blocks, base, size: [N, top + 1, N + 1], H };
}

/** Vanilla structure NBT, uncompressed. Litematica loads it as .nbt. */
export function structureNbt({ blocks, size }) {
  let buf = new Uint8Array(1 << 20), v = new DataView(buf.buffer), p = 0;
  const room = n => { if (p + n > buf.length) { const b = new Uint8Array(buf.length * 2); b.set(buf); buf = b; v = new DataView(b.buffer); } };
  const u8 = n => { room(1); buf[p++] = n; };
  const i32 = n => { room(4); v.setInt32(p, n); p += 4; };
  const str = s => { const b = new TextEncoder().encode(s); room(2 + b.length); v.setUint16(p, b.length); buf.set(b, p + 2); p += 2 + b.length; };
  const tag = (t, name) => { u8(t); str(name); };
  const list = (t, n) => { u8(t); i32(n); };
  const pal = [...new Set(blocks.map(b => b[3]))], at = new Map(pal.map((id, i) => [id, i]));

  tag(10, '');
  tag(3, 'DataVersion'); i32(3463); // 1.20; newer games upgrade it on load
  tag(9, 'size'); list(3, 3); size.forEach(i32);
  tag(9, 'palette'); list(10, pal.length);
  for (const id of pal) {
    tag(8, 'Name'); str('minecraft:' + id);
    if (id.endsWith('_leaves')) { tag(10, 'Properties'); tag(8, 'persistent'); str('true'); u8(0); }
    u8(0);
  }
  tag(9, 'blocks'); list(10, blocks.length);
  for (const [x, y, z, id] of blocks) { tag(9, 'pos'); list(3, 3); i32(x); i32(y); i32(z); tag(3, 'state'); i32(at.get(id)); u8(0); }
  tag(9, 'entities'); list(10, 0);
  u8(0);
  return buf.slice(0, p);
}

export const gzip = bytes => new Response(new Blob([bytes]).stream().pipeThrough(new CompressionStream('gzip'))).blob();
