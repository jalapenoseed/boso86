// Race session: bikes, rivals, boss, traffic, cops & alert, combat, combos, VFX.
import { P, TINT_W, TINT_P } from './palette';
import { RNG, TAU, clamp, lerp, angDiff, damp, fmtInt } from './mathx';
import type { Renderer, V3 } from './renderer';
import { W, H } from './renderer';
import { World, SURF_ROAD, SURF_SIDE, SURF_OFF, SURF_WATER, SURF_SOLID, ROAD_HALF, EDGE, GroundCtx } from './world';
import { ModelLib, makeRemap, LEAN_STEP, BIKE_PIPE, BIKE_TAIL } from './models';
import type { StackModel } from './voxel';
import { Camera, CAM_3RD } from './camera';
import type { AudioSys } from './audio';
import type { Input } from './input';

export type Mode = 'run' | 'free' | 'attract';
export interface Settings { music: boolean; sfx: number; crt: boolean; shake: boolean; cam: number; }

const GRAV = 430, MAX_ROAD = 400, MAX_OFF = 170;
export const LAPS = 3;

interface Gang { name: string; remap: Uint8Array; trail: number; }
export const GANG_PLAYER: Gang = { name: 'MIDNIGHT HURRICANE', remap: makeRemap(P.RED, P.YELLOW, P.WHITE), trail: P.RED };
const GANG_ORCHID: Gang = { name: 'NEON ORCHIDS', remap: makeRemap(P.VIOLET, P.PINK, P.INDIGO), trail: P.HOTPINK };
const GANG_KAMI: Gang = { name: 'KAMINARI', remap: makeRemap(P.ROYAL, P.SKY, P.TEAL), trail: P.RED };
const GANG_BOSS: Gang = { name: 'NEON ORCHIDS', remap: makeRemap(P.NIGHT, P.YELLOW, P.DRED), trail: P.YELLOW };

type AtkType = 'punch' | 'kick' | 'bat';
interface Atk { type: AtkType; side: number; t: number; hit: boolean; tele: number; }
interface Trick { name: string; t: number; dur: number; pts: number; pose: string; }

export class Bike {
  x = 0; y = 0; z = 0; vx = 0; vy = 0; vz = 0; kx = 0; ky = 0;
  heading = 0; speed = 0; steerIn = 0; throttle = 0; brake = 0;
  drift = false; boosting = false; driftT = 0;
  lean = 0; wheelie = false; wb = 0; wAng = 0;
  air = false; airT = 0; airTrick: Trick | null = null; airTricksDone: string[] = []; onRamp = -1;
  hp = 40; maxHp = 40; name = ''; gang: Gang = GANG_ORCHID; isPlayer = false; isBoss = false; ai = true;
  state: 'ride' | 'crash' | 'out' = 'ride'; crashT = 0; spin = 0; out = false;
  rx = 0; ry = 0; rz = 0; rvx = 0; rvy = 0; rvz = 0;
  invuln = 0; flash = 0; wobble = 0;
  atk: Atk | null = null; atkCd = 0;
  idx = 0; prevIdx = 0; lat = 0; sT = 0; lap = 0; prog = 0; finished = false; finishOrder = 0;
  laneT = 0; laneWant = 0; skill = 0.92; aggro = 0.5; think = 0; respawnT = 0;
  trail = new Float32Array(3 * 18); trailN = 0; trailT = 0;
  crimeT = 0; kaitoCd = 0; flagT = 0; flagCd = 0; wrongT = 0; smokeT = 0; light = 0;
  scale = 1;
  get fx() { return Math.cos(this.heading); }
  get fy() { return Math.sin(this.heading); }
}

class Car {
  x = 0; y = 0; z = 0; heading = 0; speed = 160; s = 0; lane = 0; laneT = 0;
  m: StackModel; remap: Uint8Array; cop = false; chase = false; excl = 0; ques = 0;
  hl = 22; hw = 10; prevLx = 0; hitCd = 0; smashed = false; vx = 0; vy = 0; vz = 0; spin = 0; smashT = 0; idx = 0;
  constructor(m: StackModel, remap: Uint8Array) { this.m = m; this.remap = remap; }
}

interface Part { x: number; y: number; z: number; vx: number; vy: number; vz: number; life: number; max: number; kind: number; col: number; size: number; }
interface Pop { x: number; y: number; z: number; text: string; col: number; t: number; max: number; kind: number; }
interface Msg { text: string; col: number; t: number; max: number; sc: number; y: number; sub?: string; }

export class Combo {
  items: { name: string; pts: number; n: number }[] = [];
  base = 0; mult = 0; t = 0;
  holds = new Map<string, { name: string; pts: number; n: number }>();
  get active() { return this.items.length > 0; }
  add(name: string, pts: number) {
    let reps = 0;
    for (const it of this.items) if (it.name === name) reps += it.n;
    const p = pts * Math.max(0.25, 1 - reps * 0.2);
    const last = this.items[this.items.length - 1];
    if (last && last.name === name && !this.holds.has(name)) { last.n++; last.pts += p; }
    else this.items.push({ name, pts: p, n: 1 });
    this.base += p; this.mult = Math.min(30, this.mult + 1); this.t = 2.4;
    return p;
  }
  hold(key: string, name: string, rate: number, dt: number, start: number) {
    let h = this.holds.get(key);
    if (!h) { h = { name, pts: start, n: 1 }; this.items.push(h); this.holds.set(key, h); this.base += start; this.mult = Math.min(30, this.mult + 1); }
    h.pts += rate * dt; this.base += rate * dt; this.t = 2.4;
    return rate * dt;
  }
  release(key: string) { if (this.holds.delete(key)) this.t = 2.4; }
  update(dt: number) {
    if (!this.items.length || this.holds.size) return 0;
    this.t -= dt;
    if (this.t <= 0) { const total = Math.floor(this.base) * this.mult; this.clear(); return total; }
    return 0;
  }
  clear() { this.items = []; this.base = 0; this.mult = 0; this.t = 0; this.holds.clear(); }
  lines(maxLen = 58) {
    const parts = this.items.map((i) => i.name + (i.n > 1 ? ' X' + i.n : ''));
    const lines: string[] = [];
    let cur = '';
    for (const p of parts) {
      const add = cur ? cur + ' + ' + p : p;
      if (add.length > maxLen) { lines.push(cur + ' +'); cur = p; } else cur = add;
    }
    if (cur) lines.push(cur);
    return lines.slice(-3);
  }
}

const RIVAL_NAMES = ['RYO', 'MAKI', 'JIN', 'SABU', 'YUKI', 'GORO'];

export class Game {
  mode: Mode;
  world: World; md: ModelLib; audio: AudioSys; input: Input; cam = new Camera(); settings: Settings;
  rng = new RNG(Date.now() & 0xffff);
  bikes: Bike[] = []; player!: Bike; boss: Bike | null = null; cars: Car[] = [];
  parts: Part[] = []; pops: Pop[] = []; msgs: Msg[] = [];
  rings: { x: number; y: number; t: number }[] = [];
  skids = new Float32Array(3 * 700); skidN = 0; skidI = 0;
  phase: 'count' | 'race' | 'done' | 'dead' = 'count'; phaseT = 0;
  time = 0; raceT = 0; timeLeft = 170;
  score = 0; combo = new Combo(); bestCombo = 0; lastLand = 0; lastLandT = 0;
  special = 0; specialReady = false; boost = 100; kami = 0; kos = 0; bossKO = false; nearMisses = 0; copsEvaded = 0;
  alert = { mode: 0, t: 0 };
  hitstop = 0; slow = 1; slowT = 0; redFlash = 0; whiteFlash = 0;
  place = 1; finishPlace = 0; finishOrder = 0; finishTime = 0; endReason = '';
  attractT = 0; weave: number[] = []; lastSteerSign = 0;
  rocketWindow = false; maxSpeed = 0; lettersGot = 0;
  private A: V3 = { x: 0, y: 0, z: 0 };

  constructor(world: World, md: ModelLib, audio: AudioSys, input: Input, mode: Mode, settings: Settings) {
    this.world = world; this.md = md; this.audio = audio; this.input = input; this.mode = mode; this.settings = settings;
    for (const l of world.letters) l.got = false;
    this.setup();
  }

