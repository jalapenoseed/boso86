// UI: FF1 windows + hand cursor, MGS codec/radar/alert, Tony Hawk combo HUD.
import { P, LUT } from './palette';
import { W, H, Renderer } from './renderer';
import { drawText, drawTextC, drawTextR, textW, drawKanji, kanjiMask, drawMask } from './font';
import { clamp, fmtInt, fmtTime, TAU, easeOutBack } from './mathx';
import type { Game } from './game';
import { LAPS, ord } from './game';
import { CAM_NAMES } from './camera';

const HAND = [
  '..####......',
  '.#WWWW#.....',
  '#WWWWWW#####',
  '#WWWWWWWWWWW#',
  '#WWWW#######',
  '#WWWWW#.....',
  '#WGWWW#.....',
  '.#GGG#......',
  '..###.......',
];
const HAND_MAP = { '#': P.NIGHT, W: P.WHITE, G: P.LGREY };

export function ffWin(r: Renderer, x: number, y: number, w: number, h: number, fill: number = P.FFBLUE) {
  r.rect(x + 2, y + 2, w - 4, h - 4, fill);
  r.hline(x + 2, x + w - 3, y, P.NIGHT); r.hline(x + 2, x + w - 3, y + h - 1, P.NIGHT);
  r.vline(x, y + 2, y + h - 3, P.NIGHT); r.vline(x + w - 1, y + 2, y + h - 3, P.NIGHT);
  r.hline(x + 2, x + w - 3, y + 1, P.WHITE); r.hline(x + 2, x + w - 3, y + h - 2, P.WHITE);
  r.vline(x + 1, y + 2, y + h - 3, P.WHITE); r.vline(x + w - 2, y + 2, y + h - 3, P.WHITE);
  r.hline(x + 3, x + w - 4, y + 2, P.LGREY); r.vline(x + 2, y + 3, y + h - 4, P.LGREY);
  r.px(x + 1, y + 1, P.NIGHT); r.px(x + w - 2, y + 1, P.NIGHT); r.px(x + 1, y + h - 2, P.NIGHT); r.px(x + w - 2, y + h - 2, P.NIGHT);
}
export function hand(r: Renderer, x: number, y: number, t: number) {
  r.sprite(HAND, HAND_MAP, x + Math.round(Math.sin(t * 8) * 1.2), y);
}
export function mgsFrame(r: Renderer, x: number, y: number, w: number, h: number, col: number = P.CODEC) {
  r.rectShade(x, y, w, h, 3);
  r.frame(x, y, w, h, LUT[(5 << 5) | col]);
  const k = 5;
  r.hline(x - 1, x + k, y - 1, col); r.vline(x - 1, y - 1, y + k, col);
  r.hline(x + w - k - 1, x + w, y - 1, col); r.vline(x + w, y - 1, y + k, col);
  r.hline(x - 1, x + k, y + h, col); r.vline(x - 1, y + h - k, y + h, col);
  r.hline(x + w - k - 1, x + w, y + h, col); r.vline(x + w, y + h - k, y + h, col);
}
export function meter(r: Renderer, x: number, y: number, w: number, h: number, f: number, col: number, bg: number = P.NIGHT) {
  r.rect(x - 1, y - 1, w + 2, h + 2, P.NIGHT);
  r.rect(x, y, w, h, bg);
  r.rect(x, y, Math.round(w * clamp(f, 0, 1)), h, col);
  r.hline(x, x + Math.round(w * clamp(f, 0, 1)) - 1, y, LUT[(11 << 5) | col]);
}

export interface MenuItem { label: string; value?: string; }
export function menu(r: Renderer, items: MenuItem[], sel: number, x: number, y: number, w: number, t: number, title?: string) {
  const h = items.length * 11 + 10 + (title ? 12 : 0);
  ffWin(r, x, y, w, h);
  let yy = y + 6;
  if (title) { drawTextC(r, title, x + w / 2, yy, P.YELLOW); yy += 12; }
  items.forEach((it, k) => {
    const c = k === sel ? P.WHITE : P.LGREY;
    drawText(r, it.label, x + 18, yy + k * 11, c);
    if (it.value !== undefined) drawTextR(r, it.value, x + w - 8, yy + k * 11, k === sel ? P.YELLOW : P.LGREY);
    if (k === sel) hand(r, x + 3, yy + k * 11 - 1, t);
  });
  return h;
}

