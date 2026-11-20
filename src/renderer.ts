// Custom software renderer: indexed-colour framebuffer + z-buffer.
// Everything 3D is drawn by intersecting each pixel's camera ray with a plane
// (ground, sprite-stack slice, wall quad), so one code path serves
// near-orthographic top/iso views and full perspective third-person.
import { PAL32, LUT, BAYER, P } from './palette';
import type { StackModel } from './voxel';

export const W = 384, H = 216, NPIX = W * H;
export interface Tex { w: number; h: number; d: Uint8Array; }
export interface V3 { x: number; y: number; z: number; }

export class Renderer {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  img: ImageData;
  out: Uint32Array;
  idx = new Uint8Array(NPIX);
  depth = new Float32Array(NPIX);
  rx = new Float32Array(NPIX); ry = new Float32Array(NPIX); rz = new Float32Array(NPIX);
  ox = 0; oy = 0; oz = 0;
  fx = 1; fy = 0; fz = 0; // forward
  sx = 0; sy = -1; sz = 0; // right
  ux = 0; uy = 0; uz = 1; // up
  fpx = 200; fov = 1;
  fogStart = 1e9; fogInv = 1e-9; fogRef = 0; fogCol: number = P.DUSK;
  post = new Uint8Array(32);
  // see-through circle around the player for props (top/iso occlusion fix)
  cutOn = false; cutX = 0; cutY = 0; cutR2 = 1; cutT = 0;
  private A: V3 = { x: 0, y: 0, z: 0 };

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    canvas.width = W; canvas.height = H;
    this.ctx = canvas.getContext('2d')!;
    this.img = this.ctx.createImageData(W, H);
    this.out = new Uint32Array(this.img.data.buffer);
    this.resetPost();
  }
  resetPost() { for (let i = 0; i < 32; i++) this.post[i] = i; }

  setCamera(ox: number, oy: number, oz: number, f: number[], s: number[], u: number[], fov: number) {
    this.ox = ox; this.oy = oy; this.oz = oz;
    [this.fx, this.fy, this.fz] = f; [this.sx, this.sy, this.sz] = s; [this.ux, this.uy, this.uz] = u;
    this.fov = fov;
    const fpx = (H * 0.5) / Math.tan(fov * 0.5);
    this.fpx = fpx;
    const { rx, ry, rz } = this;
    let i = 0;
    for (let py = 0; py < H; py++) {
      const b = -(py + 0.5 - H / 2) / fpx;
      const bx = f[0] + u[0] * b, by = f[1] + u[1] * b, bz = f[2] + u[2] * b;
      for (let px = 0; px < W; px++, i++) {
        const a = (px + 0.5 - W / 2) / fpx;
        rx[i] = bx + s[0] * a; ry[i] = by + s[1] * a; rz[i] = bz + s[2] * a;
      }
    }
  }
  setFog(start: number, end: number, ref: number, col: number) {
    this.fogStart = start; this.fogInv = 1 / Math.max(1, end - start); this.fogRef = ref; this.fogCol = col;
  }
  camDepth(x: number, y: number, z: number) {
    return (x - this.ox) * this.fx + (y - this.oy) * this.fy + (z - this.oz) * this.fz;
  }
  project(x: number, y: number, z: number, o: V3): boolean {
    const dx = x - this.ox, dy = y - this.oy, dz = z - this.oz;
    const cz = dx * this.fx + dy * this.fy + dz * this.fz;
    if (cz < 0.5) return false;
    const cx = dx * this.sx + dy * this.sy + dz * this.sz;
    const cy = dx * this.ux + dy * this.uy + dz * this.uz;
    const k = this.fpx / cz;
    o.x = W / 2 + cx * k; o.y = H / 2 - cy * k; o.z = cz;
    return true;
  }
  fog(c: number, t: number, px: number, py: number) {
    const f = (t - this.fogRef - this.fogStart) * this.fogInv;
    if (f <= 0) return c;
    if (f >= 1) return this.fogCol;
    if (BAYER[((py & 3) << 2) | (px & 3)] < f) return this.fogCol;
    return LUT[(((8 - f * 4) | 0) << 5) | c];
  }
  inView(x: number, y: number, z: number, rad: number, maxD: number) {
    const dx = x - this.ox, dy = y - this.oy, dz = z - this.oz;
    const cz = dx * this.fx + dy * this.fy + dz * this.fz;
    if (cz < -rad || cz - this.fogRef > maxD) return false;
    const cx = dx * this.sx + dy * this.sy + dz * this.sz;
    const cy = dx * this.ux + dy * this.uy + dz * this.uz;
    const zz = Math.max(0, cz + rad);
    const kx = (W / 2) / this.fpx, ky = (H / 2) / this.fpx;
    return Math.abs(cx) <= zz * kx + rad * 1.05 && Math.abs(cy) <= zz * ky + rad * 1.05;
  }
  // Screen bbox of a planar quad, clipped against the near plane. Sets bx0..by1.
  bx0 = 0; by0 = 0; bx1 = 0; by1 = 0;
  private qc = new Float64Array(12); private qo = new Float64Array(24);
  quadBox(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number,
    x2: number, y2: number, z2: number, x3: number, y3: number, z3: number): boolean {
    const q = this.qc, o = this.qo, NEAR = 1;
    const pts = [x0, y0, z0, x1, y1, z1, x2, y2, z2, x3, y3, z3];
    let allIn = true, anyIn = false;
    for (let k = 0; k < 4; k++) {
      const dx = pts[k * 3] - this.ox, dy = pts[k * 3 + 1] - this.oy, dz = pts[k * 3 + 2] - this.oz;
      q[k * 3] = dx * this.sx + dy * this.sy + dz * this.sz;
      q[k * 3 + 1] = dx * this.ux + dy * this.uy + dz * this.uz;
      const cz = (q[k * 3 + 2] = dx * this.fx + dy * this.fy + dz * this.fz);
      if (cz >= NEAR) anyIn = true; else allIn = false;
    }
    if (!anyIn) return false;
    let n = 0;
    if (allIn) { for (let k = 0; k < 12; k++) o[k] = q[k]; n = 4; }
    else {
      for (let k = 0; k < 4; k++) {
        const a = k, b = (k + 1) & 3;
        const az = q[a * 3 + 2], bz = q[b * 3 + 2];
        if (az >= NEAR) { o[n * 3] = q[a * 3]; o[n * 3 + 1] = q[a * 3 + 1]; o[n * 3 + 2] = az; n++; }
        if ((az >= NEAR) !== (bz >= NEAR)) {
          const t = (NEAR - az) / (bz - az);
          o[n * 3] = q[a * 3] + (q[b * 3] - q[a * 3]) * t; o[n * 3 + 1] = q[a * 3 + 1] + (q[b * 3 + 1] - q[a * 3 + 1]) * t; o[n * 3 + 2] = NEAR; n++;
        }
      }
    }
    let mnx = 1e9, mny = 1e9, mxx = -1e9, mxy = -1e9;
    for (let k = 0; k < n; k++) {
      const kk = this.fpx / o[k * 3 + 2];
      const sx = W / 2 + o[k * 3] * kk, sy = H / 2 - o[k * 3 + 1] * kk;
      if (sx < mnx) mnx = sx; if (sx > mxx) mxx = sx; if (sy < mny) mny = sy; if (sy > mxy) mxy = sy;
    }
    this.bx0 = Math.max(0, Math.floor(mnx)); this.bx1 = Math.min(W - 1, Math.ceil(mxx));
    this.by0 = Math.max(0, Math.floor(mny)); this.by1 = Math.min(H - 1, Math.ceil(mxy));
    return this.bx0 <= this.bx1 && this.by0 <= this.by1;
  }

  // ---------------------------------------------------------------- sprite stacks
  drawStack(m: StackModel, x: number, y: number, z: number, yaw: number, remap: Uint8Array | null, lvl: number, flash = -1, cut = false) {
    const cutOn = cut && this.cutOn, cutX = this.cutX, cutY = this.cutY, cutR2 = this.cutR2, cutT = this.cutT;
    const c = Math.cos(yaw), s = Math.sin(yaw), sc = m.scale, inv = 1 / sc;
    const A = this.A;
    let reps = 1;
    if (this.project(x, y, z, A)) {
      const y0 = A.y;
      if (this.project(x, y, z + sc, A)) reps = Math.min(6, Math.max(1, Math.ceil(Math.abs(A.y - y0) - 0.15)));
    }
    const { rx, ry, rz, idx, depth } = this;
    const ox = this.ox, oy = this.oy, oz = this.oz;
    const wxo = ox - x, wyo = oy - y;
    const mw = m.w, mpx = m.px, mpy = m.py;
    const fogStart = this.fogStart + this.fogRef, fogInv = this.fogInv, fogCol = this.fogCol;
    for (let li = 0; li < m.nonEmpty.length; li++) {
      const L = m.nonEmpty[li];
      const layer = m.layers[L], shade = m.shade[L];
      const b = m.bounds;
      const bx0 = b[L * 4], bx1 = b[L * 4 + 1], by0 = b[L * 4 + 2], by1 = b[L * 4 + 3];
      const lx0 = (bx0 - mpx) * sc, lx1 = (bx1 + 1 - mpx) * sc, ly0 = (by0 - mpy) * sc, ly1 = (by1 + 1 - mpy) * sc;
      for (let r = 0; r < reps; r++) {
        const zz = z + (L + r / reps) * sc;
        const ax = lx0 * c, ay = lx0 * s, bx = lx1 * c, by = lx1 * s, cx0 = ly0 * s, cy0 = ly0 * c, cx1 = ly1 * s, cy1 = ly1 * c;
        if (!this.quadBox(x + ax - cx0, y + ay + cy0, zz, x + bx - cx0, y + by + cy0, zz, x + bx - cx1, y + by + cy1, zz, x + ax - cx1, y + ay + cy1, zz)) continue;
        const x0 = this.bx0, x1 = this.bx1, y0 = this.by0, y1 = this.by1;
        const dzw = zz - oz;
        for (let py = y0; py <= y1; py++) {
          let i = py * W + x0;
          for (let px = x0; px <= x1; px++, i++) {
            const dzr = rz[i];
            if (dzr > -1e-7 && dzr < 1e-7) continue;
            const t = dzw / dzr;
            if (t <= 0.5 || t >= depth[i]) continue;
            const wx = wxo + t * rx[i], wy = wyo + t * ry[i];
            const lx = (wx * c + wy * s) * inv + mpx, ly = (wy * c - wx * s) * inv + mpy;
            if (lx < bx0 || ly < by0) continue;
            const ix = lx | 0, iy = ly | 0;
            if (ix > bx1 || iy > by1) continue;
            const k = iy * mw + ix;
            let v = layer[k];
            if (v === 0) continue;
            if (cutOn && t < cutT) { const ex = px - cutX, ey = py - cutY, d2 = ex * ex + ey * ey; if (d2 < cutR2 && BAYER[((py & 3) << 2) | (px & 3)] > (d2 / cutR2) * 1.1 - 0.15) continue; }
            if (flash >= 0) v = flash;
            else {
              if (remap) v = remap[v];
              const sh = shade[k];
              if (sh < 16) { let l = sh + lvl; l = l < 0 ? 0 : l > 15 ? 15 : l; v = LUT[(l << 5) | v]; }
            }
            const f = (t - fogStart) * fogInv;
            if (f > 0) v = f >= 1 || BAYER[((py & 3) << 2) | (px & 3)] < f ? fogCol : LUT[(((8 - f * 4) | 0) << 5) | v];
            idx[i] = v; depth[i] = t;
          }
        }
      }
    }
  }

  // ---------------------------------------------------------------- planar quads
  // P origin, U and V edge vectors; tex row 0 = P side along V.
  drawQuad(Px: number, Py: number, Pz: number, Ux: number, Uy: number, Uz: number, Vx: number, Vy: number, Vz: number,
    tex: Tex, cull: boolean, lvl = 8, cut = false) {
    const cutOn = cut && this.cutOn, cutX = this.cutX, cutY = this.cutY, cutR2 = this.cutR2, cutT = this.cutT;
    const nx = Uy * Vz - Uz * Vy, ny = Uz * Vx - Ux * Vz, nz = Ux * Vy - Uy * Vx;
    const qx = Px - this.ox, qy = Py - this.oy, qz = Pz - this.oz;
    const num = qx * nx + qy * ny + qz * nz;
    if (cull && num >= 0) return;
    if (!this.quadBox(Px, Py, Pz, Px + Ux, Py + Uy, Pz + Uz, Px + Ux + Vx, Py + Uy + Vy, Pz + Uz + Vz, Px + Vx, Py + Vy, Pz + Vz)) return;
    const x0 = this.bx0, x1 = this.bx1, y0 = this.by0, y1 = this.by1;
    const uu = 1 / (Ux * Ux + Uy * Uy + Uz * Uz), vv = 1 / (Vx * Vx + Vy * Vy + Vz * Vz);
    const { rx, ry, rz, idx, depth } = this;
    const tw = tex.w, th = tex.h, td = tex.d;
    const fogStart = this.fogStart + this.fogRef, fogInv = this.fogInv, fogCol = this.fogCol;
    for (let py = y0; py <= y1; py++) {
      let i = py * W + x0;
      for (let px = x0; px <= x1; px++, i++) {
        const dx = rx[i], dy = ry[i], dz = rz[i];
        const den = dx * nx + dy * ny + dz * nz;
        if (den === 0) continue;
        const t = num / den;
        if (t <= 0.5 || t >= depth[i]) continue;
        const hx = t * dx - qx, hy = t * dy - qy, hz = t * dz - qz;
        const u = (hx * Ux + hy * Uy + hz * Uz) * uu;
        if (u < 0 || u >= 1) continue;
        const v = (hx * Vx + hy * Vy + hz * Vz) * vv;
        if (v < 0 || v >= 1) continue;
        let c = td[((v * th) | 0) * tw + ((u * tw) | 0)];
        if (c === 0) continue;
        if (cutOn && t < cutT) { const ex = px - cutX, ey = py - cutY, d2 = ex * ex + ey * ey; if (d2 < cutR2 && BAYER[((py & 3) << 2) | (px & 3)] > (d2 / cutR2) * 1.1 - 0.15) continue; }
        if (lvl !== 8) c = LUT[(lvl << 5) | c];
        const f = (t - fogStart) * fogInv;
        if (f > 0) c = f >= 1 || BAYER[((py & 3) << 2) | (px & 3)] < f ? fogCol : LUT[(((8 - f * 4) | 0) << 5) | c];
        idx[i] = c; depth[i] = t;
      }
    }
  }

  // ---------------------------------------------------------------- ground decals
  // mode 0: darken (shadow), 1: brighten with tint
  groundDecal(x: number, y: number, hl: number, hw: number, yaw: number, mode: number, level: number, tint = 0) {
    const c = Math.cos(yaw), s = Math.sin(yaw);
    const A = this.A;
    let minX = 1e9, minY = 1e9, maxX = -1e9, maxY = -1e9;
    for (let k = 0; k < 4; k++) {
      const lx = k & 1 ? hl : -hl, ly = k & 2 ? hw : -hw;
      if (!this.project(x + lx * c - ly * s, y + lx * s + ly * c, 0, A)) return;
      if (A.x < minX) minX = A.x; if (A.x > maxX) maxX = A.x;
      if (A.y < minY) minY = A.y; if (A.y > maxY) maxY = A.y;
    }
    const x0 = Math.max(0, Math.floor(minX)), x1 = Math.min(W - 1, Math.ceil(maxX));
    const y0 = Math.max(0, Math.floor(minY)), y1 = Math.min(H - 1, Math.ceil(maxY));
    if (x0 > x1 || y0 > y1) return;
    const { rx, ry, rz, idx, depth } = this;
    const ox = this.ox - x, oy = this.oy - y, oz = this.oz;
    const il = 1 / hl, iw = 1 / hw;
    const base = (tint << 9) | (level << 5);
    for (let py = y0; py <= y1; py++) {
      let i = py * W + x0;
      for (let px = x0; px <= x1; px++, i++) {
        const dz = rz[i];
        if (dz >= 0) continue;
        const t = -oz / dz;
        const d = depth[i];
        if (d - t > 1 + t * 0.003 || t - d > 1 + t * 0.003) continue;
        const wx = ox + t * rx[i], wy = oy + t * ry[i];
        const lx = (wx * c + wy * s) * il, ly = (wy * c - wx * s) * iw;
        const e = lx * lx + ly * ly;
        if (e >= 1) continue;
        if (mode === 1 && e > 0.55 && BAYER[((py & 3) << 2) | (px & 3)] < (e - 0.55) * 2.2) continue;
        idx[i] = LUT[base | idx[i]];
      }
    }
  }

  // ---------------------------------------------------------------- 3D points / lines
  point3(x: number, y: number, z: number, size: number, col: number, alpha = 1, nearFade = false) {
    const A = this.A;
    if (!this.project(x, y, z, A)) return;
    if (nearFade && A.z < 110) { alpha *= Math.max(0, (A.z - 25) / 85); if (alpha <= 0.02) return; }
    const rpx = Math.max(0.5, (size * this.fpx) / A.z);
    const x0 = Math.max(0, Math.floor(A.x - rpx)), x1 = Math.min(W - 1, Math.floor(A.x + rpx));
    const y0 = Math.max(0, Math.floor(A.y - rpx)), y1 = Math.min(H - 1, Math.floor(A.y + rpx));
    const cz = A.z, r2 = rpx * rpx + 0.5;
    for (let py = y0; py <= y1; py++) for (let px = x0; px <= x1; px++) {
      const i = py * W + px;
      if (cz >= this.depth[i]) continue;
      const ddx = px + 0.5 - A.x, ddy = py + 0.5 - A.y;
      if (rpx > 1 && ddx * ddx + ddy * ddy > r2) continue;
      if (alpha < 1 && BAYER[((py & 3) << 2) | (px & 3)] >= alpha) continue;
      this.idx[i] = col;
    }
  }
  private B: V3 = { x: 0, y: 0, z: 0 };
  line3(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, col: number, alpha = 1) {
    const A = this.A, B = this.B;
    if (!this.project(x0, y0, z0, A) || !this.project(x1, y1, z1, B)) return;
    const ax = A.x, ay = A.y, az = A.z, bx = B.x, by = B.y, bz = B.z;
    const n = Math.min(400, Math.ceil(Math.max(Math.abs(bx - ax), Math.abs(by - ay))) + 1);
    for (let k = 0; k <= n; k++) {
      const t = k / n;
      const px = (ax + (bx - ax) * t) | 0, py = (ay + (by - ay) * t) | 0;
      if (px < 0 || py < 0 || px >= W || py >= H) continue;
      const i = py * W + px;
      const cz = az + (bz - az) * t;
      if (cz >= this.depth[i]) continue;
      if (alpha < 1 && BAYER[((py & 3) << 2) | (px & 3)] >= alpha) continue;
      this.idx[i] = col;
    }
  }

  // ---------------------------------------------------------------- 2D HUD primitives
  px(x: number, y: number, c: number) {
    x |= 0; y |= 0;
    if (x >= 0 && y >= 0 && x < W && y < H) this.idx[y * W + x] = c;
  }
  rect(x: number, y: number, w: number, h: number, c: number) {
    let x0 = Math.round(x), y0 = Math.round(y), x1 = x0 + Math.round(w), y1 = y0 + Math.round(h);
    if (x0 < 0) x0 = 0; if (y0 < 0) y0 = 0; if (x1 > W) x1 = W; if (y1 > H) y1 = H;
    if (x1 <= x0) return;
    for (let yy = y0; yy < y1; yy++) this.idx.fill(c, yy * W + x0, yy * W + x1);
  }
  rectD(x: number, y: number, w: number, h: number, c: number, alpha: number) {
    let x0 = Math.round(x), y0 = Math.round(y), x1 = x0 + Math.round(w), y1 = y0 + Math.round(h);
    if (x0 < 0) x0 = 0; if (y0 < 0) y0 = 0; if (x1 > W) x1 = W; if (y1 > H) y1 = H;
    for (let yy = y0; yy < y1; yy++) for (let xx = x0; xx < x1; xx++)
      if (BAYER[((yy & 3) << 2) | (xx & 3)] < alpha) this.idx[yy * W + xx] = c;
  }
  // darken region via LUT (translucent panel)
  rectShade(x: number, y: number, w: number, h: number, level: number, tint = 0) {
    let x0 = Math.round(x), y0 = Math.round(y), x1 = x0 + Math.round(w), y1 = y0 + Math.round(h);
    if (x0 < 0) x0 = 0; if (y0 < 0) y0 = 0; if (x1 > W) x1 = W; if (y1 > H) y1 = H;
    const base = (tint << 9) | (level << 5);
    for (let yy = y0; yy < y1; yy++) for (let xx = x0; xx < x1; xx++) { const i = yy * W + xx; this.idx[i] = LUT[base | this.idx[i]]; }
  }
  hline(x0: number, x1: number, y: number, c: number) { this.rect(x0, y, x1 - x0 + 1, 1, c); }
  vline(x: number, y0: number, y1: number, c: number) { this.rect(x, y0, 1, y1 - y0 + 1, c); }
  frame(x: number, y: number, w: number, h: number, c: number) {
    this.hline(x, x + w - 1, y, c); this.hline(x, x + w - 1, y + h - 1, c);
    this.vline(x, y, y + h - 1, c); this.vline(x + w - 1, y, y + h - 1, c);
  }
  line(x0: number, y0: number, x1: number, y1: number, c: number) {
    x0 = Math.round(x0); y0 = Math.round(y0); x1 = Math.round(x1); y1 = Math.round(y1);
    const dx = Math.abs(x1 - x0), dy = -Math.abs(y1 - y0), sx = x0 < x1 ? 1 : -1, sy = y0 < y1 ? 1 : -1;
    let err = dx + dy, n = 0;
    for (;;) {
      this.px(x0, y0, c);
      if ((x0 === x1 && y0 === y1) || n++ > 2000) break;
      const e2 = 2 * err;
      if (e2 >= dy) { err += dy; x0 += sx; }
      if (e2 <= dx) { err += dx; y0 += sy; }
    }
  }
  disc(cx: number, cy: number, r: number, c: number) {
    for (let y = -r; y <= r; y++) for (let x = -r; x <= r; x++) if (x * x + y * y <= r * r + r * 0.6) this.px(cx + x, cy + y, c);
  }
  ring(cx: number, cy: number, r: number, c: number) {
    const n = Math.max(12, Math.ceil(r * 6));
    for (let k = 0; k < n; k++) { const a = (k / n) * Math.PI * 2; this.px(cx + Math.cos(a) * r, cy + Math.sin(a) * r, c); }
  }
  sprite(rows: string[], map: Record<string, number>, x: number, y: number, sc = 1, flipX = false) {
    for (let j = 0; j < rows.length; j++) {
      const row = rows[j];
      for (let i = 0; i < row.length; i++) {
        const c = map[row[i]];
        if (c === undefined) continue;
        const xx = flipX ? row.length - 1 - i : i;
        this.rect(x + xx * sc, y + j * sc, sc, sc, c);
      }
    }
  }
  clear(c: number) { this.idx.fill(c); this.depth.fill(Infinity); }

  present() {
    const { idx, out, post } = this;
    for (let i = 0; i < NPIX; i++) out[i] = PAL32[post[idx[i]]];
    this.ctx.putImageData(this.img, 0, 0);
  }
}