  // ------------------------------------------------------------ setup
  private setup() {
    const w = this.world, N = w.N;
    const nR = this.mode === 'free' ? 5 : 6;
    const slots = nR + 1;
    const playerSlot = this.mode === 'run' ? 5 : 0;
    let r = 0;
    for (let k = 0; k < slots; k++) {
      const b = new Bike();
      const row = Math.floor(k / 2), col = k % 2;
      const back = this.mode === 'free' ? -k * 60 : 26 + row * 38;
      const idx = Math.round((N - back / w.spacing) % N + N) % N;
      const lat = this.mode === 'free' ? (k % 3 - 1) * 36 : col ? -22 : 22;
      const p = w.trackPos(idx, lat);
      b.x = p.x; b.y = p.y; b.heading = p.yaw; b.idx = idx; b.prevIdx = idx; b.laneT = lat; b.laneWant = lat;
      if (k === playerSlot) {
        b.isPlayer = true; b.ai = this.mode === 'attract'; b.name = 'KAZE'; b.gang = GANG_PLAYER; b.hp = b.maxHp = 100; b.skill = 1;
        this.player = b;
      } else {
        const isBoss = k === 0 && this.mode !== 'attract';
        b.isBoss = isBoss;
        b.name = isBoss ? 'TETSU' : RIVAL_NAMES[r++ % RIVAL_NAMES.length];
        b.gang = isBoss ? GANG_BOSS : r % 2 ? GANG_ORCHID : GANG_KAMI;
        b.hp = b.maxHp = isBoss ? 130 : 42;
        b.skill = isBoss ? 1.0 : this.rng.range(0.86, 0.97);
        b.aggro = isBoss ? 1 : this.rng.range(0.25, 0.75);
        b.scale = isBoss ? 1.15 : 1;
        if (isBoss) this.boss = b;
      }
      this.bikes.push(b);
    }
    if (this.mode === 'attract') for (const b of this.bikes) { b.ai = true; }
    // traffic & cops
    const nCars = 14, nCops = this.mode === 'attract' ? 2 : this.mode === 'free' ? 4 : 3;
    const tcols = [P.GREY, P.TEAL, P.CREAM, P.DRED, P.ROYAL, P.OLIVE2, P.WOOD, P.LGREY, P.SALMON];
    for (let k = 0; k < nCars + nCops; k++) {
      const cop = k >= nCars;
      const truck = !cop && this.rng.chance(0.2);
      const c = new Car(cop ? this.md.cop : truck ? this.md.truck : this.md.car,
        cop ? makeRemap(P.ASPH2, P.WHITE, 0) : makeRemap(this.rng.pick(tcols), truck ? this.rng.pick([P.WHITE, P.LGREY, P.CREAM, P.YELLOW]) : this.rng.pick([P.LGREY, P.WHITE, P.GREY, P.CREAM]), 0));
      c.cop = cop; if (truck) { c.hl = 33; c.hw = 11.5; }
      this.spawnCar(c, 500 + k * 380 + this.rng.range(0, 200));
      this.cars.push(c);
    }
    this.cam.block = (x: number, y: number) => this.world.solidAt(x, y);
    this.cam.setMode(this.mode === 'attract' ? this.rng.int(0, 2) : this.settings.cam, true);
    this.cam.snap(this.player.x, this.player.y, this.player.heading);
    this.cam.yawH = this.player.heading;
    this.phase = this.mode === 'attract' ? 'race' : 'count';
    this.phaseT = 0;
    this.timeLeft = this.mode === 'run' ? 185 : 0;
  }
  private spawnCar(c: Car, ahead: number) {
    const w = this.world;
    c.s = ((this.player.sT + ahead) % w.length + w.length) % w.length;
    c.lane = c.laneT = this.rng.pick([-40, 0, 40]);
    c.speed = c.cop ? 200 : this.rng.range(130, 230);
    c.smashed = false; c.z = 0; c.chase = false; c.prevLx = -999;
    this.placeCar(c);
  }
  private placeCar(c: Car) {
    const w = this.world;
    const f = c.s / w.spacing;
    const i0 = Math.floor(f) % w.N, i1 = (i0 + 1) % w.N, u = f - Math.floor(f);
    const x = w.tpx[i0] + (w.tpx[i1] - w.tpx[i0]) * u, y = w.tpy[i0] + (w.tpy[i1] - w.tpy[i0]) * u;
    c.x = x + w.tnx[i0] * c.lane; c.y = y + w.tny[i0] * c.lane;
    c.heading = Math.atan2(w.tty[i0], w.ttx[i0]) + (c.laneT - c.lane) * -0.004;
    c.idx = i0;
  }

  // ------------------------------------------------------------ helpers
  msg(text: string, col: number, max = 1.4, sc = 3, y = 70, sub?: string) {
    this.msgs = this.msgs.filter((m) => m.y !== y);
    this.msgs.push({ text, col, t: 0, max, sc, y, sub });
  }
  pop(x: number, y: number, z: number, text: string, col: number, kind = 0, max = 0.9) { this.pops.push({ x, y, z, text, col, t: 0, max, kind }); }
  part(x: number, y: number, z: number, vx: number, vy: number, vz: number, life: number, kind: number, col: number, size: number) {
    if (this.parts.length > 900) this.parts.shift();
    this.parts.push({ x, y, z, vx, vy, vz, life, max: life, kind, col, size });
  }
  sparks(x: number, y: number, z: number, n: number, sp = 160) {
    for (let k = 0; k < n; k++) {
      const a = this.rng.range(0, TAU), e = this.rng.range(0.2, 1.2);
      this.part(x, y, z, Math.cos(a) * sp * e, Math.sin(a) * sp * e, this.rng.range(40, 220), this.rng.range(0.2, 0.55), 1, this.rng.chance(0.5) ? P.YELLOW : P.WHITE, 1);
    }
  }
  trick(name: string, pts: number) {
    if (!this.player.isPlayer || this.mode === 'attract') return;
    const p = this.combo.add(name, pts);
    this.addSpecial(p);
    this.audio.trick();
  }
  private addSpecial(p: number) {
    if (this.kami > 0) return;
    this.special = Math.min(100, this.special + p * 0.022);
    if (this.special >= 100 && !this.specialReady) { this.specialReady = true; this.audio.special(); this.msg('SPECIAL!', P.YELLOW, 1.2, 3, 92); }
  }
  get playerSpeedKmh() { return Math.abs(this.player.speed) * 0.45; }
  get gear() {
    const s = Math.abs(this.player.speed);
    const g = [0, 70, 140, 215, 295, 380, 9999];
    let k = 0; while (s > g[k + 1]) k++;
    return Math.min(6, k + 1);
  }
  private rpm(b: Bike) {
    const s = Math.abs(b.speed);
    const g = [0, 70, 140, 215, 295, 380, 520];
    let k = 0; while (k < 5 && s > g[k + 1]) k++;
    return 0.22 + 0.78 * clamp((s - g[k]) / (g[k + 1] - g[k]), 0, 1);
  }
  goals() {
    const all = this.world.letters.every((l) => l.got);
    const g: { text: string; done: boolean }[] = [];
    if (this.mode === 'run') g.push({ text: 'FINISH 1ST PLACE', done: this.finishPlace === 1 });
    g.push({ text: 'HIGH SCORE ' + fmtInt(this.mode === 'run' ? 40000 : 60000), done: this.score >= (this.mode === 'run' ? 40000 : 60000) });
    g.push({ text: 'COLLECT T-O-K-K-O', done: all });
    g.push({ text: this.mode === 'run' ? 'K.O. BOSS TETSU' : 'K.O. 5 RIVALS', done: this.mode === 'run' ? this.bossKO : this.kos >= 5 });
    g.push({ text: 'SICK COMBO 8,000', done: this.bestCombo >= 8000 });
    if (this.mode === 'free') g.push({ text: 'EVADE THE COPS', done: this.copsEvaded > 0 });
    return g;
  }

