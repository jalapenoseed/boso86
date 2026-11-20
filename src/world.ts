// Procedural world: a looping coastal highway through four biomes,
// coarse material/light maps + per-pixel procedural ground, sky, clouds.
import { P, LUT, BAYER, TINT_W, TINT_P } from './palette';
import { RNG, TAU, fbm, hashi, vnoise, clamp } from './mathx';
import type { Renderer, Tex } from './renderer';
import { W, H } from './renderer';
import type { ModelLib } from './models';
import { makeRemap } from './models';
import type { StackModel } from './voxel';
import { kanjiMask } from './font';

export const TEX = 4, MAPN = 1536, WORLD = TEX * MAPN;
export const CX = WORLD / 2, CY = WORLD / 2;
export const ROAD_HALF = 60, SIDE = 22, EDGE = ROAD_HALF + SIDE;
export const NONE = 0xffff;
export const M_SEA = 0, M_GRASS = 1, M_FOREST = 2, M_SAND = 3, M_WATER = 4, M_CONC = 5, M_DIRT = 6, M_PLAZA = 7, M_PARK = 8;
export const SOLID = 0x80;
export const B_CITY = 0, B_MOUNT = 1, B_COAST = 2, B_PORT = 3;
export const BIOME_NAMES = ['NEON CITY', 'TOGE PASS', 'BAYSHORE', 'HARBOR DOCKS'];
export const SURF_ROAD = 0, SURF_SIDE = 1, SURF_OFF = 2, SURF_WATER = 3, SURF_SOLID = 4;
export const CLOUD_Z = 900;

export function rTrack(th: number) {
  return 2000 + 300 * Math.sin(2 * th + 0.7) + 170 * Math.sin(3 * th + 2.1) + 80 * Math.sin(5 * th + 0.3);
}
const biomeOf = (th: number) => Math.floor((((th % TAU) + TAU) % TAU) / (TAU / 4)) & 3;

export interface BoxProp { k: 0; x: number; y: number; z0: number; hw: number; hd: number; h: number; c: number; s: number; ta: Tex; tb: Tex; roof: Tex; rad: number; }
export interface StackProp { k: 1; m: StackModel; x: number; y: number; z: number; yaw: number; remap: Uint8Array | null; rad: number; maxD: number; }
export interface SignProp { k: 2; x: number; y: number; z: number; ux: number; uy: number; w: number; h: number; tex: Tex; rad: number; }
export type Prop = BoxProp | StackProp | SignProp;
export interface Ramp { x: number; y: number; c: number; s: number; len: number; hw: number; h: number; idx: number; }
export interface Letter { ch: string; order: number; x: number; y: number; z: number; got: boolean; }

export interface GroundCtx {
  time: number; cloudAlpha: number;
  hlOn: boolean; hlx: number; hly: number; hlc: number; hls: number;
  psx: number; psy: number;
}

function tex(w: number, h: number): Tex { return { w, h, d: new Uint8Array(w * h) }; }
const lit = (c: number, l: number) => LUT[(l << 5) | c];

export class World {
  seed: number;
  N = 0; length = 0; spacing = 4;
  tpx!: Float32Array; tpy!: Float32Array; ttx!: Float32Array; tty!: Float32Array; tnx!: Float32Array; tny!: Float32Array;
  ts!: Float32Array; tbiome!: Uint8Array;
  mat = new Uint8Array(MAPN * MAPN);
  tidx = new Uint16Array(MAPN * MAPN);
  shadeM = new Uint8Array(MAPN * MAPN);
  lw = new Uint8Array(MAPN * MAPN);
  lp = new Uint8Array(MAPN * MAPN);
  props: Prop[] = [];
  ramps: Ramp[] = [];
  letters: Letter[] = [];
  tiles: Uint8Array[] = [];
  tAsph = new Uint8Array(4096); tSide = new Uint8Array(4096); tGravel = new Uint8Array(4096);
  water = new Uint8Array(4096);
  cloud = new Uint8Array(256 * 256);
  mtnFar = new Float32Array(1024); mtnNear = new Float32Array(1024);
  sunAz = 3.55; sunE = 0.05; sunR = 0.085;
  models: ModelLib;
  private dist: Float32Array | null = null;
  private occ = new Uint8Array((WORLD / 16) * (WORLD / 16));

  constructor(models: ModelLib, seed = 1986) { this.models = models; this.seed = seed; }

  // ------------------------------------------------------------ generation (chunked)
  *generate(): Generator<number> {
    const rng = new RNG(this.seed);
    this.buildTrack();
    this.buildTiles(rng);
    yield 0.05;
    // distance stamping
    const dist = new Float32Array(MAPN * MAPN).fill(1e12);
    this.dist = dist;
    this.tidx.fill(NONE);
    const R = 112, Rt = Math.ceil(R / TEX) + 1, R2 = R * R;
    const { tpx, tpy, tidx } = this;
    for (let i = 0; i < this.N; i++) {
      const cx = tpx[i] / TEX, cy = tpy[i] / TEX;
      const x0 = Math.max(0, Math.floor(cx - Rt)), x1 = Math.min(MAPN - 1, Math.ceil(cx + Rt));
      const y0 = Math.max(0, Math.floor(cy - Rt)), y1 = Math.min(MAPN - 1, Math.ceil(cy + Rt));
      for (let ty = y0; ty <= y1; ty++) for (let tx = x0; tx <= x1; tx++) {
        const dx = (tx + 0.5) * TEX - tpx[i], dy = (ty + 0.5) * TEX - tpy[i];
        const d2 = dx * dx + dy * dy;
        const k = ty * MAPN + tx;
        if (d2 < R2 && d2 < dist[k]) { dist[k] = d2; tidx[k] = i; }
      }
      if (i % 600 === 0) yield 0.05 + 0.2 * (i / this.N);
    }
    // coarse height + hillshade
    const HG = 194, HC = 32;
    const hgt = new Float32Array(HG * HG), hs = new Float32Array(HG * HG);
    for (let gy = 0; gy < HG; gy++) for (let gx = 0; gx < HG; gx++) {
      const wx = gx * HC, wy = gy * HC;
      const th = Math.atan2(wy - CY, wx - CX);
      const m = Math.max(0, Math.cos(th - 2.36));
      const amp = 0.22 + 0.9 * m * m;
      hgt[gy * HG + gx] = fbm(wx / 1100, wy / 1100, 5, this.seed) * amp;
    }
    for (let gy = 1; gy < HG - 1; gy++) for (let gx = 1; gx < HG - 1; gx++) {
      const dx = hgt[gy * HG + gx + 1] - hgt[gy * HG + gx - 1];
      const dy = hgt[(gy + 1) * HG + gx] - hgt[(gy - 1) * HG + gx];
      hs[gy * HG + gx] = (-dx * 0.85 - dy * 0.35) * 46;
    }
    const bil = (a: Float32Array, wx: number, wy: number) => {
      const fx = wx / HC, fy = wy / HC;
      const x = Math.min(HG - 2, Math.max(0, Math.floor(fx))), y = Math.min(HG - 2, Math.max(0, Math.floor(fy)));
      const u = fx - x, v = fy - y;
      const a0 = a[y * HG + x], a1 = a[y * HG + x + 1], a2 = a[(y + 1) * HG + x], a3 = a[(y + 1) * HG + x + 1];
      return (a0 * (1 - u) + a1 * u) * (1 - v) + (a2 * (1 - u) + a3 * u) * v;
    };
    // classify texels
    const { mat, shadeM } = this;
    const EDGE2 = (EDGE + 4) * (EDGE + 4);
    for (let ty = 0; ty < MAPN; ty++) {
      for (let tx = 0; tx < MAPN; tx++) {
        const k = ty * MAPN + tx;
        const wx = (tx + 0.5) * TEX, wy = (ty + 0.5) * TEX;
        const dx = wx - CX, dy = wy - CY;
        const r = Math.sqrt(dx * dx + dy * dy);
        const th = Math.atan2(dy, dx);
        const n1 = vnoise(wx / 260, wy / 260, 5);
        const b = biomeOf(th + (n1 - 0.5) * 0.16);
        const out = r - rTrack(th);
        const h = bil(hgt, wx, wy);
        let m = M_GRASS, amb = 5;
        if (b === B_CITY) { m = M_PLAZA; amb = 6; if (out < -EDGE - 80 && n1 > 0.66) m = M_PARK; }
        else if (b === B_MOUNT) { m = h > 0.5 ? M_DIRT : n1 > 0.45 ? M_FOREST : M_GRASS; }
        else if (b === B_COAST) { m = out > 150 + n1 * 50 ? M_WATER : out > EDGE - 10 ? M_SAND : M_PARK; }
        else { m = out > 230 + n1 * 20 ? M_WATER : M_CONC; amb = 6; if (out < -EDGE - 60 && n1 > 0.6) m = M_PLAZA; }
        if (r < 360 + n1 * 120) m = r < 330 + n1 * 120 ? M_WATER : M_SAND;
        if (r > 2960 + n1 * 60) m = M_WATER;
        if (dist[k] < EDGE2) m = b === B_COAST || b === B_MOUNT ? M_GRASS : M_CONC;
        let shade = amb + bil(hs, wx, wy) * (b === B_MOUNT ? 1 : 0.6);
        if (m === M_WATER) shade = 5;
        mat[k] = m;
        shadeM[k] = clamp(Math.round(shade), 1, 12);
      }
      if (ty % 48 === 0) yield 0.25 + 0.5 * (ty / MAPN);
    }
    yield 0.76;
    this.buildProps(rng);
    yield 0.92;
    this.buildSky();
    this.dist = null;
    yield 1;
  }

