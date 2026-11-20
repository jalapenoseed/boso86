// Camera that blends continuously between TOP, ISO and THIRD-PERSON.
// Top & iso are "telephoto" (tiny FOV, far away) so they read as orthographic;
// third-person is a wide FOV close chase. Every parameter is interpolated —
// pitch, FOV, framing (log-space), yaw-follow weight — so there is never a cut.
import { DEG, lerp, lerpAng, clamp, damp, easeInOut } from './mathx';
import type { Renderer } from './renderer';
import { W, H } from './renderer';
import { P } from './palette';

export const CAM_TOP = 0, CAM_ISO = 1, CAM_3RD = 2;
export const CAM_NAMES = ['TOP', 'ISO', '3RD'];
interface CP { pitch: number; fov: number; frame: number; follow: number; fixYaw: number; look: number; tz: number; clouds: number; zoom: number; }
const P3_DIST = 44;
export const PRESETS: CP[] = [
  { pitch: 68 * DEG, fov: 9 * DEG, frame: 290, follow: 0, fixYaw: 90 * DEG, look: 80, tz: 0, clouds: 0.34, zoom: 0.55 },
  { pitch: 35.26 * DEG, fov: 7 * DEG, frame: 250, follow: 0, fixYaw: 45 * DEG, look: 60, tz: 6, clouds: 0.3, zoom: 0.45 },
  { pitch: 8 * DEG, fov: 62 * DEG, frame: 2 * P3_DIST * Math.tan(31 * DEG), follow: 1, fixYaw: 0, look: 16, tz: 15, clouds: 1, zoom: 0.08 },
];
const copy = (c: CP): CP => ({ ...c });
function mix(a: CP, b: CP, t: number): CP {
  return {
    pitch: lerp(a.pitch, b.pitch, t), fov: lerp(a.fov, b.fov, t),
    frame: Math.exp(lerp(Math.log(a.frame), Math.log(b.frame), t)),
    follow: lerp(a.follow, b.follow, t), fixYaw: lerpAng(a.fixYaw, b.fixYaw, t),
    look: lerp(a.look, b.look, t), tz: lerp(a.tz, b.tz, t), clouds: lerp(a.clouds, b.clouds, t), zoom: lerp(a.zoom, b.zoom, t),
  };
}

export class Camera {
  mode = CAM_ISO;
  cur: CP = copy(PRESETS[CAM_ISO]);
  from: CP = copy(PRESETS[CAM_ISO]);
  t = 1; dur = 1.3;
  tx = 0; ty = 0; tz = 0;
  yawH = 0; yaw = 0;
  x = 0; y = 0; z = 0; dist = 100; fovEff = 1;
  f = [1, 0, 0]; s = [0, -1, 0]; u = [0, 0, 1];
  shake = 0;
  orbit = 0; // extra yaw for cinematic results/title
  distK = 1;
  block: ((x: number, y: number) => boolean) | null = null;
  setMode(m: number, instant = false) {
    if (m === this.mode && this.t >= 1) return;
    this.from = copy(this.cur);
    this.mode = m; this.t = instant ? 1 : 0;
    if (instant) this.cur = copy(PRESETS[m]);
  }
  cycle() { this.setMode((this.mode + 1) % 3); }
  get blending() { return this.t < 1; }
  snap(x: number, y: number, heading: number) { this.tx = x; this.ty = y; this.yawH = heading; }

  update(dt: number, px: number, py: number, pz: number, heading: number, speed: number) {
    if (this.t < 1) {
      this.t = Math.min(1, this.t + dt / this.dur);
      this.cur = mix(this.from, PRESETS[this.mode], easeInOut(this.t));
    } else this.cur = copy(PRESETS[this.mode]);
    const c = this.cur;
    this.yawH = lerpAng(this.yawH, heading, damp(4.5, dt));
    this.yaw = lerpAng(c.fixYaw + this.orbit, this.yawH + this.orbit, c.follow);
    const sp = clamp(speed / 400, 0, 1.4);
    const la = c.look * clamp(speed / 260, 0, 1.2);
    const gx = px + Math.cos(heading) * la, gy = py + Math.sin(heading) * la, gz = pz * 0.6 + c.tz;
    const k = damp(lerp(7, 16, c.follow), dt);
    this.tx += (gx - this.tx) * k; this.ty += (gy - this.ty) * k; this.tz += (gz - this.tz) * k;
    const frame = c.frame * (1 + c.zoom * sp);
    this.dist = frame / (2 * Math.tan(c.fov / 2));
    this.fovEff = c.fov * (1 + 0.16 * sp * c.follow);
    const cp = Math.cos(c.pitch), spp = Math.sin(c.pitch);
    const cy = Math.cos(this.yaw), sy = Math.sin(this.yaw);
    this.f = [cp * cy, cp * sy, -spp];
    this.s = [sy, -cy, 0];
    this.u = [spp * cy, spp * sy, cp];
    // third-person camera collision: pull in when a building sits between bike and lens
    let ds = 1;
    if (this.block && c.follow > 0.3) {
      for (let k = 1; k <= 12; k++) {
        const fr = k / 12;
        if (this.block(this.tx - this.f[0] * this.dist * fr, this.ty - this.f[1] * this.dist * fr)) { ds = Math.max(0.12, (k - 1.5) / 12); break; }
      }
      ds = lerp(1, ds, clamp((c.follow - 0.3) / 0.5, 0, 1));
    }
    this.distK = ds < this.distK ? ds : lerp(this.distK, ds, damp(2.5, dt));
    this.dist *= this.distK;
    this.x = this.tx - this.f[0] * this.dist;
    this.y = this.ty - this.f[1] * this.dist;
    this.z = Math.max(5, this.tz - this.f[2] * this.dist);
    this.shake = Math.max(0, this.shake - dt * 18);
  }
  apply(r: Renderer, shakeOn: boolean) {
    let ox = this.x, oy = this.y, oz = this.z;
    if (this.shake > 0 && shakeOn) {
      const wpp = (this.dist * Math.tan(this.fovEff / 2)) / (H / 2);
      const a = (Math.random() - 0.5) * this.shake * wpp, b = (Math.random() - 0.5) * this.shake * wpp;
      ox += this.s[0] * a + this.u[0] * b; oy += this.s[1] * a + this.u[1] * b; oz += this.u[2] * b;
    }
    r.setCamera(ox, oy, oz, this.f, this.s, this.u, this.fovEff);
    const fl = this.cur.follow;
    const start = lerp(30000, 650, Math.pow(fl, 0.5));
    r.setFog(start, start + 2900, this.dist, P.DUSK);
    void W;
  }
}