  // ------------------------------------------------------------ update
  update(dtRaw: number) {
    this.time += dtRaw;
    if (this.hitstop > 0) { this.hitstop -= dtRaw; this.updateCam(dtRaw * 0.2); return; }
    if (this.slowT > 0) { this.slowT -= dtRaw; this.slow = lerp(this.slow, 0.3, damp(12, dtRaw)); } else this.slow = lerp(this.slow, 1, damp(5, dtRaw));
    const dt = dtRaw * this.slow;
    this.phaseT += dtRaw;
    this.redFlash = Math.max(0, this.redFlash - dtRaw * 2.5);
    this.whiteFlash = Math.max(0, this.whiteFlash - dtRaw * 4);
    const p = this.player;

    if (this.phase === 'count') {
      const n = 3 - Math.floor(this.phaseT);
      const prevN = 3 - Math.floor(this.phaseT - dtRaw);
      if (this.phaseT - dtRaw <= 0 || n !== prevN) {
        if (n > 0) { this.audio.count(false); this.msg(String(n), P.WHITE, 0.9, 6, 74); }
      }
      if (this.phaseT >= 3) {
        this.phase = 'race'; this.phaseT = 0; this.audio.count(true); this.msg('GO!!', P.YELLOW, 1, 6, 74, '夜露死苦!');
        if (this.input.thr() > 0.5) { this.boost = Math.min(100, this.boost + 25); p.speed = 230; this.trick('ROCKET START', 500); }
      }
      // rev in place
      const rev = this.input.thr();
      this.audio.engine(0.25 + rev * 0.7 * (0.8 + Math.sin(this.time * 30) * 0.2), rev, true, 0.6, 0.4, 0);
      for (const b of this.bikes) { this.track(b); if (this.rng.chance(0.3)) this.exhaust(b, 0.5); }
      this.updateParts(dtRaw);
      this.updateCam(dtRaw);
      this.updateMsgs(dtRaw);
      return;
    }
    if (this.phase === 'race' && this.mode === 'run') {
      this.raceT += dt;
      this.timeLeft -= dt;
      if (this.timeLeft <= 0) { this.endRace('TIME UP'); }
    }
    if (this.phase === 'race' && !p.ai) this.controlPlayer(dt);
    for (const b of this.bikes) {
      if (b.ai && b.state === 'ride') this.aiBike(b, dt);
      this.physBike(b, dt);
      this.track(b);
    }
    this.combat(dt);
    this.updateCars(dt);
    this.updateCops(dt);
    this.collisions();
    if (!p.ai) this.collect();
    // ranking
    let ahead = 0;
    for (const b of this.bikes) if (b !== p && !b.out && (b.finished ? !p.finished || b.finishOrder < p.finishOrder : b.prog > p.prog)) ahead++;
    if (!p.finished) this.place = ahead + 1;
    // combo landing
    const landed = this.combo.update(dt);
    if (landed > 0) {
      this.score += landed;
      if (landed > this.bestCombo) this.bestCombo = landed;
      this.lastLand = landed; this.lastLandT = 1.6;
      this.audio.land(landed > 5000);
      this.boost = Math.min(100, this.boost + Math.min(25, landed / 400));
    }
    this.lastLandT = Math.max(0, this.lastLandT - dt);
    if (!this.combo.active && this.special < 100 && this.kami <= 0) this.special = Math.max(0, this.special - dt * 2);
    if (this.kami > 0) {
      this.kami -= dt; this.special = Math.max(0, (this.kami / 5) * 100);
      if (this.kami <= 0) { this.special = 0; this.specialReady = false; }
    }
    if (!this.boostHeld()) this.boost = Math.min(100, this.boost + dt * 5);
    if (p.state === 'ride' && Math.abs(p.speed) > this.maxSpeed) this.maxSpeed = Math.abs(p.speed);
    // HP regen
    if (p.state === 'ride' && p.hp > 0 && p.hp < p.maxHp && this.redFlash <= 0) p.hp = Math.min(p.maxHp, p.hp + dt * 1.2);
    this.updateParts(dt);
    this.updateMsgs(dtRaw);
    this.updateAudio();
    this.updateCam(dtRaw);
    if (this.mode === 'attract' || this.phase === 'done') {
      this.attractT += dtRaw;
      if (this.attractT > 5.5) { this.attractT = 0; this.cam.cycle(); }
      if (this.phase === 'done') this.cam.orbit += dtRaw * 0.25;
    }
  }
  private boostHeld() { return this.player.boosting; }

  endRace(reason: string) {
    if (this.phase !== 'race') return;
    this.phase = 'done'; this.phaseT = 0; this.endReason = reason;
    const landed = Math.floor(this.combo.base) * this.combo.mult;
    if (landed > 0) { this.score += landed; if (landed > this.bestCombo) this.bestCombo = landed; }
    this.combo.clear();
    this.player.ai = true; this.player.skill = 0.9;
    this.finishTime = this.raceT;
    this.msg(reason, reason === 'TIME UP' ? P.RED : P.YELLOW, 3, 5, 74);
    this.audio.lap();
    for (let k = 0; k < 60; k++) this.part(this.player.x, this.player.y, 30, this.rng.range(-120, 120), this.rng.range(-120, 120), this.rng.range(60, 260), 2.5, 5, this.rng.pick([P.HOTPINK, P.LIME, P.YELLOW, P.SKY, P.WHITE]), 1.2);
  }

  // ------------------------------------------------------------ player control
  private controlPlayer(dt: number) {
    const p = this.player, inp = this.input;
    if (p.state !== 'ride') { p.throttle = 0; p.brake = 0; p.boosting = false; return; }
    p.steerIn = -inp.steer();
    p.throttle = inp.thr(); p.brake = inp.brk();
    const steerAbs = Math.abs(p.steerIn);
    const wantDrift = inp.held('drift') && p.speed > 140 && steerAbs > 0.3 && !p.air && !p.wheelie;
    if (wantDrift && !p.drift) p.driftT = 0;
    p.drift = wantDrift;
    // boost / kamikaze
    if (inp.hit('boost') && this.special >= 100 && this.kami <= 0) {
      this.kami = 5; this.audio.special(); this.audio.boost();
      this.msg('KAMIKAZE!!', P.HOTPINK, 1.6, 4, 74, '特攻');
      this.trick('KAMIKAZE', 1000); this.whiteFlash = 1; this.cam.shake = 6; p.crimeT = 5;
    }
    const wasB = p.boosting;
    p.boosting = (inp.held('boost') && this.boost > 0 && !p.air) || this.kami > 0;
    if (p.boosting && this.kami <= 0) this.boost = Math.max(0, this.boost - dt * 32);
    if (p.boosting && !wasB) this.audio.boost();
    // weave (jakou) detection
    const sg = p.steerIn > 0.6 ? 1 : p.steerIn < -0.6 ? -1 : 0;
    if (sg && sg !== this.lastSteerSign && p.speed > 180) {
      this.weave.push(this.time); this.weave = this.weave.filter((t) => this.time - t < 1.8);
      if (this.weave.length >= 5) { this.trick('JAKOU WEAVE', 300); this.weave = []; }
    }
    if (sg) this.lastSteerSign = sg;
    // tricks & attacks
    if (p.air) {
      if (!p.airTrick) {
        let t: Trick | null = null;
        if (inp.hit('punch')) t = { name: 'SUPERMAN', t: 0, dur: 0.5, pts: 700, pose: 'superman' };
        else if (inp.hit('kick')) t = { name: 'NO-FOOTER', t: 0, dur: 0.42, pts: 600, pose: 'nofoot' };
        else if (inp.hit('flag')) t = { name: 'BANZAI FLAG', t: 0, dur: 0.5, pts: 900, pose: 'flag' };
        if (t) { if (p.airTricksDone.includes(t.name)) t.pts *= 0.5; p.airTrick = t; this.audio.whiff(); }
      }
    } else if (p.wheelie) {
      if (inp.hit('wheelie')) this.endWheelie(p, false);
    } else {
      if (inp.hit('punch') && p.atkCd <= 0) this.startAtk(p, 'punch', this.pickSide(p));
      else if (inp.hit('kick') && p.atkCd <= 0) this.startAtk(p, 'kick', this.pickSide(p));
      else if (inp.hit('wheelie') && p.speed > 90 && !p.atk) { p.wheelie = true; p.wb = -0.25; this.audio.whiff(); }
      if (inp.hit('flag') && p.flagCd <= 0) { p.flagT = 0.7; p.flagCd = 1.1; this.trick('FLAG WAVE', 150); }
    }
    if (inp.hit('kaito') && p.kaitoCd <= 0) {
      p.kaitoCd = 1.5; this.audio.kaito(); p.crimeT = 3;
      this.rings.push({ x: p.x, y: p.y, t: 0 });
      this.trick('KAITO CALL', 220);
      this.pop(p.x, p.y, 34, 'BRAP BRAP BRAAAP!', P.PINK, 1, 1.1);
    }
    // wheelie balance
    if (p.wheelie) {
      const inpB = p.throttle - p.brake;
      p.wb += (p.wb * 1.5 + (Math.sin(this.time * 2.3) * 0.5 + Math.sin(this.time * 5.1) * 0.3) + inpB * 2.4) * dt;
      p.wAng = 26 + p.wb * 22;
      this.combo.hold('wheelie', 'WHEELIE', 260, dt, 100);
      this.addSpecial(260 * dt);
      p.crimeT = Math.max(p.crimeT, 0.4);
      if (p.wb > 1) this.crash(p, 'LOOPED OUT');
      else if (p.wb < -1) this.endWheelie(p, false);
    }
    // drift trick
    if (p.drift) {
      p.driftT += dt;
      if (p.driftT > 0.35) { this.combo.hold('drift', 'DRIFT', 320, dt, 120); this.addSpecial(320 * dt); }
    } else this.combo.release('drift');
  }
  private endWheelie(b: Bike, bail: boolean) {
    b.wheelie = false; this.combo.release('wheelie');
    if (!bail) { this.audio.thump(); this.part(b.x + b.fx * 9, b.y + b.fy * 9, 1, 0, 0, 20, 0.5, 4, P.LGREY, 3); }
  }
  private pickSide(p: Bike) {
    if (this.input.held('left')) return 1;
    if (this.input.held('right')) return -1;
    let best = 1e9, side = -1;
    const lx = -p.fy, ly = p.fx;
    for (const b of this.bikes) {
      if (b === p || b.state !== 'ride') continue;
      const dx = b.x - p.x, dy = b.y - p.y;
      const d = dx * dx + dy * dy;
      if (d < 60 * 60 && d < best) { best = d; side = dx * lx + dy * ly > 0 ? 1 : -1; }
    }
    for (const c of this.cars) {
      const dx = c.x - p.x, dy = c.y - p.y;
      const d = dx * dx + dy * dy;
      if (d < 50 * 50 && d < best) { best = d; side = dx * lx + dy * ly > 0 ? 1 : -1; }
    }
    return side;
  }
  private startAtk(b: Bike, type: AtkType, side: number) {
    b.atk = { type, side, t: 0, hit: false, tele: b.isPlayer ? 0 : type === 'bat' ? 0.32 : 0.24 };
    b.atkCd = type === 'punch' ? 0.34 : type === 'kick' ? 0.55 : 0.8;
    if (b.isPlayer) this.audio.whiff();
  }