  private buildTrack() {
    const M2 = 30000;
    const xs = new Float64Array(M2 + 1), ys = new Float64Array(M2 + 1), th = new Float64Array(M2 + 1), cum = new Float64Array(M2 + 1);
    for (let k = 0; k <= M2; k++) {
      const t = (k / M2) * TAU, r = rTrack(t);
      xs[k] = CX + r * Math.cos(t); ys[k] = CY + r * Math.sin(t); th[k] = t;
      if (k) cum[k] = cum[k - 1] + Math.hypot(xs[k] - xs[k - 1], ys[k] - ys[k - 1]);
    }
    const L = cum[M2];
    const N = Math.floor(L / 4);
    this.N = N; this.length = L; this.spacing = L / N;
    this.tpx = new Float32Array(N); this.tpy = new Float32Array(N);
    this.ttx = new Float32Array(N); this.tty = new Float32Array(N);
    this.tnx = new Float32Array(N); this.tny = new Float32Array(N);
    this.ts = new Float32Array(N); this.tbiome = new Uint8Array(N);
    let j = 0;
    for (let i = 0; i < N; i++) {
      const s = i * this.spacing;
      while (j < M2 - 1 && cum[j + 1] < s) j++;
      const f = (s - cum[j]) / Math.max(1e-9, cum[j + 1] - cum[j]);
      this.tpx[i] = xs[j] + (xs[j + 1] - xs[j]) * f;
      this.tpy[i] = ys[j] + (ys[j + 1] - ys[j]) * f;
      this.ts[i] = s;
      this.tbiome[i] = biomeOf(th[j]);
    }
    for (let i = 0; i < N; i++) {
      const a = (i + N - 1) % N, b = (i + 1) % N;
      let dx = this.tpx[b] - this.tpx[a], dy = this.tpy[b] - this.tpy[a];
      const l = Math.hypot(dx, dy) || 1; dx /= l; dy /= l;
      this.ttx[i] = dx; this.tty[i] = dy; this.tnx[i] = -dy; this.tny[i] = dx;
    }
  }

  private buildTiles(rng: RNG) {
    const T = (f: (x: number, y: number, n: number, h: number) => number) => {
      const t = new Uint8Array(4096);
      for (let y = 0; y < 64; y++) for (let x = 0; x < 64; x++) t[y * 64 + x] = f(x, y, vnoise(x / 6, y / 6, 3, 64 / 6 | 0), hashi(x, y, 11));
      return t;
    };
    this.tAsph = T((x, y, n, h) => (h > 0.985 ? P.GREY : n + h * 0.3 > 0.82 ? P.ASPH : P.ASPH2));
    this.tSide = T((x, y, n, h) => ((x & 7) === 0 || (y & 7) === 0 ? P.ASPH : h > 0.9 ? P.LGREY : P.GREY));
    this.tGravel = T((x, y, n, h) => (h > 0.7 ? P.GREY : h > 0.4 ? P.ASPH : n > 0.6 ? P.BROWN : P.ASPH2));
    const tiles: Uint8Array[] = [];
    tiles[M_SEA] = T(() => P.INDIGO);
    tiles[M_GRASS] = T((x, y, n, h) => (h > 0.93 ? P.LIME : n > 0.62 ? P.OLIVE : P.GRASS));
    tiles[M_FOREST] = T((x, y, n, h) => (h > 0.9 ? P.BROWN : n > 0.55 ? P.GRASS : P.TEAL));
    tiles[M_SAND] = T((x, y, n, h) => (h > 0.92 ? P.WOOD : n > 0.58 ? P.SALMON : P.CREAM));
    tiles[M_WATER] = T(() => P.INDIGO);
    tiles[M_CONC] = T((x, y, n, h) => ((x & 31) === 0 || (y & 31) === 0 ? P.ASPH : h > 0.95 ? P.ASPH : n > 0.6 ? P.LGREY : P.GREY));
    tiles[M_DIRT] = T((x, y, n, h) => (h > 0.9 ? P.GREY : n > 0.55 ? P.BROWN : P.OLIVE));
    tiles[M_PLAZA] = T((x, y, n, h) => ((x & 15) === 0 || (y & 15) === 0 ? P.ASPH2 : (((x >> 4) + (y >> 4)) & 1) ? P.ASPH : P.TEAL));
    tiles[M_PARK] = T((x, y, n, h) => (h > 0.96 ? P.PINK : h > 0.9 ? P.LIME : n > 0.5 ? P.GRASS : P.OLIVE));
    this.tiles = tiles;
    this.water = T((x, y, n, h) => {
      const w = Math.sin((x + Math.sin(y * 0.3) * 3) * 0.4) + n;
      return h > 0.985 ? P.PINK : w > 1.2 ? P.DUSK : w > 0.3 ? P.INDIGO : P.NIGHT;
    });
    // tileable clouds
    for (let y = 0; y < 256; y++) for (let x = 0; x < 256; x++) {
      const v = fbm(x / 32, y / 32, 5, 77, 8);
      this.cloud[y * 256 + x] = clamp(Math.round((v - 0.25) * 1.6 * 255), 0, 255);
    }
    void rng;
  }