// ------------------------------------------------------------------ HUD
export function drawHUD(r: Renderer, g: Game) {
  const p = g.player, t = g.time;
  speedLines(r, g);
  // red damage flash / low hp
  if (g.redFlash > 0) edge(r, P.RED, g.redFlash * 0.8, 18);
  if (p.hp < 30 && p.state === 'ride') edge(r, P.DRED, 0.25 + Math.sin(t * 6) * 0.2, 12);
  if (g.kami > 0) edge(r, Math.floor(t * 12) % 2 ? P.HOTPINK : P.ORANGE, 0.5, 14);
  if (g.whiteFlash > 0) r.rectD(0, 0, W, H, P.WHITE, g.whiteFlash * 0.6);
  nameTags(r, g);
  drawPops(r, g);
  // ---- FF1 status window
  ffWin(r, 4, 4, 112, 45);
  drawText(r, p.name, 11, 9, P.WHITE);
  drawTextR(r, 'G' + g.gear, 108, 9, P.LGREY);
  drawText(r, 'HP', 11, 19, P.LGREY);
  drawTextR(r, `${Math.ceil(p.hp)}/${p.maxHp}`, 108, 19, p.hp < 30 ? P.RED : P.WHITE);
  const hf = p.hp / p.maxHp;
  meter(r, 11, 28, 97, 3, hf, hf > 0.5 ? P.LIME : hf > 0.25 ? P.YELLOW : P.RED);
  const kmh = Math.round(g.playerSpeedKmh);
  drawText(r, String(kmh), 11, 36, g.kami > 0 ? P.HOTPINK : P.YELLOW, { sc: 1 });
  drawText(r, 'KM/H', 11 + textW(String(kmh)) + 4, 36, P.LGREY);
  meter(r, 66, 38, 42, 3, g.boost / 100, p.boosting ? P.ORANGE : P.SKY);
  // ---- timer & race info (top centre)
  if (g.mode === 'run') {
    const tl = g.phase === 'count' ? 185 : g.timeLeft;
    const low = tl < 20 && Math.floor(t * 4) % 2 === 0;
    drawTextC(r, fmtTime(tl), W / 2, 5, low ? P.RED : P.WHITE, { sc: 2, outline: P.NIGHT, shadow: P.NIGHT });
    const lap = clamp(p.lap, 1, LAPS);
    drawTextC(r, `LAP ${lap}/${LAPS}   ${ord(g.place)} / ${g.bikes.length}`, W / 2, 22, P.YELLOW, { outline: P.NIGHT });
  } else drawTextC(r, 'FREE RIDE', W / 2, 6, P.WHITE, { sc: 2, outline: P.NIGHT, shadow: P.NIGHT });
  // boss bar
  const bs = g.boss;
  if (bs && !bs.out && Math.hypot(bs.x - p.x, bs.y - p.y) < 700) {
    const bx = W / 2 - 60;
    drawText(r, 'BOSS  TETSU', bx, 33, Math.floor(t * 3) % 2 ? P.YELLOW : P.ORANGE, { outline: P.NIGHT });
    meter(r, bx, 42, 120, 3, bs.hp / bs.maxHp, P.RED, P.DRED);
  }
  // ---- radar / alert
  radar(r, g, W - 82, 5, 77, 58);
  drawTextR(r, fmtInt(g.score), W - 6, 68, P.YELLOW, { outline: P.NIGHT });
  drawTextR(r, 'PTS', W - 6 - textW(fmtInt(g.score)) - 4, 68, P.LGREY, { outline: P.NIGHT });
  // ---- special + combo (Tony Hawk)
  const sx = 6, sy = H - 22;
  const full = g.special >= 100 || g.kami > 0;
  drawText(r, g.kami > 0 ? 'KAMIKAZE' : 'SPECIAL', sx, sy - 10, full ? (Math.floor(t * 8) % 2 ? P.YELLOW : P.HOTPINK) : P.LGREY, { outline: P.NIGHT });
  const scol = full ? (Math.floor(t * 10) % 2 ? P.YELLOW : P.ORANGE) : g.special > 60 ? P.ORANGE : P.RED;
  meter(r, sx, sy, 110, 5, g.special / 100, scol);
  if (full && g.kami <= 0) drawText(r, 'SPACE!', sx + 72, sy - 10, P.WHITE, { outline: P.NIGHT });
  // combo text
  const lines = g.combo.lines(50);
  if (g.combo.active) {
    let yy = H - 34 - lines.length * 9;
    for (const l of lines) { drawTextC(r, l, W / 2, yy, P.WHITE, { outline: P.NIGHT }); yy += 9; }
    const sc = `${fmtInt(g.combo.base)} X ${g.combo.mult}`;
    drawTextC(r, sc, W / 2, H - 22, P.YELLOW, { sc: 2, outline: P.NIGHT });
  } else if (g.lastLandT > 0) {
    const a = g.lastLandT;
    if (a > 0.3 || Math.floor(t * 12) % 2) drawTextC(r, '+' + fmtInt(g.lastLand), W / 2, H - 24 - Math.round((1.6 - a) * 8), P.LIME, { sc: 2, outline: P.NIGHT });
  }
  // wheelie balance meter (THPS manual)
  if (p.wheelie) {
    const cx = W / 2, cy = H / 2 + 34;
    r.rect(cx - 30, cy, 60, 4, P.NIGHT);
    r.rect(cx - 29, cy + 1, 58, 2, P.DUSK);
    r.rect(cx - 6, cy + 1, 12, 2, P.CODEC);
    const nx = cx + clamp(p.wb, -1, 1) * 28;
    r.rect(nx - 1, cy - 3, 3, 10, Math.abs(p.wb) > 0.7 ? P.RED : P.WHITE);
    drawTextC(r, 'W/S BALANCE', cx, cy + 7, P.LGREY, { outline: P.NIGHT });
  }
  // TOKKO letters
  const lx = W - 78, ly = H - 14;
  g.world.letters.forEach((l, k) => {
    ffWin(r, lx + k * 15, ly - 4, 14, 14, l.got ? P.FFBLUE : P.NIGHT);
    drawText(r, l.ch, lx + k * 15 + 4, ly, l.got ? P.YELLOW : P.ASPH);
  });
  const camLabel = g.cam.blending ? `CAM ${CAM_NAMES[g.cam.mode]}..` : `CAM ${CAM_NAMES[g.cam.mode]}`;
  drawTextR(r, camLabel, W - 6, ly - 13, P.LGREY, { outline: P.NIGHT });
  // wrong way
  if (p.wrongT > 0.6 && Math.floor(t * 4) % 2) drawTextC(r, 'WRONG WAY!', W / 2, 108, P.RED, { sc: 2, outline: P.NIGHT });
  drawMsgs(r, g);
}

