// Port of the game's lightmap.fsh (26.3) at the default 50% brightness setting.
const TORCH = [1, 0.8471, 0.549], AMBIENT = 10 / 255, FLICKER_FREE = 1.4, GAMMA = 0.5;
const DAY = { factor: 1, color: [1, 1, 1] }, NIGHT = { factor: 0.24, color: [122 / 255, 122 / 255, 1] };

function lightmap(block, sky, time) {
  const curve = l => l / 15 / (4 - 3 * l / 15);
  const white = 0.9 * (2 * block / 15 - 1) ** 2;
  const c = TORCH.map((t, i) => Math.min(1, AMBIENT + time.color[i] * curve(sky) * time.factor + (t + (1 - t) * white) * curve(block) * FLICKER_FREE));
  const top = Math.max(...c), lift = (1 - (1 - top) ** 4) / top;
  return c.map(v => Math.round(255 * Math.min(1, v + (v * lift - v) * GAMMA)) / 255);
}

const SCENES = { day: [0, 15, DAY], torch: [13, 0, NIGHT], night: [0, 15, NIGHT] };
/** Light color on the wall, and on the map. A glow frame lights its map at block level 210/16, sky 15. */
export function light(scene, glow) {
  const [block, sky, time] = SCENES[scene], wall = lightmap(block, sky, time);
  if (!glow) return { wall, map: wall };
  const a = lightmap(13, 15, time), b = lightmap(14, 15, time);
  return { wall, map: a.map((v, i) => v + (b[i] - v) * 0.125) };
}