  private buildSky() {
    for (let i = 0; i < 1024; i++) {
      const a = (i / 1024) * 32;
      this.mtnFar[i] = 0.03 + fbm(a, 0.5, 5, 91, 32) * 0.085;
      this.mtnNear[i] = 0.008 + Math.max(0, fbm(a * 1.7, 3.5, 4, 93, 54) - 0.35) * 0.08;
    }
  }

  // ------------------------------------------------------------ props
  private occTest(x: number, y: number, hw: number, hd: number, c: number, s: number, mark: boolean) {
    const G = WORLD / 16;
    const r = Math.hypot(hw, hd);
    for (let gy = Math.floor((y - r) / 16); gy <= Math.ceil((y + r) / 16); gy++)
      for (let gx = Math.floor((x - r) / 16); gx <= Math.ceil((x + r) / 16); gx++) {
        if (gx < 0 || gy < 0 || gx >= G || gy >= G) { if (!mark) return false; continue; }
        const px = gx * 16 + 8 - x, py = gy * 16 + 8 - y;
        const lx = px * c + py * s, ly = py * c - px * s;
        if (Math.abs(lx) > hw + 8 || Math.abs(ly) > hd + 8) continue;
        const k = gy * G + gx;
        if (mark) this.occ[k] = 1; else if (this.occ[k]) return false;
      }
    return true;
  }
  private clearOfRoad(x: number, y: number, hw: number, hd: number, c: number, s: number, margin: number) {
    const dist = this.dist!;
    const m2 = (EDGE + margin) * (EDGE + margin);
    for (let a = -1; a <= 1; a += 0.5) for (let b = -1; b <= 1; b += 0.5) {
      const lx = a * hw, ly = b * hd;
      const wx = x + lx * c - ly * s, wy = y + lx * s + ly * c;
      const tx = Math.floor(wx / TEX), ty = Math.floor(wy / TEX);
      if (tx < 2 || ty < 2 || tx >= MAPN - 2 || ty >= MAPN - 2) return false;
      if (dist[ty * MAPN + tx] < m2) return false;
      if ((this.mat[ty * MAPN + tx] & 0x7f) === M_WATER) return false;
    }
    return true;
  }
  private stampSolid(x: number, y: number, hw: number, hd: number, c: number, s: number) {
    const r = Math.hypot(hw, hd);
    for (let ty = Math.floor((y - r) / TEX); ty <= Math.ceil((y + r) / TEX); ty++)
      for (let tx = Math.floor((x - r) / TEX); tx <= Math.ceil((x + r) / TEX); tx++) {
        if (tx < 0 || ty < 0 || tx >= MAPN || ty >= MAPN) continue;
        const px = (tx + 0.5) * TEX - x, py = (ty + 0.5) * TEX - y;
        const lx = px * c + py * s, ly = py * c - px * s;
        if (Math.abs(lx) <= hw && Math.abs(ly) <= hd) this.mat[ty * MAPN + tx] |= SOLID;
      }
  }
  stampLight(x: number, y: number, R: number, inten: number, pink: boolean) {
    const map = pink ? this.lp : this.lw;
    const Rt = Math.ceil(R / TEX);
    const cx = Math.floor(x / TEX), cy = Math.floor(y / TEX);
    for (let ty = cy - Rt; ty <= cy + Rt; ty++) for (let tx = cx - Rt; tx <= cx + Rt; tx++) {
      if (tx < 0 || ty < 0 || tx >= MAPN || ty >= MAPN) continue;
      const d = Math.hypot((tx + 0.5) * TEX - x, (ty + 0.5) * TEX - y) / R;
      if (d >= 1) continue;
      const k = ty * MAPN + tx;
      map[k] = Math.min(255, map[k] + inten * Math.pow(1 - d, 1.4));
    }
  }
  trackPos(i: number, lat: number) {
    i = ((i % this.N) + this.N) % this.N;
    return { x: this.tpx[i] + this.tnx[i] * lat, y: this.tpy[i] + this.tny[i] * lat, yaw: Math.atan2(this.tty[i], this.ttx[i]) };
  }

  private addBox(x: number, y: number, z0: number, hw: number, hd: number, h: number, yaw: number,
    ta: Tex, tb: Tex, roof: Tex, solid = true) {
    const c = Math.cos(yaw), s = Math.sin(yaw);
    this.props.push({ k: 0, x, y, z0, hw, hd, h, c, s, ta, tb, roof, rad: Math.hypot(hw, hd, h * 0.6) });
    if (solid && z0 < 20) this.stampSolid(x, y, hw, hd, c, s);
  }
  private addStack(m: StackModel, x: number, y: number, z: number, yaw: number, remap: Uint8Array | null = null, maxD = 2600, solid = 0) {
    this.props.push({ k: 1, m, x, y, z, yaw, remap, rad: m.radius, maxD });
    if (solid) this.stampSolid(x, y, solid, solid, 1, 0);
  }