function edge(r: Renderer, col: number, a: number, w: number) {
  for (let k = 0; k < w; k++) {
    const al = a * (1 - k / w);
    r.rectD(k, k, W - 2 * k, 1, col, al); r.rectD(k, H - 1 - k, W - 2 * k, 1, col, al);
    r.rectD(k, k, 1, H - 2 * k, col, al); r.rectD(W - 1 - k, k, 1, H - 2 * k, col, al);
  }
}

function speedLines(r: Renderer, g: Game) {
  const sp = Math.abs(g.player.speed);
  const f = g.cam.cur.follow;
  if (f < 0.5 || sp < 320 || g.player.state !== 'ride') return;
  const n = Math.min(26, ((sp - 320) / 8) | 0) + (g.player.boosting ? 10 : 0);
  let seed = Math.floor(g.time * 30) * 977;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  for (let k = 0; k < n; k++) {
    const a = rnd() * TAU;
    const r0 = 110 + rnd() * 70, len = 20 + rnd() * 40;
    const ca = Math.cos(a), sa = Math.sin(a) * 0.62;
    for (let d = 0; d < len; d += 2) r.px(W / 2 + ca * (r0 + d), H / 2 + 6 + sa * (r0 + d), d < 6 ? P.WHITE : P.PALE);
  }
}