  // ------------------------------------------------------------ AI
  private aiBike(b: Bike, dt: number) {
    const w = this.world, N = w.N, p = this.player;
    const look = Math.round(16 + Math.abs(b.speed) * 0.065);
    b.think -= dt;
    if (b.think <= 0) {
      b.think = this.rng.range(0.3, 0.8);
      let want = b.laneWant;
      if (this.rng.chance(0.15)) want = this.rng.pick([-40, 0, 40]);
      // aggression: ride alongside the player
      if (!b.isPlayer && p.state === 'ride' && !p.ai) {
        const d = Math.hypot(p.x - b.x, p.y - b.y);
        if (d < 260 && this.rng.chance(b.aggro)) want = clamp(p.lat + (b.lat > p.lat ? 15 : -15), -48, 48);
      }
      b.laneWant = want;
    }
    // traffic avoidance every frame (look-ahead scales with closing speed)
    const L = w.length;
    const ahead = 70 + Math.max(0, b.speed - 120) * 1.15;
    const blocked = (lane: number) => {
      for (const c of this.cars) {
        if (c.smashed) continue;
        let d = c.s - b.sT; if (d < -L / 2) d += L; else if (d > L / 2) d -= L;
        if (d > -c.hl - 12 && d < ahead + c.hl && Math.abs(c.lane - lane) < c.hw + 15) return true;
      }
      return false;
    };
    let lane = b.laneWant;
    let jam = false;
    if (blocked(lane)) {
      const opts = [-44, -22, 0, 22, 44].filter((l) => !blocked(l));
      if (opts.length) lane = opts.reduce((a2, l) => (Math.abs(l - b.lat) < Math.abs(a2 - b.lat) ? l : a2), opts[0]);
      else jam = true;
    }
    b.laneT = lane;
    const j = (b.idx + Math.round(look * (Math.abs(b.laneT - b.lat) > 10 ? 0.55 : 1))) % N;
    const tp = w.trackPos(j, b.laneT);
    const desired = Math.atan2(tp.y - b.y, tp.x - b.x);
    const diff = angDiff(b.heading, desired);
    b.steerIn = clamp(diff * 2.8, -1, 1);
    // target speed
    const curv = Math.abs(angDiff(w.heading(b.idx), w.heading((b.idx + 45) % N)));
    let ts = MAX_ROAD * b.skill * (1 - Math.min(0.4, curv * 0.55));
    if (!b.isPlayer && this.mode === 'run' && !p.ai) ts += clamp((p.prog - b.prog) * 0.07, -70, b.isBoss ? 160 : 120);
    if (!b.isPlayer && this.mode === 'free') ts = Math.min(ts, Math.abs(p.speed) + 60 + clamp((p.prog - b.prog) * 0.08, -100, 200));
    if (jam) ts = Math.min(ts, 150);
    b.throttle = b.speed < ts ? 1 : 0;
    b.brake = b.speed > ts + 50 ? (jam ? 1 : 0.6) : 0;
    b.drift = false; b.boosting = false;
    // attack
    if (!b.isPlayer && !b.atk && b.atkCd <= 0 && p.state === 'ride' && p.invuln <= 0 && !p.ai) {
      const dx = p.x - b.x, dy = p.y - b.y;
      const lx = dx * b.fx + dy * b.fy, ly = dy * b.fx - dx * b.fy;
      const reach = b.isBoss ? 28 : 21;
      if (Math.abs(lx) < 13 && Math.abs(ly) > 4 && Math.abs(ly) < reach && this.rng.chance(dt * (1.5 + b.aggro * 3))) {
        this.startAtk(b, b.isBoss && this.rng.chance(0.6) ? 'bat' : this.rng.chance(0.65) ? 'punch' : 'kick', ly > 0 ? 1 : -1);
      }
    }
  }