  private facade(w: number, h: number, rng: RNG, wall: number, shop: boolean, sign: number) {
    const t = tex(Math.max(2, w), Math.max(2, h));
    const wc = lit(wall, 5), wd = lit(wall, 4);
    const lits = [P.CREAM, P.YELLOW, P.PALE, P.CREAM, P.PINK, P.SKY];
    for (let y = 0; y < t.h; y++) for (let x = 0; x < t.w; x++) {
      let c = x === 0 || x === t.w - 1 || y === t.h - 1 ? wd : wc;
      const fy = y % 8, fx = x % 4;
      if (y >= 8 && y < t.h - 2 && fx >= 1 && fx <= 2 && fy >= 2 && fy <= 5 && x > 0 && x < t.w - 1) {
        const hsh = hashi(Math.floor(x / 4), Math.floor(y / 8), rng.int(0, 3) + wall);
        c = hsh > 0.42 ? lits[Math.floor(hashi(Math.floor(x / 4), Math.floor(y / 8), 5) * lits.length)] : hsh > 0.2 ? P.INDIGO : P.NIGHT;
        if (fy === 2 && c !== P.NIGHT && c !== P.INDIGO) c = lit(c, 7);
      }
      if (shop && y < 8) {
        if (y < 5 && x % 6 !== 0) c = y < 1 ? P.ASPH : hashi(x, y, 3) > 0.9 ? P.YELLOW : P.CREAM;
        else if (y >= 6) c = sign;
      }
      t.d[y * t.w + x] = c;
    }
    return t;
  }
  private roofTex(w: number, h: number) {
    const t = tex(Math.max(2, w), Math.max(2, h));
    for (let y = 0; y < t.h; y++) for (let x = 0; x < t.w; x++) {
      const edge = x === 0 || y === 0 || x === t.w - 1 || y === t.h - 1;
      t.d[y * t.w + x] = edge ? lit(P.LGREY, 5) : hashi(x, y, 9) > 0.93 ? P.ASPH : lit(P.GREY, 5);
    }
    return t;
  }
  private corrugated(w: number, h: number, col: number, door: boolean) {
    const t = tex(Math.max(2, w), Math.max(2, h));
    for (let y = 0; y < t.h; y++) for (let x = 0; x < t.w; x++) {
      let c = x % 2 ? lit(col, 5) : lit(col, 6);
      if (y === t.h - 1 || y === 0) c = lit(col, 4);
      if (door && x > t.w * 0.25 && x < t.w * 0.75 && y < t.h * 0.7) c = (x % 3 === 0) ? lit(P.GREY, 4) : lit(P.GREY, 5);
      t.d[y * t.w + x] = c;
    }
    return t;
  }
  private textTex(w: number, h: number, text: string, fg: number, bg: number, border: number, vertical: boolean, sub?: string) {
    const t = tex(w, h);
    t.d.fill(bg);
    for (let x = 0; x < w; x++) { t.d[x] = border; t.d[(h - 1) * w + x] = border; }
    for (let y = 0; y < h; y++) { t.d[y * w] = border; t.d[y * w + w - 1] = border; }
    const size = vertical ? w - 3 : h - (sub ? 9 : 4);
    const m = kanjiMask(text, Math.max(6, size), vertical);
    const ox = Math.floor((w - m.w) / 2), oy = vertical ? Math.floor((h - m.h) / 2) : sub ? 2 : Math.floor((h - m.h) / 2);
    for (let j = 0; j < m.h; j++) for (let i = 0; i < m.w; i++) {
      if (!m.d[j * m.w + i]) continue;
      const x = ox + i, y = h - 1 - (oy + j);
      if (x > 0 && x < w - 1 && y > 0 && y < h - 1) t.d[y * w + x] = fg;
    }
    if (sub) {
      const sm = kanjiMask(sub, 7);
      const sx = Math.floor((w - sm.w) / 2);
      for (let j = 0; j < sm.h; j++) for (let i = 0; i < sm.w; i++) {
        if (!sm.d[j * sm.w + i]) continue;
        const x = sx + i, y = 1 + (sm.h - 1 - j) + 1;
        if (x > 0 && x < w - 1 && y > 0 && y < h - 1) t.d[y * w + x] = border;
      }
    }
    return t;
  }