function nameTags(r: Renderer, g: Game) {
  const A = { x: 0, y: 0, z: 0 };
  const p = g.player;
  const far = g.cam.cur.follow > 0.5 ? 380 : 900;
  for (const b of g.bikes) {
    if (b === p || b.state !== 'ride') continue;
    if (Math.hypot(b.x - p.x, b.y - p.y) > far) continue;
    if (!r.project(b.x, b.y, b.z + 34 * b.scale, A)) continue;
    if (A.z > r.depth[(clamp(A.y | 0, 0, H - 1)) * W + clamp(A.x | 0, 0, W - 1)] + 60) continue;
    const col = b.isBoss ? P.YELLOW : b.gang.remap[27];
    drawTextC(r, b.name, A.x, A.y - 10, col, { outline: P.NIGHT });
    if (b.atk && b.atk.t < b.atk.tele) drawTextC(r, '!', A.x, A.y - 22, P.YELLOW, { sc: 2, outline: P.NIGHT });
    if (!b.isBoss && b.hp < b.maxHp) meter(r, A.x - 10, A.y - 2, 20, 1, b.hp / b.maxHp, P.RED, P.DRED);
  }
  for (const c of g.cars) {
    if (!c.cop || (c.excl <= 0 && c.ques <= 0)) continue;
    if (!r.project(c.x, c.y, 30, A)) continue;
    if (c.excl > 0) drawTextC(r, '!', A.x, A.y - 24 - Math.round(Math.max(0, c.excl - 1.3) * 40), P.RED, { sc: 3, outline: P.WHITE });
    else drawTextC(r, '?', A.x, A.y - 22, P.YELLOW, { sc: 2, outline: P.NIGHT });
  }
}

function drawPops(r: Renderer, g: Game) {
  const A = { x: 0, y: 0, z: 0 };
  for (const q of g.pops) {
    if (!r.project(q.x, q.y, q.z, A)) continue;
    const f = q.t / q.max;
    if (q.kind === 0) {
      const bounce = -Math.abs(Math.sin(q.t * 9)) * 8 * (1 - f) - q.t * 14;
      drawTextC(r, q.text, A.x, A.y + bounce, q.col, { outline: P.NIGHT });
    } else if (q.kind === 1) {
      const sc = q.t < 0.07 ? 3 : 2;
      if (f < 0.75 || Math.floor(q.t * 20) % 2) drawTextC(r, q.text, A.x, A.y - 12 - q.t * 18, q.col, { sc, outline: P.NIGHT });
    } else {
      drawTextC(r, q.text, A.x, A.y - 26, q.col, { sc: 3, outline: P.WHITE });
    }
  }
}

function drawMsgs(r: Renderer, g: Game) {
  for (const m of g.msgs) {
    const f = m.t / m.max;
    if (f > 0.8 && Math.floor(m.t * 16) % 2) continue;
    const sc = m.t < 0.06 ? m.sc + 2 : m.t < 0.12 ? m.sc + 1 : m.sc;
    const grad = m.col === P.YELLOW ? [P.YELLOW, P.YELLOW, P.ORANGE, P.ORANGE, P.RED] : undefined;
    drawTextC(r, m.text, W / 2, m.y - (sc * 7) / 2, m.col, { sc, outline: P.NIGHT, shadow: P.NIGHT, grad });
    if (m.sub) {
      const isJ = /[^\x00-\x7f]/.test(m.sub) && !m.sub.includes('Ñ');
      if (isJ) { const mk = kanjiMask(m.sub, 14); drawMask(r, mk, W / 2 - mk.w / 2, m.y + (sc * 7) / 2 + 3, P.HOTPINK, P.NIGHT); }
      else drawTextC(r, m.sub, W / 2, m.y + (sc * 7) / 2 + 4, P.WHITE, { outline: P.NIGHT });
    }
  }
}