  // ------------------------------------------------------------ physics
  private physBike(b: Bike, dt: number) {
    const w = this.world;
    b.invuln = Math.max(0, b.invuln - dt); b.flash = Math.max(0, b.flash - dt); b.wobble = Math.max(0, b.wobble - dt);
    b.atkCd = Math.max(0, b.atkCd - dt); b.crimeT = Math.max(0, b.crimeT - dt); b.kaitoCd = Math.max(0, b.kaitoCd - dt);
    b.flagT = Math.max(0, b.flagT - dt); b.flagCd = Math.max(0, b.flagCd - dt);
    if (b.state !== 'ride') { this.physCrash(b, dt); return; }
    const surf = w.surface(b.x, b.y, b.idx);
    const onRoad = surf === SURF_ROAD || surf === SURF_SIDE;
    const isP = b.isPlayer && !b.ai;
    let maxS = (onRoad ? MAX_ROAD : MAX_OFF) * (b.ai ? b.skill : 1);
    if (b.boosting) maxS += 130;
    if (b.isPlayer && this.kami > 0) maxS += 170;
    if (b.wheelie) maxS *= 0.95;
    if (b.ai && !b.isPlayer && this.mode === 'run') maxS += 140;
    if (!b.air) {
      let acc = 0;
      if (b.throttle > 0 && b.speed < maxS && !b.wheelie) acc += b.throttle * (230 * (1 - b.speed / (maxS * 1.15)) + 50);
      if (b.boosting) acc += 320;
      if (b.brake > 0) acc -= b.speed > 0 ? 440 * b.brake : 110 * b.brake;
      acc -= b.speed * 0.22;
      if (b.speed > maxS) acc -= (b.speed - maxS) * 2.2;
      if (b.drift) acc -= b.speed * 0.25;
      b.speed += acc * dt;
      if (b.speed < -70) b.speed = -70;
      const sp = Math.abs(b.speed);
      const base = 2.5 - Math.min(sp / 520, 1) * 1.25;
      let turn = b.steerIn * base * Math.min(1, sp / 50) * (b.drift ? 1.6 : 1) * (b.wheelie ? 0.55 : 1);
      if (b.speed < 0) turn = -turn;
      if (b.wobble > 0) turn += Math.sin(this.time * 34) * b.wobble * 1.2;
      b.heading += turn * dt;
      b.lean = lerp(b.lean, clamp(turn * 0.32 * Math.min(1, sp / 140), -0.62, 0.62), damp(9, dt));
    } else {
      b.heading += b.steerIn * 0.5 * dt;
      b.airT += dt;
      if (b.airTrick) b.airTrick.t += dt;
    }
    const hx = Math.cos(b.heading), hy = Math.sin(b.heading);
    const grip = b.air ? 0 : (b.drift ? 2.2 : 11) * (onRoad ? 1 : 0.55);
    const k = damp(grip, dt);
    b.vx += (hx * b.speed - b.vx) * k; b.vy += (hy * b.speed - b.vy) * k;
    const kd = damp(4.5, dt);
    b.kx -= b.kx * kd; b.ky -= b.ky * kd;
    const nx = b.x + (b.vx + b.kx) * dt, ny = b.y + (b.vy + b.ky) * dt;
    const s2 = w.surface(nx + hx * 9, ny + hy * 9, b.idx);
    if (s2 === SURF_SOLID && b.z < 10) {
      const hard = Math.abs(b.speed) > 170 && !(b.isPlayer && this.kami > 0);
      if (hard && b.invuln <= 0) { this.crash(b, 'WALL'); return; }
      b.speed *= -0.35; b.vx *= -0.35; b.vy *= -0.35;
      if (isP) { this.audio.scrape(); this.sparks(b.x + hx * 9, b.y + hy * 9, 6, 6, 90); this.cam.shake = 3; }
    } else { b.x = nx; b.y = ny; }
    if (s2 === SURF_WATER && b.z < 4) { this.crash(b, 'SPLASH'); return; }
    // ramps
    let onR = -1;
    for (let r = 0; r < w.ramps.length; r++) {
      const rp = w.ramps[r];
      const dx = b.x - rp.x, dy = b.y - rp.y;
      if (dx * dx + dy * dy > 90 * 90) continue;
      const lx = dx * rp.c + dy * rp.s, ly = dy * rp.c - dx * rp.s;
      const fwd = b.vx * rp.c + b.vy * rp.s;
      if (!b.air && lx >= 0 && lx <= rp.len && Math.abs(ly) <= rp.hw && fwd > 40) { onR = r; b.z = (lx / rp.len) * rp.h; }
      else if (b.onRamp === r && lx > rp.len && !b.air) {
        b.air = true; b.airT = 0; b.vz = Math.max(140, fwd * 0.46); b.z = rp.h; b.airTrick = null; b.airTricksDone = [];
        if (b.wheelie) this.endWheelie(b, false);
      }
    }
    if (onR < 0 && b.onRamp >= 0 && !b.air) { b.air = true; b.airT = 0; b.vz = 0; b.airTrick = null; b.airTricksDone = []; }
    b.onRamp = onR;
    if (b.air) {
      b.vz -= GRAV * dt; b.z += b.vz * dt;
      if (isP) this.combo.hold('air', 'AIR', 500, dt, 200);
      if (isP && b.airTrick && b.airTrick.t >= b.airTrick.dur) {
        this.trick(b.airTrick.name, b.airTrick.pts); b.airTricksDone.push(b.airTrick.name); b.airTrick = null;
      }
      if (b.z <= 0) {
        b.z = 0; b.air = false; b.vz = 0;
        if (isP) {
          this.combo.release('air');
          if (b.airTrick) { this.crash(b, 'BAILED TRICK'); return; }
          if (b.airT > 0.95) this.trick('BIG AIR', 600);
          this.audio.thump(); this.cam.shake = 2.5;
        }
        for (let q = 0; q < 6; q++) this.part(b.x, b.y, 1, this.rng.range(-60, 60), this.rng.range(-60, 60), 20, 0.5, 4, P.LGREY, 3);
      }
    }
    // offroad dust, drift smoke, skids
    const sp = Math.abs(b.speed);
    b.smokeT -= dt;
    if (b.smokeT <= 0) {
      b.smokeT = 0.05;
      if (surf === SURF_OFF && sp > 60 && !b.air) this.part(b.x - hx * 9, b.y - hy * 9, 2, -hx * 40 + this.rng.range(-20, 20), -hy * 40 + this.rng.range(-20, 20), 30, 0.6, 4, this.rng.chance(0.5) ? P.BROWN : P.OLIVE, 3);
      if (b.drift) {
        this.part(b.x - hx * 9, b.y - hy * 9, 2, this.rng.range(-20, 20), this.rng.range(-20, 20), 25, 0.8, 0, P.LGREY, 4);
      }
      this.exhaust(b, b.throttle);
    }
    if ((b.drift || (b.brake > 0.5 && sp > 120)) && !b.air) this.skid(b.x - hx * 8, b.y - hy * 8, b.heading);
    // boost flames
    if ((b.boosting || (b.isPlayer && this.kami > 0)) && this.rng.chance(0.8)) {
      for (const sd of [-1, 1]) {
        const px = b.x + hx * BIKE_PIPE.x - hy * BIKE_PIPE.y * sd, py = b.y + hy * BIKE_PIPE.x + hx * BIKE_PIPE.y * sd;
        this.part(px, py, BIKE_PIPE.z, -hx * 60 + this.rng.range(-15, 15), -hy * 60 + this.rng.range(-15, 15), this.rng.range(10, 50), 0.25, 2, P.YELLOW, this.kami > 0 ? 2.6 : 1.8);
      }
    }
    // tail-light trail
    b.trailT -= dt;
    if (b.trailT <= 0) {
      b.trailT = 0.03;
      const t = b.trail;
      t.copyWithin(3, 0, t.length - 3);
      t[0] = b.x + hx * BIKE_TAIL.x; t[1] = b.y + hy * BIKE_TAIL.x; t[2] = b.z + BIKE_TAIL.z;
      if (sp > 140) b.trailN = Math.min(18, b.trailN + 1); else b.trailN = Math.max(0, b.trailN - 2);
    }
    b.light = w.lightAt(b.x, b.y);
  }
  private exhaust(b: Bike, amt: number) {
    if (this.rng.next() > 0.12 + amt * 0.3) return;
    const hx = Math.cos(b.heading), hy = Math.sin(b.heading);
    const sd = this.rng.chance(0.5) ? 1 : -1;
    const px = b.x + hx * BIKE_PIPE.x - hy * BIKE_PIPE.y * sd, py = b.y + hy * BIKE_PIPE.x + hx * BIKE_PIPE.y * sd;
    this.part(px, py, BIKE_PIPE.z + b.z, b.vx * 0.2 + this.rng.range(-10, 10), b.vy * 0.2 + this.rng.range(-10, 10), this.rng.range(20, 45), 0.6, 0, this.rng.chance(0.6) ? P.GREY : P.LGREY, 1.1);
  }
  private skid(x: number, y: number, yaw: number) {
    const k = this.skidI * 3;
    this.skids[k] = x; this.skids[k + 1] = y; this.skids[k + 2] = yaw;
    this.skidI = (this.skidI + 1) % 700; this.skidN = Math.min(700, this.skidN + 1);
  }
  private physCrash(b: Bike, dt: number) {
    b.crashT += dt;
    const k = damp(1.6, dt);
    b.vx -= b.vx * k; b.vy -= b.vy * k;
    const nx = b.x + b.vx * dt, ny = b.y + b.vy * dt;
    if (this.world.surface(nx, ny) !== SURF_SOLID) { b.x = nx; b.y = ny; } else { b.vx *= -0.3; b.vy *= -0.3; }
    b.spin *= 1 - damp(1.2, dt);
    b.heading += b.spin * dt;
    b.rvz -= GRAV * dt;
    b.rx += b.rvx * dt; b.ry += b.rvy * dt; b.rz += b.rvz * dt;
    if (b.rz < 3) { b.rz = 3; b.rvz = Math.abs(b.rvz) * 0.35; b.rvx *= 0.6; b.rvy *= 0.6; }
    const sp = Math.hypot(b.vx, b.vy);
    if (sp > 60 && this.rng.chance(0.6)) this.sparks(b.x, b.y, 2, 1, 80);
    if (b.crashT > 2.1) {
      if (b.out) { b.state = 'out'; if (this.mode === 'free') { b.respawnT += dt; if (b.crashT > 9) this.reviveRival(b); } return; }
      if (b.isPlayer && b.hp <= 0) { if (this.phase === 'race') { this.phase = 'dead'; this.phaseT = 0; this.audio.gameOver(); this.audio.silenceEngine(); } return; }
      this.respawn(b);
    }
  }
  private reviveRival(b: Bike) {
    b.out = false; b.hp = b.maxHp;
    const idx = (this.player.idx + Math.round(this.rng.range(500, 900) / this.world.spacing)) % this.world.N;
    b.idx = idx; b.prevIdx = idx;
    this.respawn(b);
  }
  private respawn(b: Bike) {
    const w = this.world;
    const idx = w.nearest(b.x, b.y, b.idx, 30);
    const lat = clamp(w.lat(idx, b.x, b.y), -40, 40);
    const p = w.trackPos(idx, lat);
    b.x = p.x; b.y = p.y; b.heading = p.yaw; b.speed = 130; b.vx = Math.cos(p.yaw) * 130; b.vy = Math.sin(p.yaw) * 130;
    b.z = 0; b.vz = 0; b.air = false; b.wheelie = false; b.atk = null; b.state = 'ride'; b.crashT = 0; b.invuln = 2.2; b.idx = idx;
    b.kx = 0; b.ky = 0; b.onRamp = -1;
  }
  crash(b: Bike, reason: string, by?: Bike) {
    if (b.state !== 'ride') return;
    b.state = 'crash'; b.crashT = 0; b.spin = this.rng.range(-8, 8);
    b.rx = b.x; b.ry = b.y; b.rz = 12;
    b.rvx = b.vx * 0.7; b.rvy = b.vy * 0.7; b.rvz = 160 + Math.abs(b.speed) * 0.2;
    b.wheelie = false; b.atk = null; b.drift = false; b.boosting = false; b.air = false; b.z = 0;
    this.sparks(b.x, b.y, 6, 18, 200);
    for (let k = 0; k < 10; k++) this.part(b.x, b.y, 8, this.rng.range(-150, 150), this.rng.range(-150, 150), this.rng.range(80, 240), 1.2, 3, this.rng.pick([P.GREY, P.LGREY, b.gang.remap[27], P.ASPH]), 1.2);
    if (reason === 'SPLASH') { this.audio.splash(); for (let k = 0; k < 30; k++) this.part(b.x, b.y, 2, this.rng.range(-60, 60), this.rng.range(-60, 60), this.rng.range(80, 260), 0.9, 6, this.rng.chance(0.5) ? P.SKY : P.PALE, 1.4); }
    const near = Math.hypot(b.x - this.player.x, b.y - this.player.y) < 500;
    if (near && reason !== 'SPLASH') this.audio.crash();
    if (b.isPlayer && !b.ai) {
      const dmg = reason === 'KO' ? 0 : reason === 'CAR' ? 18 : reason === 'SPLASH' ? 15 : 12;
      b.hp = Math.max(0, b.hp - dmg);
      this.combo.clear(); this.special = 0; this.specialReady = false; this.kami = 0;
      this.audio.bail(); this.cam.shake = 9; this.redFlash = 1;
      this.msg(b.hp <= 0 ? 'WIPEOUT!' : 'BAIL!', P.RED, 1.5, 4, 74, reason === 'KO' ? undefined : reason);
    }
    void by;
  }