  private buildProps(rng: RNG) {
    const md = this.models;
    const N = this.N;
    const sp = this.spacing;
    const NEON = [P.HOTPINK, P.SKY, P.LIME, P.YELLOW, P.PINK, P.ORANGE];
    const WALLS = [P.TEAL, P.OLIVE, P.GREY, P.DUSK, P.INDIGO, P.BROWN, P.ASPH, P.VIOLET];
    const SIGNS = ['ラーメン', '喫茶', 'カラオケ', '酒', 'パチンコ', '焼肉', '夜露死苦', '暴走', 'スナック', '旅館', '居酒屋', 'ゲーム'];
    const BOARDS: [string, string][] = [['夜露死苦', 'YOROSHIKU'], ['喧嘩上等', 'KENKA JOTO'], ['天上天下', 'TENJOU TENGE'], ['唯我独尊', 'YUIGA DOKUSON'], ['特攻', 'TOKKO'], ['仏恥義理', 'BUCCHIGIRI']];
    const step = (m: number) => Math.max(1, Math.round(m / sp));

    // ---- start gate
    {
      const p0 = this.trackPos(0, 0);
      const c = Math.cos(p0.yaw), s = Math.sin(p0.yaw);
      const nx = -s, ny = c;
      const red = this.corrugated(3, 35, P.RED, false), rr = this.roofTex(3, 3);
      for (const sd of [-1, 1]) this.addBox(p0.x + nx * sd * (ROAD_HALF + 12), p0.y + ny * sd * (ROAD_HALF + 12), 0, 6, 6, 140, p0.yaw, red, red, rr);
      const beam = this.corrugated(38, 5, P.RED, false);
      this.addBox(p0.x, p0.y, 120, 5, ROAD_HALF + 18, 20, p0.yaw, beam, this.corrugated(38, 5, P.WHITE, false), this.roofTex(3, 20), false);
      const ban = this.textTex(72, 16, '暴走', P.YELLOW, P.NIGHT, P.HOTPINK, false);
      this.props.push({ k: 2, x: p0.x - c * 6 - nx * 64, y: p0.y - s * 6 - ny * 64, z: 88, ux: nx, uy: ny, w: 128, h: 30, tex: ban, rad: 80 });
      this.stampLight(p0.x, p0.y, 150, 200, true);
    }
    // ---- lamps
    for (let i = 0, k = 0; i < N; i += step(this.tbiome[i] === B_CITY ? 120 : this.tbiome[i] === B_MOUNT ? 300 : 170), k++) {
      const sd = k % 2 ? 1 : -1;
      const p = this.trackPos(i, sd * (ROAD_HALF + 12));
      const yaw = Math.atan2(-this.tny[i] * sd, -this.tnx[i] * sd);
      this.addStack(md.lamp, p.x, p.y, 0, yaw, null, 3200, 2);
      const h = this.trackPos(i, sd * (ROAD_HALF - 12));
      this.stampLight(h.x, h.y, 100, this.tbiome[i] === B_MOUNT ? 150 : 175, false);
    }
    // ---- near-road dressing per biome
    for (let side = -1; side <= 1; side += 2) {
      let i = rng.int(0, 20);
      while (i < N) {
        const b = this.tbiome[i];
        const yaw = Math.atan2(this.tty[i], this.ttx[i]);
        const c = Math.cos(yaw), s = Math.sin(yaw);
        if (b === B_CITY) {
          const hw = rng.range(50, 105), hd = rng.range(60, 120), h = rng.range(150, 560);
          const lat = side * (EDGE + 12 + hd + rng.range(0, 30));
          const p = this.trackPos(i, lat);
          if (this.clearOfRoad(p.x, p.y, hw, hd, c, s, 6) && this.occTest(p.x, p.y, hw, hd, c, s, false)) {
            this.occTest(p.x, p.y, hw, hd, c, s, true);
            const wall = rng.pick(WALLS), sign = rng.pick(NEON);
            const ta = this.facade(Math.round(hw / 2), Math.round(h / 4), rng, wall, true, sign);
            const tb = this.facade(Math.round(hd / 2), Math.round(h / 4), rng, wall, true, sign);
            this.addBox(p.x, p.y, 0, hw, hd, h, yaw, ta, tb, this.roofTex(Math.round(hw / 8), Math.round(hd / 8)));
            // vertical neon sign protruding toward road
            if (rng.chance(0.75)) {
              const along = rng.range(-hw * 0.6, hw * 0.6);
              const fl = side * (EDGE + 12 + rng.range(0, 6));
              const f = this.trackPos(i, fl);
              const tw = 12, th2 = 48;
              const col = rng.pick(NEON);
              const tx2 = this.textTex(tw, th2, rng.pick(SIGNS), col, P.NIGHT, col, true);
              const dirx = -this.tnx[i] * side, diry = -this.tny[i] * side;
              const bx = f.x + c * along, by = f.y + s * along;
              const z = rng.range(50, 90);
              this.props.push({ k: 2, x: bx - dirx * 2, y: by - diry * 2, z, ux: dirx, uy: diry, w: 26, h: 100, tex: tx2, rad: 60 });
              this.stampLight(bx + dirx * 30, by + diry * 30, 80, 170, true);
            }
            if (rng.chance(0.4)) {
              const v = this.trackPos(i + step(rng.range(-30, 30)), side * (EDGE - 6));
              const vy = Math.atan2(-this.tny[i] * side, -this.tnx[i] * side);
              this.addStack(md.vending, v.x, v.y, 0, vy, makeRemap(rng.pick([P.RED, P.ROYAL, P.WHITE, P.LIME]), 0, 0), 1500, 4);
              this.stampLight(v.x, v.y, 40, 120, false);
            }
            // taller second row (skyline)
            const hw2 = rng.range(60, 120), hd2 = rng.range(60, 120), h2 = rng.range(260, 700);
            const p2 = this.trackPos(i, lat + side * (hd + hd2 + rng.range(20, 60)));
            if (this.clearOfRoad(p2.x, p2.y, hw2, hd2, c, s, 30) && this.occTest(p2.x, p2.y, hw2, hd2, c, s, false)) {
              this.occTest(p2.x, p2.y, hw2, hd2, c, s, true);
              const w2 = rng.pick(WALLS);
              this.addBox(p2.x, p2.y, 0, hw2, hd2, h2, yaw, this.facade(Math.round(hw2 / 2), Math.round(h2 / 4), rng, w2, false, 0), this.facade(Math.round(hd2 / 2), Math.round(h2 / 4), rng, w2, false, 0), this.roofTex(8, 8));
            }
          }
          i += step(hw * 2 + rng.range(16, 50));
        } else if (b === B_MOUNT) {
          // guardrail segments on the edges, pines & rocks beyond
          const p = this.trackPos(i, side * (ROAD_HALF + 7));
          this.addStack(md.rail, p.x, p.y, 0, yaw, null, 1400);
          if (rng.chance(0.55)) {
            const q = this.trackPos(i, side * (EDGE + rng.range(20, 420)));
            if (this.clearOfRoad(q.x, q.y, 10, 10, 1, 0, 8)) {
              if (rng.chance(0.82)) this.addStack(rng.pick(md.pines), q.x, q.y, 0, rng.range(0, TAU), null, 2800, 3);
              else this.addStack(rng.pick(md.rocks), q.x, q.y, 0, rng.range(0, TAU), null, 2200, 10);
            }
          }
          if (rng.chance(0.012)) this.addBoard(i, side, rng.pick(BOARDS), rng);
          i += step(20);
        } else if (b === B_COAST) {
          if (rng.chance(0.5)) {
            const q = this.trackPos(i, side * (EDGE + rng.range(14, 160)));
            if (this.clearOfRoad(q.x, q.y, 8, 8, 1, 0, 6)) {
              const isSand = (this.mat[Math.floor(q.y / TEX) * MAPN + Math.floor(q.x / TEX)] & 0x7f) === M_SAND;
              if (isSand && rng.chance(0.3)) this.addStack(rng.pick(md.umbrellas), q.x, q.y, 0, 0, null, 1600);
              else this.addStack(rng.pick(md.palms), q.x, q.y, 0, rng.range(0, TAU), null, 2800, 3);
            }
          }
          if (rng.chance(0.03)) this.addBoard(i, side, rng.pick(BOARDS), rng);
          if (rng.chance(0.3)) { const p = this.trackPos(i, side * (ROAD_HALF + 7)); this.addStack(md.rail, p.x, p.y, 0, yaw, null, 1200); }
          i += step(36);
        } else {
          // port: containers stacks outside, warehouses inside
          if (side < 0) {
            const hw = rng.range(80, 140), hd = rng.range(60, 90), h = rng.range(70, 110);
            const lat = side * (EDGE + 14 + hd + rng.range(0, 40));
            const p = this.trackPos(i, lat);
            if (this.clearOfRoad(p.x, p.y, hw, hd, c, s, 6) && this.occTest(p.x, p.y, hw, hd, c, s, false)) {
              this.occTest(p.x, p.y, hw, hd, c, s, true);
              const wc = rng.pick([P.GREY, P.TEAL, P.OLIVE2, P.LGREY]);
              this.addBox(p.x, p.y, 0, hw, hd, h, yaw, this.corrugated(Math.round(hw / 3), Math.round(h / 4), wc, true), this.corrugated(Math.round(hd / 3), Math.round(h / 4), wc, false), this.roofTex(8, 6));
              i += step(hw * 2 + 30);
            } else i += step(40);
          } else {
            const lat = side * (EDGE + rng.range(20, 110));
            const p = this.trackPos(i, lat);
            const hw = 30, hd = 12, h = 26;
            const ok = this.clearOfRoad(p.x, p.y, hw, hd, c, s, 4) && this.occTest(p.x, p.y, hw, hd, c, s, false);
            if (ok) {
              this.occTest(p.x, p.y, hw, hd, c, s, true);
              const levels = rng.int(1, 3);
              for (let l = 0; l < levels; l++) {
                const col = rng.pick([P.RED, P.ROYAL, P.ORANGE, P.TEAL, P.OLIVE, P.DRED, P.YELLOW]);
                this.addBox(p.x, p.y, l * h, hw, hd, h, yaw + rng.range(-0.05, 0.05), this.corrugated(15, 7, col, false), this.corrugated(6, 7, col, true), this.corrugated(15, 6, col, false), l === 0);
              }
              this.stampLight(p.x, p.y, 70, 60, false);
            }
            if (rng.chance(0.04)) this.addCrane(i, rng);
            i += step(ok ? 70 : 30);
          }
        }
      }
    }
    // ---- interior/exterior scatter
    for (let n = 0; n < 9000; n++) {
      const x = rng.range(200, WORLD - 200), y = rng.range(200, WORLD - 200);
      const tx = Math.floor(x / TEX), ty = Math.floor(y / TEX), k = ty * MAPN + tx;
      if (this.dist![k] < (EDGE + 40) ** 2) continue;
      const m = this.mat[k] & 0x7f;
      if (m === M_WATER || this.mat[k] & SOLID) continue;
      const th = Math.atan2(y - CY, x - CX);
      const b = biomeOf(th);
      if (b === B_CITY) {
        if (m === M_PARK) { if (rng.chance(0.5)) this.addStack(rng.pick(md.pines), x, y, 0, rng.range(0, TAU), null, 2200, 3); continue; }
        const yaw = th + Math.PI / 2;
        const c = Math.cos(yaw), s = Math.sin(yaw);
        const hw = rng.range(50, 120), hd = rng.range(50, 120), h = rng.range(140, 620);
        if (this.clearOfRoad(x, y, hw, hd, c, s, 30) && this.occTest(x, y, hw, hd, c, s, false)) {
          this.occTest(x, y, hw, hd, c, s, true);
          const wl = rng.pick(WALLS);
          this.addBox(x, y, 0, hw, hd, h, yaw, this.facade(Math.round(hw / 2), Math.round(h / 4), rng, wl, rng.chance(0.3), rng.pick(NEON)), this.facade(Math.round(hd / 2), Math.round(h / 4), rng, wl, false, 0), this.roofTex(8, 8));
          if (rng.chance(0.3)) this.stampLight(x + rng.range(-120, 120), y + rng.range(-120, 120), 90, 120, rng.chance(0.5));
        }
      } else if (b === B_MOUNT) {
        if (rng.chance(0.7)) this.addStack(rng.pick(md.pines), x, y, 0, rng.range(0, TAU), null, 2400, 3);
        else if (rng.chance(0.3)) this.addStack(rng.pick(md.rocks), x, y, 0, rng.range(0, TAU), null, 2000, 10);
      } else if (b === B_COAST) {
        if (rng.chance(0.25)) this.addStack(rng.pick(md.palms), x, y, 0, rng.range(0, TAU), null, 2400, 3);
      } else {
        if (rng.chance(0.08)) {
          const yaw = th + Math.PI / 2, c = Math.cos(yaw), s = Math.sin(yaw);
          const hw = rng.range(90, 160), hd = rng.range(60, 110), h = rng.range(60, 120);
          if (this.clearOfRoad(x, y, hw, hd, c, s, 30) && this.occTest(x, y, hw, hd, c, s, false)) {
            this.occTest(x, y, hw, hd, c, s, true);
            const wc = rng.pick([P.GREY, P.TEAL, P.OLIVE2]);
            this.addBox(x, y, 0, hw, hd, h, yaw, this.corrugated(Math.round(hw / 3), Math.round(h / 4), wc, true), this.corrugated(Math.round(hd / 3), Math.round(h / 4), wc, false), this.roofTex(8, 6));
          }
        }
      }
    }
    // ---- ramps + cones
    const rampAt = [0.12, 0.36, 0.61, 0.85];
    rampAt.forEach((f, n) => {
      const i = Math.floor(f * N);
      const lat = (n % 2 ? 1 : -1) * 20;
      const p = this.trackPos(i, lat);
      const c = Math.cos(p.yaw), s = Math.sin(p.yaw);
      this.ramps.push({ x: p.x, y: p.y, c, s, len: 48, hw: 18, h: 15, idx: i });
      this.addStack(md.ramp, p.x, p.y, 0, p.yaw, null, 2400);
      for (const sd of [-1, 1]) {
        const q = this.trackPos(i - step(40), lat + sd * 24);
        this.addStack(md.cone, q.x, q.y, 0, 0, null, 1200);
      }
    });
    // ---- T-O-K-K-O
    const letterSpots: [number, number, number][] = [[0.2, 0, 14], [0.36, 20, 0], [0.5, 40, 14], [0.61, -20, 0], [0.93, -38, 14]];
    'TOKKO'.split('').forEach((ch, n) => {
      const [f, lat, z0] = letterSpots[n];
      let i = Math.floor(f * N), z = z0, lt = lat;
      if (z0 === 0) { const rp = this.ramps[n === 1 ? 1 : 2]; i = rp.idx + step(110); lt = lat; z = 42; }
      const p = this.trackPos(i, lt);
      this.letters.push({ ch, order: n, x: p.x, y: p.y, z, got: false });
      this.stampLight(p.x, p.y, 50, 110, false);
    });
  }
  private addBoard(i: number, side: number, txt: [string, string], rng: RNG) {
    const p = this.trackPos(i, side * (EDGE + 50));
    const yaw = Math.atan2(this.tty[i], this.ttx[i]);
    const c = Math.cos(yaw), s = Math.sin(yaw);
    if (!this.clearOfRoad(p.x, p.y, 80, 10, c, s, 10)) return;
    const pole = this.corrugated(2, 12, P.GREY, false), rr = this.roofTex(2, 2);
    for (const a of [-50, 50]) this.addBox(p.x + c * a, p.y + s * a, 0, 3, 3, 52, yaw, pole, pole, rr);
    const col = rng.pick([P.YELLOW, P.HOTPINK, P.SKY, P.WHITE]);
    const t = this.textTex(64, 26, txt[0], col, P.NIGHT, rng.pick([P.RED, P.ORANGE, P.VIOLET]), false, txt[1]);
    this.props.push({ k: 2, x: p.x - c * 75, y: p.y - s * 75, z: 50, ux: c, uy: s, w: 150, h: 60, tex: t, rad: 90 });
    this.stampLight(p.x - this.tnx[i] * side * 40, p.y - this.tny[i] * side * 40, 70, 120, false);
  }
  private addCrane(i: number, rng: RNG) {
    const p = this.trackPos(i, -(EDGE + 190));
    const yaw = Math.atan2(this.tty[i], this.ttx[i]);
    const c = Math.cos(yaw), s = Math.sin(yaw), nx = this.tnx[i], ny = this.tny[i];
    if (!this.clearOfRoad(p.x, p.y, 50, 50, c, s, 20)) return;
    const leg = this.corrugated(2, 30, P.ORANGE, false), legr = this.roofTex(2, 2);
    for (const a of [-40, 40]) for (const b of [-36, 36]) {
      this.addBox(p.x + c * a + nx * b, p.y + s * a + ny * b, 0, 4, 4, 240, yaw, leg, leg, legr);
    }
    const girder = this.corrugated(24, 5, P.RED, false);
    this.addBox(p.x - nx * 60, p.y - ny * 60, 230, 46, 140, 22, yaw, this.corrugated(24, 5, P.WHITE, false), girder, this.roofTex(10, 30), false);
    this.stampLight(p.x, p.y, 120, 100, false);
    void rng;
  }

