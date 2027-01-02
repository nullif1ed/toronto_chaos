// Overlap of two vehicle footprints {x, z, yaw, hl, hw}: how far to push `a`
// (separating axis test), or null.
export function overlap(a, b) {
  const dx = a.x - b.x, dz = a.z - b.z;
  if (Math.hypot(dx, dz) > a.hl + a.hw + b.hl + b.hw) return null;
  const axes = [];
  for (const o of [a, b]) axes.push([Math.sin(o.yaw), Math.cos(o.yaw)], [Math.cos(o.yaw), -Math.sin(o.yaw)]);
  const reach = (o, [x, z]) => Math.abs(Math.sin(o.yaw) * x + Math.cos(o.yaw) * z) * o.hl + Math.abs(Math.cos(o.yaw) * x - Math.sin(o.yaw) * z) * o.hw;
  let best = null;
  for (const axis of axes) {
    const gap = dx * axis[0] + dz * axis[1], depth = reach(a, axis) + reach(b, axis) - Math.abs(gap);
    if (depth <= 0) return null;
    if (!best || depth < best.depth) best = { depth, nx: axis[0] * Math.sign(gap || 1), nz: axis[1] * Math.sign(gap || 1) };
  }
  return best;
}