  private track(b: Bike) {
    const w = this.world;
    let idx = w.nearest(b.x, b.y, b.idx, 12);
    const d2 = (b.x - w.tpx[idx]) ** 2 + (b.y - w.tpy[idx]) ** 2;
    if (d2 > 300 * 300) idx = w.nearest(b.x, b.y, -1, 0);
    b.prevIdx = b.idx; b.idx = idx;
    const N = w.N;
    if (b.prevIdx > N * 0.8 && idx < N * 0.2) {
      b.lap++;
      if (b.isPlayer && this.mode === 'run' && this.phase === 'race' && !b.ai) {
        if (b.lap === LAPS) { this.msg('FINAL LAP!', P.YELLOW, 1.6, 4, 74); this.audio.lap(); }
        else if (b.lap > 1 && b.lap < LAPS) { this.msg('LAP ' + b.lap, P.WHITE, 1.3, 4, 74); this.audio.lap(); }
      }
      if (b.lap > LAPS && this.mode === 'run' && !b.finished && this.phase === 'race') {
        b.finished = true; b.finishOrder = ++this.finishOrder;
        if (b.isPlayer && !b.ai) { this.finishPlace = b.finishOrder; this.endRace(this.finishPlace === 1 ? '1ST PLACE!' : 'FINISHED ' + ord(this.finishPlace)); }
      }
    } else if (b.prevIdx < N * 0.2 && idx > N * 0.8) b.lap--;
    b.lat = w.lat(idx, b.x, b.y);
    b.sT = w.ts[idx] + (b.x - w.tpx[idx]) * w.ttx[idx] + (b.y - w.tpy[idx]) * w.tty[idx];
    b.prog = b.lap * w.length + w.ts[idx];
    if (b.isPlayer && !b.ai && b.state === 'ride' && this.phase === 'race') {
      const dot = Math.cos(b.heading) * w.ttx[idx] + Math.sin(b.heading) * w.tty[idx];
      if (dot < -0.4 && b.speed > 60) b.wrongT += 1 / 60; else b.wrongT = 0;
    }
  }

  // ------------------------------------------------------------ combat
  private combat(dt: number) {
    for (const a of this.bikes) {
      const at = a.atk;
      if (!at) continue;
      if (a.state !== 'ride' || a.wheelie) { a.atk = null; continue; }
      at.t += dt;
      const t = at.t - at.tele;
      const [s0, s1, end] = at.type === 'punch' ? [0.03, 0.16, 0.26] : at.type === 'kick' ? [0.07, 0.22, 0.38] : [0.05, 0.2, 0.42];
      if (t >= end) { a.atk = null; continue; }
      if (t < s0 || t > s1 || at.hit) continue;
      const reach = at.type === 'bat' ? 31 : at.type === 'kick' ? 25 : 23;
      const fx = a.fx, fy = a.fy;
      for (const b of this.bikes) {
        if (b === a || b.state !== 'ride' || b.invuln > 0) continue;
        if (!a.isPlayer && !b.isPlayer) continue;
        const dx = b.x - a.x, dy = b.y - a.y;
        const lx = dx * fx + dy * fy, ly = (dy * fx - dx * fy) * at.side;
        if (Math.abs(lx) < 15 && ly > 2 && ly < reach && Math.abs(b.z - a.z) < 16) { this.hit(a, b, at.type); at.hit = true; break; }
      }
      if (!at.hit && a.isPlayer && !a.ai) {
        for (const c of this.cars) {
          if (c.smashed || c.hitCd > 0) continue;
          const dx = c.x - a.x, dy = c.y - a.y;
          const lx = dx * fx + dy * fy, ly = (dy * fx - dx * fy) * at.side;
          if (Math.abs(lx) < c.hl + 4 && ly > 2 && ly < reach + c.hw) {
            at.hit = true; c.hitCd = 1.2;
            this.audio.kick(); this.hitstop = 0.04; this.cam.shake = 3;
            this.sparks(a.x + (c.x - a.x) * 0.5, a.y + (c.y - a.y) * 0.5, 10, 8, 120);
            this.pop(c.x, c.y, 22, c.cop ? 'CLANG!' : 'DENT!', P.YELLOW, 1);
            this.trick(c.cop ? 'COP SLAP' : 'CAR DENT', c.cop ? 450 : 120);
            if (c.cop) this.player.crimeT = 3;
            break;
          }
        }
      }
      if (!at.hit && a.isPlayer && t > s1 - dt) { /* whiff */ }
    }
    for (const c of this.cars) c.hitCd = Math.max(0, c.hitCd - dt);
  }
  private hit(a: Bike, b: Bike, type: AtkType) {
    let dmg = type === 'punch' ? 9 : type === 'kick' ? 16 : 22;
    if (a.isPlayer && this.kami > 0) dmg *= 3;
    if (a.isBoss) dmg *= 1.15;
    if (b.isPlayer && this.mode === 'attract') dmg = 0;
    const countered = !!(b.atk && b.atk.t < b.atk.tele);
    if (countered) b.atk = null;
    b.hp -= dmg; b.flash = 0.13; b.wobble = 0.5;
    const side = a.atk ? a.atk.side : 1;
    const lx = -a.fy * side, ly = a.fx * side;
    const kn = type === 'kick' ? 170 : type === 'bat' ? 200 : 90;
    b.kx += lx * kn; b.ky += ly * kn; b.speed *= 0.93;
    this.hitstop = type === 'punch' ? 0.045 : 0.075;
    this.cam.shake = Math.max(this.cam.shake, type === 'punch' ? 3.5 : 6);
    const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
    this.sparks(mx, my, 16, type === 'punch' ? 8 : 14, 150);
    type === 'bat' ? this.audio.bat() : type === 'kick' ? this.audio.kick() : this.audio.punch();
    this.pop(b.x, b.y, 30, String(Math.round(dmg)), b.isPlayer ? P.RED : P.WHITE, 0, 0.9);
    const words = type === 'punch' ? ['POW!', 'BAM!', 'DOKA!'] : type === 'kick' ? ['WHAM!', 'KRAK!', 'BAKI!'] : ['GAKIN!', 'THWACK!'];
    this.pop(mx, my, 22, this.rng.pick(words), type === 'punch' ? P.YELLOW : P.HOTPINK, 1, 0.6);
    if (a.isPlayer && !a.ai) {
      this.trick(countered ? 'COUNTER' : type === 'punch' ? 'PUNCH' : 'KICK', countered ? 400 : type === 'punch' ? 120 : 200);
      this.player.crimeT = Math.max(this.player.crimeT, 1.2);
    }
    if (b.isPlayer && !b.ai) {
      this.audio.hurt(); this.redFlash = 0.8;
      if (b.hp <= 0) { b.hp = 0; this.crash(b, 'KO'); }
    }
    if (!b.isPlayer && b.hp <= 0) this.knockOut(b, a);
  }
  private knockOut(b: Bike, by: Bike) {
    b.hp = 0;
    b.out = true;
    this.crash(b, 'KO', by);
    this.audio.ko();
    if (by.isPlayer && !by.ai) {
      this.kos++;
      if (b.isBoss) { this.bossKO = true; this.trick('BOSS K.O.', 5000); this.msg('BOSS K.O.!!', P.YELLOW, 2.2, 4, 74, 'TETSU IS DOWN'); }
      else { this.trick('K.O.', 1000); this.msg('K.O.!', P.HOTPINK, 1.2, 4, 74, b.name); }
      this.slowT = 0.45; this.whiteFlash = 0.6;
    }
  }