  // ------------------------------------------------------------ queries
  surface(x: number, y: number, hint = -1): number {
    if (x < 0 || y < 0 || x >= WORLD || y >= WORLD) return SURF_WATER;
    const k = Math.floor(y / TEX) * MAPN + Math.floor(x / TEX);
    const m = this.mat[k];
    if (m & SOLID) return SURF_SOLID;
    const ti = this.tidx[k];
    const i = ti !== NONE ? ti : hint;
    if (i >= 0) {
      const lat = Math.abs((x - this.tpx[i]) * this.tnx[i] + (y - this.tpy[i]) * this.tny[i]);
      if (ti !== NONE || lat < EDGE) {
        if (lat < ROAD_HALF) return SURF_ROAD;
        if (lat < EDGE) return SURF_SIDE;
      }
    }
    if ((m & 0x7f) === M_WATER) return SURF_WATER;
    return SURF_OFF;
  }
  solidAt(x: number, y: number) {
    if (x < 0 || y < 0 || x >= WORLD || y >= WORLD) return false;
    return (this.mat[Math.floor(y / TEX) * MAPN + Math.floor(x / TEX)] & SOLID) !== 0;
  }
  lightAt(x: number, y: number) {
    if (x < 0 || y < 0 || x >= WORLD || y >= WORLD) return 0;
    const k = Math.floor(y / TEX) * MAPN + Math.floor(x / TEX);
    return this.lw[k] + this.lp[k];
  }
  nearest(x: number, y: number, hint: number, win: number) {
    const N = this.N;
    let best = hint, bd = 1e18;
    if (hint < 0) {
      for (let i = 0; i < N; i += 4) { const d = (x - this.tpx[i]) ** 2 + (y - this.tpy[i]) ** 2; if (d < bd) { bd = d; best = i; } }
      hint = best; win = 6;
    }
    for (let o = -win; o <= win; o++) {
      const i = (hint + o + N) % N;
      const d = (x - this.tpx[i]) ** 2 + (y - this.tpy[i]) ** 2;
      if (d < bd) { bd = d; best = i; }
    }
    return best;
  }
  lat(i: number, x: number, y: number) { return (x - this.tpx[i]) * this.tnx[i] + (y - this.tpy[i]) * this.tny[i]; }
  heading(i: number) { return Math.atan2(this.tty[i], this.ttx[i]); }

