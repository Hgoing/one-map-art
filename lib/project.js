/**
 * Draws a picture on a wall the way the game does: each screen pixel takes one map pixel, never a blend.
 * cam: { eye, yaw, pitch } with eye = distance to the wall, lengths in blocks, angles in degrees.
 * view: { w, h, focal } in screen pixels. plane: { cols, rows, z } in blocks.
 */
export function project(out, view, src, plane, cam) {
  const rad = Math.PI / 180, cy = Math.cos(cam.yaw * rad), sy = Math.sin(cam.yaw * rad), cp = Math.cos(cam.pitch * rad), sp = Math.sin(cam.pitch * rad);
  // Wall axes and origin in camera space: rotateX(pitch) after rotateY(yaw), y down, z toward the eye.
  const U = [cy, sp * sy, -cp * sy], V = [0, cp, sp], O = [sy * plane.z, -sp * cy * plane.z, cp * cy * plane.z - cam.eye];
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  // A ray r meets O + u*U + v*V where u = r.(V x O) / r.(U x V), v = r.(O x U) / r.(U x V).
  const A = cross(V, O), C = cross(O, U), D = cross(U, V);
  const { w, h, focal } = view, { cols, rows } = plane;
  for (let y = 0; y < h; y++) {
    const ry = (y + 0.5 - h / 2) / focal;
    for (let x = 0; x < w; x++) {
      const rx = (x + 0.5 - w / 2) / focal;
      const d = rx * D[0] + ry * D[1] - D[2];
      const u = (rx * A[0] + ry * A[1] - A[2]) / d + cols / 2, v = (rx * C[0] + ry * C[1] - C[2]) / d + rows / 2;
      if (!(u >= 0 && v >= 0 && u < cols && v < rows)) continue;
      out[y * w + x] = src.px[Math.floor(v / rows * src.h) * src.w + Math.floor(u / cols * src.w)];
    }
  }
}