  // ------------------------------------------------------------ cars & cops
  private updateCars(dt: number) {
    const w = this.world, p = this.player, L = w.length;
    for (const c of this.cars) {
      if (c.smashed) {
        c.smashT += dt; c.vz -= GRAV * dt; c.z += c.vz * dt; c.x += c.vx * dt; c.y += c.vy * dt; c.heading += c.spin * dt;
        if (c.z < 0) { c.z = 0; c.vz = Math.abs(c.vz) * 0.3; c.vx *= 0.7; c.vy *= 0.7; }
        if (c.smashT > 3) this.spawnCar(c, this.rng.range(1600, 2800));
        continue;
      }
      let ds = c.s - p.sT; if (ds < -L / 2) ds += L; if (ds > L / 2) ds -= L;
      if (c.chase) {
        c.laneT = clamp(p.lat, -50, 50);
        const target = ds < -30 ? Math.abs(p.speed) + 90 : ds > 40 ? Math.abs(p.speed) - 60 : Math.abs(p.speed) + 10;
        c.speed = lerp(c.speed, clamp(target, 60, 520), damp(1.6, dt));
      } else if (!c.cop || this.alert.mode !== 2) {
        // keep spacing to car ahead in lane
        let slow = false;
        for (const o of this.cars) { if (o === c || o.smashed) continue; let d = o.s - c.s; if (d < -L / 2) d += L; if (d > 0 && d < 90 && Math.abs(o.lane - c.lane) < 20) slow = true; }
        if (slow && this.rng.chance(dt * 0.8)) c.laneT = this.rng.pick([-40, 0, 40]);
      }
      c.lane = lerp(c.lane, c.laneT, damp(c.chase ? 2.2 : 1.2, dt));
      c.s = (c.s + c.speed * dt) % L;
      this.placeCar(c);
      c.excl = Math.max(0, c.excl - dt); c.ques = Math.max(0, c.ques - dt);
      if (ds < -1100 || ds > 3600) { if (!(c.chase && ds > -1600)) this.spawnCar(c, this.rng.range(1500, 3200)); }
    }
  }
  private updateCops(dt: number) {
    const p = this.player, al = this.alert;
    if (p.ai) { al.mode = 0; for (const c of this.cars) c.chase = false; return; }
    const crime = p.crimeT > 0 || Math.abs(p.speed) > 470 || (al.mode === 3 && Math.abs(p.speed) > 410);
    let seenBy: Car | null = null, closest = 1e9;
    for (const c of this.cars) {
      if (!c.cop || c.smashed) continue;
      const dx = p.x - c.x, dy = p.y - c.y, d = Math.hypot(dx, dy);
      if (d < closest) closest = d;
      const fwd = (dx * Math.cos(c.heading) + dy * Math.sin(c.heading)) / (d || 1);
      if (p.state === 'ride' && (d < 150 || (fwd > 0.3 && d < 440))) seenBy = seenBy ?? c;
    }
    if (al.mode !== 1) {
      if (seenBy && crime && this.phase === 'race') {
        al.mode = 1; al.t = 25; seenBy.excl = 1.6;
        for (const c of this.cars) if (c.cop) { c.chase = true; }
        this.audio.alert(); this.msg('ALERT!', P.RED, 1.4, 4, 92); this.cam.shake = 3;
        this.pop(seenBy.x, seenBy.y, 34, '!', P.RED, 2, 1.6);
      } else if (al.mode > 0) {
        al.t -= dt;
        if (al.t <= 0) {
          if (al.mode === 2) { al.mode = 3; al.t = 12; this.copsEvaded++; this.trick('COP EVADED', 2000); this.audio.caution(); }
          else al.mode = 0;
        }
      }
    } else {
      if (closest < 520) al.t = 25; else al.t -= dt;
      if (al.t <= 0) {
        al.mode = 2; al.t = 9;
        for (const c of this.cars) if (c.cop) { c.chase = false; c.ques = 2; }
        this.audio.caution(); this.msg('EVASION', P.ORANGE, 1.2, 3, 92);
      }
    }
  }
  private collisions() {
    const p = this.player;
    // bikes vs bikes
    for (let i = 0; i < this.bikes.length; i++) for (let j = i + 1; j < this.bikes.length; j++) {
      const a = this.bikes[i], b = this.bikes[j];
      if (a.state !== 'ride' || b.state !== 'ride' || Math.abs(a.z - b.z) > 14) continue;
      const dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy);
      if (d < 11 && d > 0.01) {
        const push = (11 - d) * 0.5, nx = dx / d, ny = dy / d;
        a.x -= nx * push; a.y -= ny * push; b.x += nx * push; b.y += ny * push;
        a.kx -= nx * 40; a.ky -= ny * 40; b.kx += nx * 40; b.ky += ny * 40;
        if ((a.isPlayer || b.isPlayer) && !p.ai && this.rng.chance(0.3)) { this.audio.scrape(); this.sparks(a.x + dx / 2, a.y + dy / 2, 5, 3, 60); }
      }
    }
    // bikes vs cars
    for (const c of this.cars) {
      if (c.smashed) continue;
      const cf = Math.cos(c.heading), cs = Math.sin(c.heading);
      for (const b of this.bikes) {
        if (b.state !== 'ride') continue;
        const dx = b.x - c.x, dy = b.y - c.y;
        if (dx * dx + dy * dy > 70 * 70) { if (b === p) c.prevLx = -999; continue; }
        const lx = dx * cf + dy * cs, ly = dy * cf - dx * cs;
        const isP = b === p && !p.ai;
        if (Math.abs(lx) < c.hl + 5 && Math.abs(ly) < c.hw + 4 && b.z < 15) {
          if (isP && this.kami > 0) { this.smashCar(c, b); continue; }
          if (c.chase && isP) {
            if (c.hitCd <= 0) {
              c.hitCd = 1.2; b.hp -= 10; b.wobble = 0.6; b.kx += -cs * Math.sign(ly) * -160; b.ky += cf * Math.sign(ly) * 160;
              this.audio.copRam(); this.cam.shake = 7; this.redFlash = 0.8; this.msg('RAMMED!', P.RED, 1, 3, 92);
              this.sparks(b.x, b.y, 8, 10, 140);
              if (b.hp <= 0) { b.hp = 0; this.crash(b, 'CAR'); }
            }
            continue;
          }
          if (b.invuln > 0) continue;
          this.crash(b, 'CAR');
          if (isP) this.pop(b.x, b.y, 30, 'CRASH!', P.RED, 1);
          continue;
        }
        if (isP) {
          if (c.prevLx < 0 && lx >= 0 && c.prevLx > -c.hl - 40 && Math.abs(p.speed) - c.speed > 40) {
            if (b.z > 14) { this.trick('CAR JUMP', 900); this.pop(c.x, c.y, 30, 'CAR JUMP!', P.LIME, 1); }
            else if (Math.abs(ly) < c.hw + 22) { this.trick(c.cop ? 'COP SKIM' : 'NEAR MISS', c.cop ? 400 : 250); this.nearMisses++; this.audio.nearMiss(); this.boost = Math.min(100, this.boost + 10); }
          }
          c.prevLx = lx;
        }
      }
    }
  }
  private smashCar(c: Car, b: Bike) {
    c.smashed = true; c.smashT = 0;
    c.vx = b.vx * 0.8 + this.rng.range(-60, 60); c.vy = b.vy * 0.8 + this.rng.range(-60, 60); c.vz = 260; c.spin = this.rng.range(-9, 9);
    this.audio.crash(); this.hitstop = 0.08; this.cam.shake = 9; this.whiteFlash = 0.5;
    this.sparks(c.x, c.y, 10, 24, 240);
    this.pop(c.x, c.y, 30, 'SMASH!!', P.HOTPINK, 1, 0.9);
    this.trick(c.cop ? 'COP SMASH' : 'CAR SMASH', c.cop ? 2500 : 1500);
    if (c.cop) this.player.crimeT = 4;
  }
  private collect() {
    const p = this.player;
    for (const l of this.world.letters) {
      if (l.got) continue;
      const d = Math.hypot(l.x - p.x, l.y - p.y);
      if (d < 24 && Math.abs(l.z + 12 - (p.z + 12)) < 26) {
        l.got = true; this.audio.letter();
        const n = this.world.letters.filter((q) => q.got).length;
        this.trick('LETTER ' + l.ch, 500);
        this.msg(this.world.letters.map((q) => (q.got ? q.ch : '-')).join(' '), P.YELLOW, 1.4, 3, 92);
        if (n === 5) { this.trick('T-O-K-K-O!', 3000); this.msg('T-O-K-K-O!', P.YELLOW, 2, 4, 74, '特攻'); }
        for (let k = 0; k < 24; k++) this.part(l.x, l.y, l.z + 12, this.rng.range(-100, 100), this.rng.range(-100, 100), this.rng.range(40, 200), 1.2, 5, this.rng.pick([P.YELLOW, P.ORANGE, P.WHITE]), 1);
      }
    }
    this.lettersGot = this.world.letters.filter((q) => q.got).length;
  }

  private updateParts(dt: number) {
    for (const q of this.parts) {
      q.life -= dt;
      q.x += q.vx * dt; q.y += q.vy * dt; q.z += q.vz * dt;
      if (q.kind === 1 || q.kind === 3 || q.kind === 5 || q.kind === 6) q.vz -= GRAV * (q.kind === 5 ? 0.2 : 1) * dt;
      if (q.kind === 0 || q.kind === 4) { q.size += dt * 4; q.vx *= 0.96; q.vy *= 0.96; }
      if (q.z < 0) { q.z = 0; q.vz = -q.vz * 0.4; q.vx *= 0.7; q.vy *= 0.7; }
    }
    this.parts = this.parts.filter((q) => q.life > 0);
    for (const r of this.rings) r.t += dt;
    this.rings = this.rings.filter((r) => r.t < 0.9);
    for (const q of this.pops) q.t += dt;
    this.pops = this.pops.filter((q) => q.t < q.max);
  }
  private updateMsgs(dt: number) {
    for (const m of this.msgs) m.t += dt;
    this.msgs = this.msgs.filter((m) => m.t < m.max);
  }
  private updateAudio() {
    const p = this.player;
    if (this.mode === 'attract') {
      const near = this.bikes.reduce((a, b) => (b !== p ? Math.min(a, Math.hypot(b.x - p.x, b.y - p.y)) : a), 1e9);
      this.audio.engine(this.rpm(p) * 0.8, 0.5, true, clamp(1 - near / 500, 0, 0.6), 0.6, 0);
      return;
    }
    let near = 1e9, nb: Bike | null = null;
    for (const b of this.bikes) if (b !== p && b.state === 'ride') { const d = Math.hypot(b.x - p.x, b.y - p.y); if (d < near) { near = d; nb = b; } }
    let cop = 1e9;
    if (this.alert.mode === 1) for (const c of this.cars) if (c.cop && c.chase) cop = Math.min(cop, Math.hypot(c.x - p.x, c.y - p.y));
    const ride = p.state === 'ride' && this.phase !== 'dead';
    this.audio.engine(p.wheelie ? 0.9 : this.rpm(p), p.throttle, ride, clamp(1 - near / 600, 0, 1), nb ? this.rpm(nb) : 0, clamp(1 - cop / 900, 0, 1));
  }
  private updateCam(dt: number) {
    const p = this.player;
    const tx = p.state === 'ride' ? p.x : p.x * 0.6 + p.rx * 0.4, ty = p.state === 'ride' ? p.y : p.y * 0.6 + p.ry * 0.4;
    this.cam.update(dt, tx, ty, p.z, p.state === 'ride' ? p.heading : this.cam.yawH, p.state === 'ride' ? Math.abs(p.speed) : 0);
  }

  // ------------------------------------------------------------ render
  render(r: Renderer) {
    const p = this.player;
    this.cam.apply(r, this.settings.shake);
    const A = this.A;
    let psx = W / 2, psy = H / 2;
    if (r.project(p.x, p.y, p.z + 10, A)) { psx = A.x; psy = A.y; }
    const fl = this.cam.cur.follow;
    r.cutOn = fl < 0.6 && A.z > 0;
    r.cutX = psx; r.cutY = psy; r.cutR2 = 46 * 46; r.cutT = A.z - 14;
    const gc: GroundCtx = {
      time: this.time, cloudAlpha: this.cam.cur.clouds,
      hlOn: p.state === 'ride', hlx: p.x + p.fx * 10, hly: p.y + p.fy * 10, hlc: p.fx, hls: p.fy, psx, psy,
    };
    this.world.renderGround(r, gc);
    const cx = this.cam.tx, cy = this.cam.ty;
    const near = (x: number, y: number, d: number) => (x - cx) ** 2 + (y - cy) ** 2 < d * d;
    // skids
    for (let k = 0; k < this.skidN; k++) {
      const x = this.skids[k * 3], y = this.skids[k * 3 + 1];
      if (near(x, y, 700)) r.groundDecal(x, y, 3.2, 1.6, this.skids[k * 3 + 2], 0, 3);
    }
    // shadows / light pools
    for (const b of this.bikes) {
      if (b.state === 'out' || !near(b.x, b.y, 1500)) continue;
      const sh = clamp(1 - b.z / 80, 0.3, 1);
      r.groundDecal(b.x, b.y, 13 * sh * b.scale, 6 * sh * b.scale, b.heading, 0, 4);
      if (b.state === 'ride' && b !== p) r.groundDecal(b.x + b.fx * 46, b.y + b.fy * 46, 34, 16, b.heading, 1, 10, TINT_W);
    }
    for (const c of this.cars) {
      if (!near(c.x, c.y, 1500)) continue;
      r.groundDecal(c.x, c.y, c.hl + 3, c.hw + 2, c.heading, 0, 4);
      if (!c.smashed) r.groundDecal(c.x + Math.cos(c.heading) * (c.hl + 34), c.y + Math.sin(c.heading) * (c.hl + 34), 38, 18, c.heading, 1, 10, TINT_W);
      if (c.cop && c.chase && Math.floor(this.time * 6) % 2 === 0) r.groundDecal(c.x, c.y, 50, 50, 0, 1, 11, TINT_P);
    }
    for (const l of this.world.letters) if (!l.got && near(l.x, l.y, 1500)) r.groundDecal(l.x, l.y, 14, 14, 0, 0, 5);
    // props
    this.world.drawProps(r, this.time);
    // letters
    for (const l of this.world.letters) {
      if (l.got) continue;
      if (!r.inView(l.x, l.y, l.z + 15, 20, 2600)) continue;
      r.drawStack(this.md.letters[l.ch], l.x, l.y, l.z + Math.sin(this.time * 3 + l.order) * 3, this.time * 2.4 + l.order, null, 0);
    }
    // cars
    for (const c of this.cars) {
      if (!r.inView(c.x, c.y, c.z + 8, 30, 3000)) continue;
      if (c.cop) {
        const ph = Math.floor(this.time * (c.chase ? 8 : 2)) % 2;
        c.remap[P.RED] = ph ? P.RED : P.DRED; c.remap[P.DRED] = ph ? P.DRED : c.chase ? P.ROYAL : P.RED;
      }
      const lv = clamp(Math.round(this.world.lightAt(c.x, c.y) / 55) - 2, -3, 3);
      r.drawStack(c.m, c.x, c.y, c.z, c.heading, c.remap, lv);
    }
    // bikes
    const bs = this.md.bike;
    for (const b of this.bikes) {
      if (b.state === 'out' && b.crashT > 6) continue;
      if (!r.inView(b.x, b.y, b.z + 12, 34, 3000)) continue;
      const lv = clamp(Math.round(b.light / 55) - 2, b.isPlayer ? -1 : -3, 3);
      if (b.state !== 'ride') {
        r.drawStack(bs.lying, b.x, b.y, 0, b.heading, b.gang.remap, lv);
        const tm = bs.tumble[Math.floor(b.crashT * 9) % 4] as StackModel & { oz: number };
        r.drawStack(tm, b.rx, b.ry, b.rz - tm.oz, b.heading, b.gang.remap, lv);
        continue;
      }
      if (b.invuln > 0 && Math.floor(this.time * 20) % 2 === 0) continue;
      let m: StackModel;
      if (b.atk) {
        const side = b.atk.side > 0 ? 'L' : 'R';
        const ready = b.atk.t >= b.atk.tele;
        if (!ready) m = bs.lean[3];
        else m = b.atk.type === 'punch' ? (side === 'L' ? bs.punchL : bs.punchR) : b.atk.type === 'kick' ? (side === 'L' ? bs.kickL : bs.kickR) : side === 'L' ? bs.batL : bs.batR;
      } else if (b.airTrick) m = b.airTrick.pose === 'superman' ? bs.superman : b.airTrick.pose === 'nofoot' ? bs.nofoot : bs.flag;
      else if (b.flagT > 0) m = bs.flag;
      else if (b.wheelie) m = bs.wheelie[clamp(Math.round((b.wAng - 14) / 12.6), 0, 3)];
      else m = bs.lean[clamp(Math.round(b.lean / LEAN_STEP), -3, 3) + 3];
      const tele = b.atk && b.atk.t < b.atk.tele && Math.floor(this.time * 24) % 2 === 0;
      const flash = b.flash > 0 ? P.WHITE : tele ? P.YELLOW : (b.isPlayer && this.kami > 0 && Math.floor(this.time * 16) % 3 === 0) ? P.HOTPINK : -1;
      r.drawStack(m, b.x, b.y, b.z, b.heading, b.gang.remap, lv, flash);
    }
    // trails
    for (const b of this.bikes) {
      if (b.state !== 'ride' || b.trailN < 2 || !near(b.x, b.y, 1600)) continue;
      if (b === p && this.cam.cur.follow > 0.6) continue;
      const t = b.trail;
      for (let k = 0; k < b.trailN - 1; k++) {
        const a = 1 - k / b.trailN;
        r.line3(t[k * 3], t[k * 3 + 1], t[k * 3 + 2], t[k * 3 + 3], t[k * 3 + 4], t[k * 3 + 5], k < 4 ? (b.boosting ? P.YELLOW : b.gang.trail) : P.DRED, a);
      }
    }
    // kaito rings
    for (const rg of this.rings) {
      const rad = 18 + rg.t * 300, n = 40;
      for (let k = 0; k < n; k++) {
        const a0 = (k / n) * TAU, a1 = ((k + 1) / n) * TAU;
        r.line3(rg.x + Math.cos(a0) * rad, rg.y + Math.sin(a0) * rad, 2, rg.x + Math.cos(a1) * rad, rg.y + Math.sin(a1) * rad, 2, k % 2 ? P.PINK : P.WHITE, 1 - rg.t / 0.9);
      }
    }
    // particles
    for (const q of this.parts) {
      const f = q.life / q.max;
      switch (q.kind) {
        case 0: r.point3(q.x, q.y, q.z, q.size, q.col, f * 0.6, true); break;
        case 1: r.line3(q.x, q.y, q.z, q.x - q.vx * 0.03, q.y - q.vy * 0.03, q.z - q.vz * 0.03, f > 0.5 ? q.col : P.ORANGE); break;
        case 2: r.point3(q.x, q.y, q.z, q.size * (0.5 + f), f > 0.66 ? P.YELLOW : f > 0.33 ? P.ORANGE : P.RED, 0.4 + f); break;
        case 3: r.point3(q.x, q.y, q.z, q.size, q.col); break;
        case 4: r.point3(q.x, q.y, q.z, q.size, q.col, f * 0.55, true); break;
        case 5: r.point3(q.x, q.y, q.z, q.size * (Math.floor(this.time * 10 + q.x) % 2 ? 1 : 0.5), q.col); break;
        case 6: r.point3(q.x, q.y, q.z, q.size, q.col, f); break;
      }
    }
  }
}

export function ord(n: number) { return n + (n === 1 ? 'ST' : n === 2 ? 'ND' : n === 3 ? 'RD' : 'TH'); }
export { CAM_3RD };
void SURF_OFF; void ROAD_HALF; void EDGE;