  // ------------------------------------------------------------ props rendering
  drawProps(r: Renderer, time: number) {
    for (const p of this.props) {
      if (p.k === 0) {
        if (!r.inView(p.x, p.y, p.z0 + p.h * 0.5, p.rad, 3600)) continue;
        this.drawBox(r, p);
      } else if (p.k === 1) {
        if (!r.inView(p.x, p.y, p.z + 10, p.rad, p.maxD)) continue;
        r.drawStack(p.m, p.x, p.y, p.z, p.yaw, p.remap, 0, -1, true);
      } else {
        const cx = p.x + p.ux * p.w * 0.5, cy = p.y + p.uy * p.w * 0.5;
        if (!r.inView(cx, cy, p.z + p.h * 0.5, p.rad, 3000)) continue;
        r.drawQuad(p.x, p.y, p.z, p.ux * p.w, p.uy * p.w, 0, 0, 0, p.h, p.tex, false, 8, true);
      }
    }
    void time;
  }
  drawBox(r: Renderer, b: BoxProp) {
    const cs = [[-b.hw, -b.hd], [b.hw, -b.hd], [b.hw, b.hd], [-b.hw, b.hd]].map(([lx, ly]) => [b.x + lx * b.c - ly * b.s, b.y + lx * b.s + ly * b.c]);
    for (let e = 0; e < 4; e++) {
      const a = cs[e], q = cs[(e + 1) & 3];
      r.drawQuad(a[0], a[1], b.z0, q[0] - a[0], q[1] - a[1], 0, 0, 0, b.h, e & 1 ? b.tb : b.ta, true, 8, true);
    }
    r.drawQuad(cs[0][0], cs[0][1], b.z0 + b.h, cs[1][0] - cs[0][0], cs[1][1] - cs[0][1], 0, cs[3][0] - cs[0][0], cs[3][1] - cs[0][1], 0, b.roof, true, 8, true);
  }

