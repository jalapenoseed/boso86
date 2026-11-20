// Tiny voxel modelling kit. Models are authored as 3D grids with primitives,
// optionally rotated (lean / wheelie / crash poses), then sliced into
// horizontal layers for sprite stacking.

export class Vox {
  c: Uint8Array; e: Uint8Array;
  constructor(public w: number, public d: number, public h: number) {
    this.c = new Uint8Array(w * d * h);
    this.e = new Uint8Array(w * d * h);
  }
  i(x: number, y: number, z: number) { return x + (y + z * this.d) * this.w; }
  set(x: number, y: number, z: number, v: number) {
    x = Math.floor(x); y = Math.floor(y); z = Math.floor(z);
    if (x < 0 || y < 0 || z < 0 || x >= this.w || y >= this.d || z >= this.h) return;
    const k = this.i(x, y, z);
    this.c[k] = v; this.e[k] = EM;
  }
  get(x: number, y: number, z: number) {
    if (x < 0 || y < 0 || z < 0 || x >= this.w || y >= this.d || z >= this.h) return 0;
    return this.c[this.i(x, y, z)];
  }
}

let EM = 0;
export const glow = (on: boolean) => { EM = on ? 1 : 0; };

export function vbox(g: Vox, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, v: number) {
  for (let z = Math.min(z0, z1); z <= Math.max(z0, z1); z++)
    for (let y = Math.min(y0, y1); y <= Math.max(y0, y1); y++)
      for (let x = Math.min(x0, x1); x <= Math.max(x0, x1); x++) g.set(x, y, z, v);
}
export function vell(g: Vox, cx: number, cy: number, cz: number, rx: number, ry: number, rz: number, v: number) {
  for (let z = Math.floor(cz - rz); z <= Math.ceil(cz + rz); z++)
    for (let y = Math.floor(cy - ry); y <= Math.ceil(cy + ry); y++)
      for (let x = Math.floor(cx - rx); x <= Math.ceil(cx + rx); x++) {
        const a = (x + 0.5 - cx) / rx, b = (y + 0.5 - cy) / ry, c = (z + 0.5 - cz) / rz;
        if (a * a + b * b + c * c <= 1) g.set(x, y, z, v);
      }
}
// disc in the x/z plane, extruded along y (wheels)
export function vcylY(g: Vox, cx: number, cz: number, r: number, y0: number, y1: number, v: number) {
  for (let z = Math.floor(cz - r); z <= Math.ceil(cz + r); z++)
    for (let x = Math.floor(cx - r); x <= Math.ceil(cx + r); x++) {
      const a = x + 0.5 - cx, b = z + 0.5 - cz;
      if (a * a + b * b <= r * r) for (let y = y0; y <= y1; y++) g.set(x, y, z, v);
    }
}
// disc in x/y plane extruded along z
export function vcylZ(g: Vox, cx: number, cy: number, r: number, z0: number, z1: number, v: number) {
  for (let y = Math.floor(cy - r); y <= Math.ceil(cy + r); y++)
    for (let x = Math.floor(cx - r); x <= Math.ceil(cx + r); x++) {
      const a = x + 0.5 - cx, b = y + 0.5 - cy;
      if (a * a + b * b <= r * r) for (let z = z0; z <= z1; z++) g.set(x, y, z, v);
    }
}
export function vline(g: Vox, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, r: number, v: number) {
  const len = Math.hypot(x1 - x0, y1 - y0, z1 - z0);
  const n = Math.max(1, Math.ceil(len * 2.5));
  for (let k = 0; k <= n; k++) {
    const t = k / n;
    const x = x0 + (x1 - x0) * t, y = y0 + (y1 - y0) * t, z = z0 + (z1 - z0) * t;
    if (r <= 0.6) g.set(Math.round(x), Math.round(y), Math.round(z), v);
    else vell(g, x + 0.5, y + 0.5, z + 0.5, r, r, r, v);
  }
}