export function radar(r: Renderer, g: Game, x: number, y: number, w: number, h: number) {
  const al = g.alert;
  if (al.mode === 1 || al.mode === 2) {
    // MGS: radar jammed, show alert timer
    const red = al.mode === 1;
    r.rectShade(x, y, w, h, 3);
    for (let k = 0; k < 60; k++) r.px(x + ((Math.random() * w) | 0), y + ((Math.random() * h) | 0), red ? P.DRED : P.BROWN);
    r.frame(x, y, w, h, red ? P.RED : P.ORANGE);
    const col = red ? (Math.floor(g.time * 4) % 2 ? P.RED : P.ORANGE) : P.ORANGE;
    drawTextC(r, red ? 'ALERT' : 'EVASION', x + w / 2, y + 6, col, { sc: red ? 2 : 1, outline: P.NIGHT });
    const tt = Math.max(0, al.t);
    const s = `${Math.floor(tt)}.${String(Math.floor((tt * 100) % 100)).padStart(2, '0')}`;
    drawTextC(r, s, x + w / 2, y + 28, P.WHITE, { sc: 2, outline: P.NIGHT });
    drawTextC(r, red ? 'JAMMING' : 'SEARCHING', x + w / 2, y + h - 10, red ? P.RED : P.ORANGE);
    return;
  }
  r.rectShade(x, y, w, h, 3, 0);
  r.rectD(x, y, w, h, P.TEAL, 0.25);
  for (let gx = x + 6; gx < x + w; gx += 10) r.vline(gx, y + 1, y + h - 2, LUT[(5 << 5) | P.CODEC]);
  for (let gy = y + 4; gy < y + h; gy += 10) r.hline(x + 1, x + w - 2, gy, LUT[(5 << 5) | P.CODEC]);
  r.frame(x, y, w, h, al.mode === 3 ? P.YELLOW : P.CODEC);
  const p = g.player, yaw = g.cam.yaw;
  const sy = Math.sin(yaw), cy = Math.cos(yaw);
  const S = 0.042, cx0 = x + w / 2, cy0 = y + h / 2 + 6;
  const to = (wx: number, wy: number): [number, number] => {
    const dx = wx - p.x, dy = wy - p.y;
    return [cx0 + (dx * sy - dy * cy) * S, cy0 - (dx * cy + dy * sy) * S];
  };
  const inR = (q: [number, number]) => q[0] > x + 1 && q[0] < x + w - 2 && q[1] > y + 1 && q[1] < y + h - 2;
  const wd = g.world;
  const start = Math.max(0, p.idx - 260), N = wd.N;
  for (let k = -260; k < 260; k += 3) {
    const i = (p.idx + k + N) % N;
    const q = to(wd.tpx[i], wd.tpy[i]);
    if (inR(q)) r.px(q[0], q[1], P.CODEC2);
  }
  void start;
  for (const c of g.cars) {
    const q = to(c.x, c.y);
    if (!inR(q)) continue;
    if (c.cop) {
      const a = c.heading;
      for (const da of [-0.33, 0.33]) {
        const e = to(c.x + Math.cos(a + da) * 440, c.y + Math.sin(a + da) * 440);
        r.line(q[0], q[1], e[0], e[1], P.ROYAL);
      }
      r.rect(q[0] - 1, q[1] - 1, 3, 3, P.SKY);
    } else r.rect(q[0], q[1], 2, 2, P.GREY);
  }
  for (const l of wd.letters) { if (l.got) continue; const q = to(l.x, l.y); if (inR(q)) r.rect(q[0] - 1, q[1] - 1, 2, 2, P.YELLOW); }
  for (const b of g.bikes) {
    if (b === p || b.state === 'out') continue;
    const q = to(b.x, b.y);
    if (!inR(q)) continue;
    r.rect(q[0] - 1, q[1] - 1, b.isBoss ? 3 : 2, b.isBoss ? 3 : 2, b.isBoss ? (Math.floor(g.time * 6) % 2 ? P.YELLOW : P.RED) : P.RED);
  }
  // player arrow
  const ha = p.heading;
  const fx = Math.cos(ha), fy = Math.sin(ha);
  const tip = to(p.x + fx * 90, p.y + fy * 90);
  r.line(cx0, cy0, tip[0], tip[1], P.WHITE);
  r.rect(cx0 - 1, cy0 - 1, 3, 3, P.WHITE);
}