  // ------------------------------------------------------------ ground + sky pass
  renderGround(r: Renderer, g: GroundCtx) {
    const { rx, ry, rz, idx, depth } = r;
    const ox = r.ox, oy = r.oy, oz = r.oz;
    const { mat, tidx, shadeM, lw, lp, tpx, tpy, tnx, tny, ttx, tty, ts, tbiome, cloud, water, tAsph, tSide, tGravel, tiles } = this;
    const INV = 1 / TEX;
    const fogRef = r.fogRef, fogStart = r.fogStart + fogRef, fogInv = r.fogInv, fogCol = r.fogCol;
    const farT = fogStart + 1 / fogInv;
    const time = g.time;
    const wave = (time * 9) | 0, wave2 = (time * 4) | 0;
    const windX = time * 22, windY = time * 9;
    const camAbove = oz > CLOUD_Z && g.cloudAlpha > 0.02;
    const cA = g.cloudAlpha;
    const hlOn = g.hlOn, hlx = g.hlx, hly = g.hly, hlc = g.hlc, hls = g.hls;
    const sunAz = this.sunAz, sunE = this.sunE, sunR = this.sunR, sunR2 = sunR * sunR, glow2 = sunR2 * 5.5;
    const mf = this.mtnFar, mn = this.mtnNear;
    const len = this.length;
    const SKY_E = [0, 0.045, 0.1, 0.17, 0.27, 0.42, 0.62, 2];
    const SKY_C = [P.ORANGE, P.SALMON, P.HOTPINK, P.VIOLET, P.DUSK, P.INDIGO, P.NIGHT, P.NIGHT];
    const psx = g.psx, psy = g.psy;
    let i = 0;
    for (let py = 0; py < H; py++) {
      for (let px = 0; px < W; px++, i++) {
        const b = BAYER[((py & 3) << 2) | (px & 3)];
        const dx = rx[i], dy = ry[i], dz = rz[i];
        let col = 0, t = Infinity;
        let ground = false;
        if (dz < -1e-6) {
          t = -oz / dz;
          if (t > farT) { col = fogCol; }
          else {
            ground = true;
            const wx = ox + t * dx, wy = oy + t * dy;
            let lvl = 5, tint = 0;
            if (wx < 0 || wy < 0 || wx >= WORLD || wy >= WORLD) {
              col = water[((((wy * 0.5) | 0) + wave) & 63) * 64 + ((((wx * 0.5) | 0) + wave2) & 63)];
            } else {
              const k = ((wy * INV) | 0) * MAPN + ((wx * INV) | 0);
              let jx = ((wx + (b - 0.5) * 6) * INV) | 0, jy = ((wy + (BAYER[(((py + 2) & 3) << 2) | ((px + 1) & 3)] - 0.5) * 6) * INV) | 0;
              if (jx < 0) jx = 0; else if (jx >= MAPN) jx = MAPN - 1;
              if (jy < 0) jy = 0; else if (jy >= MAPN) jy = MAPN - 1;
              const kk = jy * MAPN + jx;
              const ti = tidx[k];
              let done = false;
              if (ti !== NONE) {
                const qx = wx - tpx[ti], qy = wy - tpy[ti];
                const lat = qx * tnx[ti] + qy * tny[ti];
                const al = lat < 0 ? -lat : lat;
                if (al < EDGE) {
                  done = true;
                  const ixx = ((wx * 0.5) | 0) & 63, iyy = ((wy * 0.5) | 0) & 63;
                  const s = ts[ti] + qx * ttx[ti] + qy * tty[ti];
                  const bi = tbiome[ti];
                  if (al < ROAD_HALF) {
                    col = tAsph[iyy * 64 + ixx];
                    const sm = s - Math.floor(s / 60) * 60;
                    const d20 = al - 20;
                    if (d20 > -1.3 && d20 < 1.3 && sm < 32) col = bi === B_MOUNT ? P.YELLOW : P.LGREY;
                    else if (al > ROAD_HALF - 5.5 && al < ROAD_HALF - 3) col = P.LGREY;
                    if (s >= 0 && s < 18) col = ((Math.floor(lat / 9) + Math.floor(s / 9)) & 1) ? P.WHITE : P.NIGHT;
                    else if (bi === B_CITY && al < ROAD_HALF - 8) { const s7 = s - Math.floor(s / 700) * 700; if (s7 > 300 && s7 < 324 && ((lat / 8) & 1) === 0) col = P.LGREY; }
                    if (s > len - 40 && s < len - 30) col = P.YELLOW;
                  } else if (al < ROAD_HALF + 3) col = bi === B_CITY ? ((((s / 6) | 0) & 1) ? P.YELLOW : P.NIGHT) : P.LGREY;
                  else col = bi === B_CITY || bi === B_PORT ? tSide[iyy * 64 + ixx] : tGravel[iyy * 64 + ixx];
                }
              }
              if (!done) {
                const m = mat[kk] & 0x7f;
                const ixx = ((wx * 0.5) | 0) & 63, iyy = ((wy * 0.5) | 0) & 63;
                if (m === M_WATER) col = water[((iyy + wave) & 63) * 64 + ((ixx + wave2) & 63)];
                else col = tiles[m][iyy * 64 + ixx];
              }
              lvl = shadeM[kk];
              const lwv = lw[kk], lpv = lp[kk];
              const ls = lwv + lpv;
              if (ls > 6) {
                lvl += ((ls * 0.026 + b * 0.9) | 0);
                tint = lpv > lwv ? TINT_P : TINT_W;
              }
              if (hlOn) {
                const ex = wx - hlx, ey = wy - hly;
                const along = ex * hlc + ey * hls;
                if (along > 2 && along < 320) {
                  const lt = ey * hlc - ex * hls;
                  const wdt = 6 + along * 0.32;
                  if (lt < wdt && lt > -wdt) {
                    const add = ((4.4 - along * 0.012 - (lt < 0 ? -lt : lt) / wdt * 1.5 + b) | 0);
                    if (add > 0) { lvl += add; tint = TINT_W; }
                  }
                }
              }
              // cloud shadow
              const cd = cloud[((((wy + windY + 380) * 0.0416) | 0) & 255) * 256 + ((((wx + windX + 900) * 0.0416) | 0) & 255)];
              if (cd > 150) lvl -= cd > 205 ? 2 : 1;
            }
            if (lvl < 0) lvl = 0; else if (lvl > 15) lvl = 15;
            col = LUT[(tint << 9) | (lvl << 5) | col];
            const f = (t - fogStart) * fogInv;
            if (f > 0) col = f >= 1 || b < f ? fogCol : LUT[(((8 - f * 4) | 0) << 5) | col];
          }
        }
        if (!ground && dz >= -1e-6) {
          // ------------------ sky
          const l = Math.sqrt(dx * dx + dy * dy + dz * dz);
          const e = dz / l;
          let az = 0, done = false;
          if (e < 0.3) {
            az = Math.atan2(dy, dx);
            const ai = (((az / TAU + 1) * 1024) | 0) & 1023;
            const hn = mn[ai], hf = mf[ai];
            if (e < hn) { col = e > hn - 0.004 ? P.VIOLET : P.INDIGO; done = true; }
            else if (e < hf) { col = e > hf - 0.003 ? P.HOTPINK : P.DUSK; done = true; }
          }
          if (!done) {
            let j = 0;
            while (e > SKY_E[j + 1]) j++;
            const f = (e - SKY_E[j]) / (SKY_E[j + 1] - SKY_E[j]);
            col = b < f ? SKY_C[j + 1] : SKY_C[j];
            if (e < 0.3) {
              let da = az - sunAz; if (da > Math.PI) da -= TAU; else if (da < -Math.PI) da += TAU;
              const de = e - sunE;
              const dd = da * da * 0.9 + de * de;
              if (dd < sunR2) {
                const v = de / sunR;
                const stripe = v < 0 && ((((-v) * 9) | 0) & 1) === 1 && (-v * 9) % 1 < 0.35 + -v * 0.5;
                if (!stripe) col = v > 0.35 ? P.YELLOW : v > -0.1 ? P.ORANGE : v > -0.55 ? P.SALMON : P.HOTPINK;
              } else if (dd < glow2) col = LUT[(TINT_W << 9) | (((10 - (dd / glow2) * 2.5 + b) | 0) << 5) | col];
            } else if (e > 0.32) {
              const h = hashi((az = Math.atan2(dy, dx), (az * 380) | 0), (e * 380) | 0, 7);
              if (h > 0.9965) col = (h > 0.9992 || ((time * 3 + h * 900) | 0) % 7 === 0) ? P.WHITE : P.PALE;
            }
            if (dz > 0 && oz < CLOUD_Z) {
              const tc = (CLOUD_Z - oz) / dz;
              if (tc < 30000) {
                const cxw = ox + tc * dx + windX + 900, cyw = oy + tc * dy + windY + 380;
                const dens = cloud[(((cyw * 0.0416) | 0) & 255) * 256 + (((cxw * 0.0416) | 0) & 255)] / 255;
                const a = (dens - 0.5) * 3.2 * (1 - tc / 30000);
                if (a > b) {
                  let da = Math.atan2(dy, dx) - sunAz; if (da > Math.PI) da -= TAU; else if (da < -Math.PI) da += TAU;
                  const near = da < 0.9 && da > -0.9;
                  col = dens > 0.78 ? (near ? P.SALMON : P.PINK) : dens > 0.66 ? (near ? P.PINK : P.VIOLET) : P.DUSK;
                }
              }
            }
          }
        }
        // ------------------ cloud layer seen from above
        if (camAbove && dz < 0) {
          const tc = (CLOUD_Z - oz) / dz;
          if (tc > 0 && tc < t) {
            const cxw = ox + tc * dx + windX + 900, cyw = oy + tc * dy + windY + 380;
            const dens = cloud[(((cyw * 0.0416) | 0) & 255) * 256 + (((cxw * 0.0416) | 0) & 255)] / 255;
            let a = (dens - 0.52) * 3 * cA;
            if (a > 0) {
              const ex = px - psx, ey = py - psy;
              const dc = Math.sqrt(ex * ex + ey * ey);
              a *= clamp((dc - 24) / 70, 0, 1);
              const b2 = BAYER[(((py + 1) & 3) << 2) | ((px + 2) & 3)];
              if (a > b2) { col = dens > 0.8 ? P.PPINK : dens > 0.68 ? P.PINK : P.VIOLET; t = tc; }
            }
          }
        }
        idx[i] = col; depth[i] = t;
      }
    }
  }
}