// Rotate a grid about an axis through pivot (continuous coords).
// Forward-maps 8 sub-samples per voxel so thin parts don't break up.
// refs are points carried through the same transform. If cropZ, layers below
// the pivot's z (ground) are discarded.
export function rotateVox(g: Vox, axis: 0 | 1 | 2, ang: number, pv: number[], refs: number[][], cropZ = true) {
  const c = Math.cos(ang), s = Math.sin(ang);
  const R = (x: number, y: number, z: number): number[] =>
    axis === 0 ? [x, y * c - z * s, y * s + z * c] : axis === 1 ? [x * c - z * s, y, x * s + z * c] : [x * c - y * s, x * s + y * c, z];
  const mn = [1e9, 1e9, 1e9], mx = [-1e9, -1e9, -1e9];
  for (let k = 0; k < 8; k++) {
    const p = R((k & 1 ? g.w : 0) - pv[0], (k & 2 ? g.d : 0) - pv[1], (k & 4 ? g.h : 0) - pv[2]);
    for (let a = 0; a < 3; a++) { mn[a] = Math.min(mn[a], p[a]); mx[a] = Math.max(mx[a], p[a]); }
  }
  const off = [-mn[0] + 1, -mn[1] + 1, cropZ ? 0 : -mn[2] + 1];
  const zmin = cropZ ? 0 : mn[2];
  const out = new Vox(Math.ceil(mx[0] - mn[0]) + 3, Math.ceil(mx[1] - mn[1]) + 3, Math.ceil(mx[2] - zmin) + 3);
  const subs = [0.25, 0.75];
  for (let z = 0; z < g.h; z++) for (let y = 0; y < g.d; y++) for (let x = 0; x < g.w; x++) {
    const k = g.i(x, y, z), v = g.c[k];
    if (!v) continue;
    const em = g.e[k];
    for (const sz of subs) for (const sy of subs) for (const sx of subs) {
      const p = R(x + sx - pv[0], y + sy - pv[1], z + sz - pv[2]);
      const X = Math.floor(p[0] + off[0]), Y = Math.floor(p[1] + off[1]), Z = Math.floor(p[2] + off[2]);
      if (X < 0 || Y < 0 || Z < 0 || X >= out.w || Y >= out.d || Z >= out.h) continue;
      const j = out.i(X, Y, Z);
      if (!out.c[j]) { out.c[j] = v; out.e[j] = em; }
    }
  }
  const nrefs = refs.map((q) => { const p = R(q[0] - pv[0], q[1] - pv[1], q[2] - pv[2]); return [p[0] + off[0], p[1] + off[1], p[2] + off[2]]; });
  return { g: out, refs: nrefs };
}

export interface StackModel {
  w: number; d: number; h: number;
  layers: Uint8Array[]; shade: Uint8Array[];
  px: number; py: number; scale: number;
  bounds: Int16Array; nonEmpty: number[]; radius: number;
}

// Slice into layers. Shade byte: 0..15 level (8 = neutral) or 16 = emissive.
export function toStack(g: Vox, px: number, py: number, scale: number): StackModel {
  const layers: Uint8Array[] = [], shade: Uint8Array[] = [];
  const bounds = new Int16Array(g.h * 4);
  const nonEmpty: number[] = [];
  let rad = 0;
  for (let z = 0; z < g.h; z++) {
    const L = new Uint8Array(g.w * g.d), S = new Uint8Array(g.w * g.d);
    let x0 = 1e9, x1 = -1, y0 = 1e9, y1 = -1;
    for (let y = 0; y < g.d; y++) for (let x = 0; x < g.w; x++) {
      const k = g.i(x, y, z), v = g.c[k];
      if (!v) continue;
      L[y * g.w + x] = v;
      let sh = 8;
      if (g.e[k]) sh = 16;
      else {
        if (!g.get(x, y, z + 1)) sh += 1;
        if (z < 2) sh -= 1;
        if (!g.get(x, y - 1, z) || !g.get(x, y + 1, z)) sh -= 0;
        if (!g.get(x - 1, y, z) && !g.get(x + 1, y, z) && !g.get(x, y, z + 1)) sh += 0;
      }
      S[y * g.w + x] = sh;
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
      const r = Math.hypot((x + 0.5 - px) * scale, (y + 0.5 - py) * scale, z * scale);
      if (r > rad) rad = r;
    }
    layers.push(L); shade.push(S);
    if (x1 >= 0) { nonEmpty.push(z); bounds[z * 4] = x0; bounds[z * 4 + 1] = x1; bounds[z * 4 + 2] = y0; bounds[z * 4 + 3] = y1; }
  }
  return { w: g.w, d: g.d, h: g.h, layers, shade, px, py, scale, bounds, nonEmpty, radius: rad + scale };
}