// ------------------------------------------------------------------ title / logo
export function drawLogo(r: Renderer, t: number, y = 14) {
  const k = kanjiMask('暴走族', 30);
  const kx = W / 2 - k.w / 2;
  drawMask(r, kanjiMask('暴走族', 30), kx + 2, y + 2, P.NIGHT);
  drawMask(r, kanjiMask('暴走族', 30), kx, y, P.HOTPINK, P.NIGHT, [P.PINK, P.HOTPINK, P.HOTPINK, P.RED]);
  const bob = Math.round(Math.sin(t * 2) * 1.5);
  const grad = [P.YELLOW, P.YELLOW, P.ORANGE, P.ORANGE, P.RED, P.RED, P.DRED];
  drawTextC(r, "BŌSŌ '86", W / 2, y + 36 + bob, P.YELLOW, { sc: 6, outline: P.NIGHT, shadow: P.HOTPINK, grad });
  const sub = 'KAMIKAZE RUN';
  drawTextC(r, sub, W / 2, y + 84, P.SKY, { sc: 2, outline: P.NIGHT, grad: [P.PALE, P.SKY, P.SKY, P.ROYAL] });
}

// ------------------------------------------------------------------ codec portraits
export function portrait(r: Renderer, x: number, y: number, who: 'gramps' | 'kaze', talk: boolean, t: number) {
  const w = 64, h = 74;
  r.rect(x, y, w, h, P.NIGHT);
  const G1 = P.TEAL, G2 = P.CODEC, G3 = P.CODEC2, DK = P.GRASS;
  const cx = x + w / 2, cy = y + 40;
  r.rect(x + 8, y + h - 16, w - 16, 16, DK); // shoulders
  r.rect(x + 4, y + h - 10, w - 8, 10, DK);
  // neck
  r.rect(cx - 6, cy + 14, 12, 10, G1);
  // head
  for (let j = -22; j <= 18; j++) for (let i = -15; i <= 15; i++) {
    const e = (i * i) / (15 * 15) + (j * j) / (j < 0 ? 22 * 22 : 18 * 18);
    if (e <= 1) r.px(cx + i, cy + j, i > 6 ? G1 : e > 0.8 ? G1 : G2);
  }
  if (who === 'gramps') {
    for (let i = -16; i <= 16; i++) for (let j = -26; j <= -12; j++) if (i * i / 256 + (j + 18) * (j + 18) / 64 < 1) r.px(cx + i, cy + j, G3);
    r.rect(cx - 13, cy - 4, 26, 5, P.NIGHT); r.hline(cx - 12, cx - 3, cy - 3, G1); // shades
    r.rect(cx - 8, cy + 7, 16, 3, G3); // moustache
    r.line(cx + 6, cy - 12, cx + 10, cy - 1, G1); // scar
  } else {
    // regent pompadour
    for (let i = -17; i <= 20; i++) for (let j = -32; j <= -12; j++) {
      const e = ((i - 3) * (i - 3)) / 380 + ((j + 22) * (j + 22)) / 100;
      if (e < 1) r.px(cx + i, cy + j, e < 0.5 && i > 4 ? G2 : DK);
    }
    r.rect(cx - 15, cy - 13, 30, 3, G3); // hachimaki
    r.rect(cx - 9, cy - 4, 6, 2, P.NIGHT); r.rect(cx + 3, cy - 4, 6, 2, P.NIGHT); // eyes
    r.line(cx - 10, cy - 7, cx - 3, cy - 6, P.NIGHT); r.line(cx + 3, cy - 6, cx + 10, cy - 7, P.NIGHT);
    r.rect(cx - 10, cy + 3, 20, 11, G3); // mask
    r.hline(cx - 9, cx + 9, cy + 6, G2);
  }
  if (who === 'gramps') {
    const open = talk && Math.floor(t * 10) % 2 === 0;
    r.rect(cx - 5, cy + 11, 10, open ? 3 : 1, P.NIGHT);
  } else if (talk && Math.floor(t * 10) % 2 === 0) r.hline(cx - 6, cx + 6, cy + 10, G2);
  // scanlines + frame
  for (let j = 0; j < h; j += 2) r.rectShade(x, y + j, w, 1, 6);
  r.frame(x - 1, y - 1, w + 2, h + 2, P.CODEC);
  r.frame(x - 3, y - 3, w + 6, h + 6, P.GRASS);
}

// ------------------------------------------------------------------ jalapeño ident
export function drawPepper(r: Renderer, x: number, y: number, sc: number) {
  const L = 40;
  const cl = (u: number) => Math.pow(u / L, 2.2) * 9;                // droops toward the tip
  const rad = (u: number) => (u < 5 ? 7.5 * Math.sqrt(1 - ((5 - u) / 5.5) ** 2) : 7.5 * (1 - 0.72 * Math.pow((u - 5) / (L - 5), 2.4)));
  const px = (u: number, v: number, c: number) => r.rect(x + u * sc, y + Math.round(v) * sc, sc, sc, c);
  for (let u = 0; u <= L; u++) {
    const c = cl(u), rr = Math.max(1.2, rad(u));
    for (let v = -Math.ceil(rr) - 1; v <= Math.ceil(rr) + 1; v++) if (Math.abs(v) <= rr + 1) px(u, c + v, P.NIGHT);
  }
  px(L + 1, cl(L), P.NIGHT);
  for (let u = 0; u <= L; u++) {
    const c = cl(u), rr = Math.max(1.2, rad(u));
    for (let v = -Math.floor(rr); v <= Math.floor(rr); v++) {
      const f = v / rr;
      let col: number = f < -0.45 ? P.LIME : f > 0.5 ? P.GRASS : P.CODEC;
      if (f < -0.55 && f > -0.85 && u > 7 && u < L - 10) col = P.CODEC2;
      px(u, c + v, col);
    }
  }
  // calyx + curled stem
  for (let v = -6; v <= 6; v++) px(-1, v * 0.9, Math.abs(v) > 4 ? P.NIGHT : P.OLIVE);
  for (let v = -4; v <= 4; v++) px(-2, v, P.OLIVE2);
  const stem: [number, number][] = [[-3, 0], [-4, -1], [-5, -2], [-6, -3], [-6, -4], [-5, -5], [-4, -6]];
  for (const [u, v] of stem) { px(u, v, P.OLIVE2); px(u, v + 1, P.OLIVE); }
}
export function drawIdent(r: Renderer, t: number, progress: number, ready: boolean) {
  r.clear(P.BLACK);
  const dropT = clamp(t / 0.7, 0, 1);
  const py = -60 + (H / 2 - 40 + 60) * easeOutBack(dropT);
  drawPepper(r, W / 2 - 54, py - 14, 3);
  if (t > 0.75) {
    const txt = 'JALAPEÑO SEED';
    const n = Math.min(txt.length, Math.floor((t - 0.75) / 0.045));
    drawTextC(r, txt.slice(0, n).padEnd(txt.length, ' '), W / 2, H / 2 + 22, P.LIME, { sc: 2, grad: [P.CODEC2, P.LIME, P.LIME, P.CODEC, P.GRASS] });
    if (t > 1.5) drawTextC(r, 'P R O D U C T I O N S', W / 2, H / 2 + 42, P.LGREY);
    // seed sprout
    if (t > 1.8) {
      const sx = W / 2 + 76, sy = H / 2 + 10;
      r.rect(sx, sy, 5, 3, P.CREAM); r.rect(sx + 1, sy - 1, 3, 1, P.CREAM);
      const g = clamp((t - 1.8) / 0.5, 0, 1);
      for (let k = 0; k < Math.round(g * 6); k++) r.px(sx + 2, sy - 1 - k, P.LIME);
      if (g >= 1) { r.rect(sx - 1, sy - 8, 3, 2, P.LIME); r.rect(sx + 3, sy - 9, 3, 2, P.LIME); }
    }
    for (let k = 0; k < 10; k++) {
      const a = k * 2.4 + t * 2, d = 50 + ((t * 40 + k * 13) % 30);
      if (t > 1 && t < 2.6 && (k + Math.floor(t * 10)) % 3 === 0) r.px(W / 2 + Math.cos(a) * d * 1.6, H / 2 - 10 + Math.sin(a) * d * 0.6, P.YELLOW);
    }
  }
  if (!ready || t > 3.4) {
    if (!ready) {
      drawText(r, 'NOW LOADING' + '...'.slice(0, Math.floor(t * 3) % 4), W - 110, H - 16, P.LGREY);
      meter(r, W - 110, H - 6, 100, 2, progress, P.LIME);
    }
  }
}
