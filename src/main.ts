// BŌSŌ '86: KAMIKAZE RUN — boot, scenes, loop.
import { Renderer, W, H } from './renderer';
import { P } from './palette';
import { Input } from './input';
import { AudioSys } from './audio';
import { buildModels, ModelLib } from './models';
import { World } from './world';
import { Game, Settings, LAPS, ord } from './game';
import { drawText, drawTextC, drawTextR, kanjiMask, drawMask, textW } from './font';
import { ffWin, menu, hand, drawHUD, drawLogo, portrait, drawIdent, mgsFrame, MenuItem } from './ui';
import { CAM_NAMES } from './camera';
import { clamp, fmtInt, fmtTime } from './mathx';

type Scene = 'gate' | 'ident' | 'title' | 'codec' | 'race' | 'results' | 'gameover';

const canvas = document.getElementById('c') as HTMLCanvasElement;
const crt = document.getElementById('crt') as HTMLDivElement | null;
const r = new Renderer(canvas);
(window as unknown as Record<string, unknown>).__r = r;
const input = new Input();
const audio = new AudioSys();

const DEF: Settings = { music: true, sfx: 0.8, crt: true, shake: true, cam: 1 };
let settings: Settings = { ...DEF };
try { const s = localStorage.getItem('boso86'); if (s) settings = { ...DEF, ...JSON.parse(s) }; } catch { /* storage unavailable */ }
const save = () => { try { localStorage.setItem('boso86', JSON.stringify(settings)); } catch { /* ignore */ } };
const applySettings = () => {
  audio.setMusic(settings.music); audio.setSfxVol(settings.sfx);
  if (crt) crt.style.display = settings.crt ? 'block' : 'none';
};
applySettings();

let models: ModelLib | null = null;
let world: World | null = null;
let gen: Generator<number> | null = null;
let genP = 0, genDone = false;

let scene: Scene = 'gate';
let sceneT = 0;
let game: Game | null = null;
let attract: Game | null = null;
let titleSub: 'menu' | 'howto' | 'options' = 'menu';
let sel = 0, howPage = 0;
let paused = false, pauseSel = 0;
let codecLine = 0, codecChars = 0;
let resSel = 0, goSel = 0;
let lastMode: 'run' | 'free' = 'run';
const fade = { a: 0, dir: 0, next: null as null | (() => void) };
let fps = 60, fpsAcc = 0, fpsN = 0;

function go(fn: () => void) { if (fade.dir !== 0) return; fade.dir = 1; fade.next = fn; }
function setScene(s: Scene) { scene = s; sceneT = 0; sel = 0; }

function resize() {
  const sc = Math.min(window.innerWidth / W, window.innerHeight / H);
  const isc = sc >= 1 ? Math.floor(sc) : sc;
  canvas.style.width = `${Math.floor(W * isc)}px`;
  canvas.style.height = `${Math.floor(H * isc)}px`;
}
window.addEventListener('resize', resize);
resize();
// audio may only start inside a real user-gesture handler (sandboxed frames are strict)
canvas.addEventListener('pointerdown', () => { if (scene === 'gate') startFromGate(); else audio.init(); });
window.addEventListener('keydown', () => { if (scene === 'gate') startFromGate(); else audio.init(); });

function startFromGate() {
  audio.init(); applySettings();
  setScene('ident');
  audio.ident();
}

// ------------------------------------------------------------------ codec script
const CODEC: { who: 'gramps' | 'kaze'; text: string }[] = [
  { who: 'gramps', text: "KAZE. IT'S GRAMPS. YOU READING ME?" },
  { who: 'kaze', text: 'LOUD AND CLEAR, OLD MAN.' },
  { who: 'gramps', text: 'TETSU AND HIS NEON ORCHIDS ARE RUNNING THE BAYSHORE LOOP TONIGHT. THREE LAPS, NO RULES.' },
  { who: 'gramps', text: 'BEAT THEM TO THE LINE. KNOCK TETSU OFF HIS BIKE IF YOU CAN. J PUNCHES, K KICKS.' },
  { who: 'kaze', text: '...AND THE COPS?' },
  { who: 'gramps', text: "PATROLS ON THE LOOP. IF THEY CATCH YOU REVVING OR BRAWLING, IT'S AN ALERT. LOSE THEM." },
  { who: 'gramps', text: 'GRAB THE T-O-K-K-O BANNERS FOR THE OLD CREW. TWO HANG ABOVE THE RAMPS.' },
  { who: 'kaze', text: "YOROSHIKU. I'M RIDING OUT." },
];
function wrap(s: string, n: number) {
  const words = s.split(' '); const out: string[] = []; let cur = '';
  for (const w of words) { if ((cur + ' ' + w).trim().length > n) { out.push(cur.trim()); cur = w; } else cur += ' ' + w; }
  if (cur.trim()) out.push(cur.trim());
  return out;
}

function newGame(mode: 'run' | 'free') {
  lastMode = mode;
  game = new Game(world!, models!, audio, input, mode, settings);
  paused = false;
  audio.startEngine();
  audio.play('race');
  setScene('race');
}
function toTitle() {
  game = null;
  attract = new Game(world!, models!, audio, input, 'attract', settings);
  audio.startEngine();
  audio.play('title');
  titleSub = 'menu';
  setScene('title');
}

// ------------------------------------------------------------------ update
function update(dt: number) {
  sceneT += dt;
  if (input.hit('music')) { settings.music = !settings.music; applySettings(); save(); }
  switch (scene) {
    case 'gate':
      break;
    case 'ident': {
      if (!models) { models = buildModels(); world = new World(models); gen = world.generate(); }
      if (gen && !genDone) {
        const t0 = performance.now();
        while (performance.now() - t0 < 14) { const n = gen.next(); if (n.done) { genDone = true; break; } genP = n.value; }
      }
      if (genDone && (sceneT > 3.6 || (sceneT > 1.2 && input.hit('ok')))) go(() => toTitle());
      break;
    }
    case 'title': {
      attract?.update(dt);
      if (titleSub === 'menu') {
        const items = 4;
        if (input.hit('up')) { sel = (sel + items - 1) % items; audio.menuMove(); }
        if (input.hit('down')) { sel = (sel + 1) % items; audio.menuMove(); }
        if (input.hit('ok') && sceneT > 0.4) {
          audio.menuOk();
          if (sel === 0) go(() => { audio.silenceEngine(); setScene('codec'); codecLine = 0; codecChars = 0; audio.play('none'); audio.codecRing(); });
          else if (sel === 1) go(() => newGame('free'));
          else if (sel === 2) { titleSub = 'howto'; howPage = 0; }
          else { titleSub = 'options'; sel = 0; }
        }
      } else if (titleSub === 'howto') {
        if (input.hit('left') || input.hit('right')) { howPage = 1 - howPage; audio.menuMove(); }
        if (input.hit('back') || input.hit('ok')) { if (input.hit('ok') && howPage === 0) { howPage = 1; audio.menuMove(); } else { titleSub = 'menu'; sel = 2; audio.menuBack(); } }
      } else {
        const n = 6;
        if (input.hit('up')) { sel = (sel + n - 1) % n; audio.menuMove(); }
        if (input.hit('down')) { sel = (sel + 1) % n; audio.menuMove(); }
        const lr = (input.hit('right') ? 1 : 0) - (input.hit('left') ? 1 : 0);
        const ok = input.hit('ok');
        if (lr || ok) {
          const d = lr || 1;
          if (sel === 0) settings.music = !settings.music;
          else if (sel === 1) settings.sfx = clamp(Math.round((settings.sfx + d * 0.1) * 10) / 10, 0, 1);
          else if (sel === 2) settings.crt = !settings.crt;
          else if (sel === 3) settings.shake = !settings.shake;
          else if (sel === 4) settings.cam = (settings.cam + d + 3) % 3;
          else if (sel === 5 && ok) { titleSub = 'menu'; sel = 3; audio.menuBack(); }
          if (sel !== 5) { applySettings(); save(); audio.menuMove(); }
        }
        if (input.hit('back')) { titleSub = 'menu'; sel = 3; audio.menuBack(); }
      }
      break;
    }
    case 'codec': {
      const line = CODEC[codecLine];
      if (sceneT > 0.8) {
        const prev = Math.floor(codecChars);
        codecChars = Math.min(line.text.length, codecChars + dt * 45);
        if (Math.floor(codecChars) !== prev && prev % 2 === 0) audio.blip();
      }
      if (input.hit('ok')) {
        if (codecChars < line.text.length) codecChars = line.text.length;
        else if (codecLine < CODEC.length - 1) { codecLine++; codecChars = 0; audio.menuMove(); }
        else go(() => newGame('run'));
      }
      if (input.hit('back') || input.hit('pause')) go(() => newGame('run'));
      break;
    }
    case 'race': {
      const g = game!;
      if (paused) {
        const n = 4;
        if (input.hit('up')) { pauseSel = (pauseSel + n - 1) % n; audio.menuMove(); }
        if (input.hit('down')) { pauseSel = (pauseSel + 1) % n; audio.menuMove(); }
        if (pauseSel === 1 && (input.hit('left') || input.hit('right'))) { g.cam.cycle(); audio.menuMove(); }
        if (input.hit('ok')) {
          audio.menuOk();
          if (pauseSel === 0) { paused = false; }
          else if (pauseSel === 1) g.cam.cycle();
          else if (pauseSel === 2) go(() => newGame(lastMode));
          else go(() => toTitle());
        }
        if (input.hit('pause') && sceneT > 0.2) { paused = false; audio.menuBack(); }
        g.cam.update(dt, g.player.x, g.player.y, g.player.z, g.player.heading, 0);
        break;
      }
      if (input.hit('pause')) { paused = true; pauseSel = 0; audio.menuOk(); audio.silenceEngine(); sceneT = 0; break; }
      if (input.hit('cam')) g.cam.cycle();
      if (input.hit('cam1')) g.cam.setMode(0);
      if (input.hit('cam2')) g.cam.setMode(1);
      if (input.hit('cam3')) g.cam.setMode(2);
      const steps = dt > 1 / 45 ? 2 : 1;
      for (let k = 0; k < steps; k++) g.update(dt / steps);
      if (g.phase === 'done' && g.phaseT > 3.5) { setScene('results'); resSel = 0; audio.play('results'); }
      if (g.phase === 'dead' && g.phaseT > 1.4) { setScene('gameover'); goSel = 0; audio.play('none'); }
      break;
    }
    case 'results': {
      game!.update(dt);
      if (sceneT > 2.6) {
        if (input.hit('up') || input.hit('down')) { resSel = 1 - resSel; audio.menuMove(); }
        if (input.hit('ok')) { audio.menuOk(); go(() => (resSel === 0 ? newGame(lastMode) : toTitle())); }
      }
      break;
    }
    case 'gameover': {
      if (sceneT > 2) {
        if (input.hit('up') || input.hit('down')) { goSel = 1 - goSel; audio.menuMove(); }
        if (input.hit('ok')) { audio.menuOk(); go(() => (goSel === 0 ? newGame(lastMode) : toTitle())); }
      }
      break;
    }
  }
  if (fade.dir !== 0) {
    fade.a += dt * 3.2 * fade.dir;
    if (fade.dir > 0 && fade.a >= 1) { fade.a = 1; fade.dir = -1; const f = fade.next; fade.next = null; if (f) f(); }
    else if (fade.dir < 0 && fade.a <= 0) { fade.a = 0; fade.dir = 0; }
  }
}

// ------------------------------------------------------------------ render
function render() {
  r.resetPost();
  switch (scene) {
    case 'gate': {
      r.clear(P.BLACK);
      drawTextC(r, 'JALAPEÑO SEED PRODUCTIONS', W / 2, 70, P.LIME);
      drawTextC(r, 'PRESENTS', W / 2, 82, P.GREY);
      if (Math.floor(sceneT * 2) % 2 === 0) drawTextC(r, 'CLICK OR PRESS ANY KEY', W / 2, 120, P.WHITE, { sc: 1 });
      drawTextC(r, 'SOUND ON - HEADPHONES RECOMMENDED', W / 2, 190, P.ASPH);
      break;
    }
    case 'ident': drawIdent(r, sceneT, genP, genDone); break;
    case 'title': renderTitle(); break;
    case 'codec': renderCodec(); break;
    case 'race': {
      const g = game!;
      g.render(r);
      drawHUD(r, g);
      if (paused) renderPause(g);
      break;
    }
    case 'results': {
      game!.render(r);
      renderResults(game!);
      break;
    }
    case 'gameover': {
      game!.render(r);
      renderGameOver();
      break;
    }
  }
  if (fade.a > 0) r.rectD(0, 0, W, H, P.BLACK, fade.a);
  if (scene !== 'gate' && scene !== 'ident' && (window as unknown as { BOSO_FPS?: boolean }).BOSO_FPS) drawText(r, `${fps | 0} FPS`, 4, H - 9, P.LIME, { outline: P.NIGHT });
  r.present();
}

function renderTitle() {
  const g = attract!;
  g.render(r);
  r.rectShade(0, 0, W, H, 6);
  if (titleSub === 'menu') {
    drawLogo(r, sceneT, 10);
    menu(r, [{ label: 'START RUN' }, { label: 'FREE RIDE' }, { label: 'HOW TO PLAY' }, { label: 'OPTIONS' }], sel, W / 2 - 62, 122, 124, sceneT);
    const hints = ['3 LAPS. BEAT TETSU. ESCAPE THE COPS.', 'NO CLOCK. JUST STYLE.', 'CONTROLS, TRICKS AND COMBOS.', 'SOUND, CRT FILTER, CAMERA.'];
    drawTextC(r, hints[sel], W / 2, 178, P.PALE, { outline: P.NIGHT });
    drawTextC(r, 'WATCH THE CAMERA: TOP / ISO / 3RD BLEND LIVE  -  C IN-GAME', W / 2, 192, P.LGREY, { outline: P.NIGHT });
    drawTextC(r, '2026 JALAPEÑO SEED PRODUCTIONS', W / 2, H - 10, P.GREY, { outline: P.NIGHT });
  } else if (titleSub === 'howto') {
    ffWin(r, 16, 10, W - 32, H - 20);
    if (howPage === 0) {
      drawTextC(r, 'CONTROLS  1/2', W / 2, 18, P.YELLOW);
      const L: [string, string][] = [
        ['W / UP', 'THROTTLE'], ['S / DOWN', 'BRAKE'], ['A D / LEFT RIGHT', 'STEER'], ['SHIFT', 'DRIFT'],
        ['SPACE', 'NITRO  (SPECIAL FULL = KAMIKAZE)'], ['J / Z', 'PUNCH  (HOLD A OR D TO AIM)'], ['K / X', 'KICK'],
        ['I / Q', 'WHEELIE  (W/S TO BALANCE)'], ['L / E', 'KAITO REV-CALL'], ['F', 'FLAG WAVE'],
        ['C  OR  1 2 3', 'CAMERA  TOP / ISO / 3RD'], ['ESC / P', 'PAUSE'], ['M', 'MUSIC ON/OFF'],
      ];
      L.forEach(([k, v], i) => { drawText(r, k, 30, 32 + i * 11, P.WHITE); drawText(r, v, 150, 32 + i * 11, P.LGREY); });
      drawTextC(r, 'GAMEPAD: RT GAS  LT BRAKE  A NITRO  X PUNCH  B KICK  Y WHEELIE', W / 2, H - 22, P.SKY);
    } else {
      drawTextC(r, 'TRICKS + COMBOS  2/2', W / 2, 18, P.YELLOW);
      const L: [string, string][] = [
        ['CHAIN TRICKS', 'WITHIN 2.4S TO BUILD A MULTIPLIER'], ['NEAR MISS', 'SKIM PAST TRAFFIC'], ['DRIFT / WHEELIE', 'HOLD FOR POINTS'],
        ['JAKOU WEAVE', 'ZIGZAG FAST, LEFT-RIGHT-LEFT...'], ['RAMPS', 'J K OR F IN THE AIR = AIR TRICK'], ['LAND CLEAN', 'OR YOU BAIL AND LOSE THE COMBO'],
        ['K.O. RIVALS', 'PUNCH/KICK UNTIL THEY DROP'], ['T-O-K-K-O', 'FIVE LETTERS ON THE LOOP'], ['SPECIAL FULL', 'SPACE = KAMIKAZE: SMASH CARS'],
        ['COPS', 'REVVING/FIGHTING IN SIGHT = ALERT'], ['ALERT', 'GET 520+ AWAY TO DRAIN THE TIMER'],
      ];
      L.forEach(([k, v], i) => { drawText(r, k, 30, 32 + i * 12, P.WHITE); drawText(r, v, 150, 32 + i * 12, P.LGREY); });
    }
    drawTextC(r, '< > PAGE    ENTER / ESC BACK', W / 2, H - 12 - 0, P.GREY);
  } else {
    drawLogo(r, sceneT, 10);
    const vol = '#'.repeat(Math.round(settings.sfx * 10)).padEnd(10, '-');
    const items: MenuItem[] = [
      { label: 'MUSIC', value: settings.music ? 'ON' : 'OFF' },
      { label: 'SFX VOLUME', value: vol },
      { label: 'CRT FILTER', value: settings.crt ? 'ON' : 'OFF' },
      { label: 'SCREEN SHAKE', value: settings.shake ? 'ON' : 'OFF' },
      { label: 'START CAMERA', value: CAM_NAMES[settings.cam] },
      { label: 'BACK' },
    ];
    menu(r, items, sel, W / 2 - 90, 118, 180, sceneT, 'OPTIONS');
  }
}

function renderCodec() {
  r.clear(P.BLACK);
  const t = sceneT;
  const line = CODEC[Math.min(codecLine, CODEC.length - 1)];
  const talking = codecChars < line.text.length && Math.floor(codecChars) > 0;
  // frame
  for (let y = 0; y < H; y += 3) r.hline(0, W - 1, y, P.NIGHT);
  if (t < 0.8) {
    if (Math.floor(t * 6) % 2 === 0) drawTextC(r, 'CALL', W / 2, 60, P.CODEC2, { sc: 3 });
    drawTextC(r, 'PUSH SELECT', W / 2, 96, P.CODEC);
  }
  const open = clamp((t - 0.4) / 0.4, 0, 1);
  if (open > 0) {
    const ph = Math.round(74 * open);
    portrait(r, 34, 22 + (74 - ph) / 2, 'gramps', line.who === 'gramps' && talking, t);
    portrait(r, W - 98, 22 + (74 - ph) / 2, 'kaze', line.who === 'kaze' && talking, t);
    if (open < 1) { r.rect(30, 18, 72, (74 - ph) / 2 + 2, P.BLACK); r.rect(30, 22 + (74 + ph) / 2, 72, (74 - ph) / 2 + 4, P.BLACK); r.rect(W - 102, 18, 72, (74 - ph) / 2 + 2, P.BLACK); r.rect(W - 102, 22 + (74 + ph) / 2, 72, (74 - ph) / 2 + 4, P.BLACK); }
    drawTextC(r, 'GRAMPS', 66, 102, P.CODEC2); drawTextC(r, 'KAZE', W - 66, 102, P.CODEC2);
    // frequency
    mgsFrame(r, W / 2 - 58, 30, 116, 52);
    drawTextC(r, 'PTT', W / 2, 35, P.CODEC);
    drawTextC(r, '140.86', W / 2, 46, P.CODEC2, { sc: 3 });
    for (let k = 0; k < 14; k++) {
      const hgt = 2 + ((Math.sin(t * 9 + k) * 0.5 + 0.5) * (talking ? 8 : 2)) | 0;
      r.rect(W / 2 - 42 + k * 6, 76 - hgt, 4, hgt, k < 10 ? P.CODEC : P.CODEC2);
    }
    // dialogue
    mgsFrame(r, 18, 124, W - 36, 74);
    drawText(r, line.who === 'gramps' ? 'GRAMPS:' : 'KAZE:', 28, 131, P.CODEC);
    const shown = line.text.slice(0, Math.floor(codecChars));
    wrap(shown, 54).forEach((l, i) => drawText(r, l, 28, 144 + i * 11, P.CODEC2));
    if (codecChars >= line.text.length && Math.floor(t * 3) % 2) drawTextR(r, '>> ENTER', W - 26, 186, P.CODEC);
    drawText(r, 'ESC SKIP', 28, 186, P.GRASS);
  }
}

function renderPause(g: Game) {
  r.rectShade(0, 0, W, H, 4);
  drawTextC(r, 'PAUSE', W / 2, 30, P.WHITE, { sc: 3, outline: P.NIGHT });
  menu(r, [{ label: 'RESUME' }, { label: 'CAMERA', value: CAM_NAMES[g.cam.mode] }, { label: 'RESTART' }, { label: 'QUIT TO TITLE' }], pauseSel, 40, 70, 140, sceneT);
  ffWin(r, 196, 70, 150, 92);
  drawText(r, 'GOALS', 206, 77, P.YELLOW);
  g.goals().forEach((gl, i) => {
    drawText(r, gl.done ? '[X]' : '[ ]', 206, 91 + i * 11, gl.done ? P.LIME : P.LGREY);
    drawText(r, gl.text, 228, 91 + i * 11, gl.done ? P.WHITE : P.LGREY);
  });
  drawTextC(r, 'SCORE ' + fmtInt(g.score) + '    BEST COMBO ' + fmtInt(g.bestCombo), W / 2, 176, P.PALE, { outline: P.NIGHT });
}

const RANKS: [string, string, string][] = [['S', '特攻隊長', 'TOKKO CAPTAIN'], ['A', '総長', 'GANG LEADER'], ['B', '親衛隊', 'ELITE GUARD'], ['C', '特攻隊', 'FRONT RIDER'], ['D', '見習い', 'APPRENTICE']];
function renderResults(g: Game) {
  const t = sceneT;
  r.rectShade(0, 0, W, H, 5);
  const title = g.mode === 'run' ? (g.endReason === 'TIME UP' ? 'TIME UP' : 'RUN COMPLETE') : 'RIDE OVER';
  drawTextC(r, title, W / 2, 8, P.YELLOW, { sc: 3, outline: P.NIGHT, shadow: P.HOTPINK, grad: [P.YELLOW, P.YELLOW, P.ORANGE, P.RED] });
  ffWin(r, 14, 36, 178, 128);
  const rows: [string, string][] = [
    ['PLACE', g.finishPlace ? ord(g.finishPlace) : 'DNF'],
    ['TIME', g.finishPlace ? fmtTime(g.finishTime, true) : '--:--'],
    ['SCORE', fmtInt(g.score)],
    ['BEST COMBO', fmtInt(g.bestCombo)],
    ['K.O.S', String(g.kos)],
    ['NEAR MISSES', String(g.nearMisses)],
    ['TOP SPEED', `${Math.round(g.maxSpeed * 0.45)} KM/H`],
    ['T-O-K-K-O', `${g.lettersGot}/5`],
  ];
  const shown = Math.min(rows.length, Math.floor(t / 0.22));
  rows.slice(0, shown).forEach(([k, v], i) => { drawText(r, k, 24, 44 + i * 14, P.LGREY); drawTextR(r, v, 182, 44 + i * 14, P.WHITE); });
  const goals = g.goals();
  ffWin(r, 200, 36, 170, 92);
  drawText(r, 'GOALS', 210, 43, P.YELLOW);
  goals.forEach((gl, i) => { if (t > 1.8 + i * 0.12) { drawText(r, gl.done ? '[X]' : '[ ]', 210, 56 + i * 11, gl.done ? P.LIME : P.GREY); drawText(r, gl.text, 230, 56 + i * 11, gl.done ? P.WHITE : P.GREY); } });
  if (t > 2.3) {
    const done = goals.filter((x) => x.done).length;
    const ri = clamp(goals.length - done, 0, 4);
    const [rk, jp, en] = RANKS[g.mode === 'run' ? ri : Math.min(4, Math.max(0, goals.length - done - 1))];
    const pop = t < 2.42 ? 2 : 0;
    r.disc(232, 156, 17 + pop, P.RED); r.ring(232, 156, 19 + pop, P.WHITE);
    drawTextC(r, rk, 233, 146, P.WHITE, { sc: 3 + (pop ? 1 : 0), outline: P.NIGHT });
    const m = kanjiMask(jp, 14);
    drawMask(r, m, 258, 142, P.HOTPINK, P.NIGHT);
    drawText(r, en, 258, 160, P.YELLOW, { outline: P.NIGHT });
  }
  if (t > 2.6) menu(r, [{ label: 'RIDE AGAIN' }, { label: 'TITLE' }], resSel, 14, 170, 110, t);
  void LAPS; void textW; void hand;
}

function renderGameOver() {
  const t = sceneT;
  r.rectShade(0, 0, W, H, 3);
  r.rectD(0, 0, W, H, P.DRED, 0.2);
  const flick = t < 0.6 && Math.floor(t * 20) % 3 === 0;
  if (!flick) drawTextC(r, 'GAME OVER', W / 2, 62, P.RED, { sc: 5, outline: P.NIGHT, grad: [P.SALMON, P.RED, P.RED, P.DRED, P.DRED] });
  const cry = 'KAZE?  KAZE!  KAZEEEEEE!';
  const n = Math.min(cry.length, Math.max(0, Math.floor((t - 0.6) * 18)));
  drawTextC(r, cry.slice(0, n).padEnd(cry.length, ' '), W / 2, 112, P.WHITE);
  if (t > 2) {
    ['CONTINUE', 'EXIT'].forEach((s, i) => {
      drawTextC(r, s, W / 2, 140 + i * 14, goSel === i ? P.WHITE : P.GREY, { outline: P.NIGHT });
      if (goSel === i) { const x = W / 2 - textW(s) / 2 - 10; r.rect(x, 141 + i * 14, 1, 5, P.RED); r.rect(x + 1, 142 + i * 14, 1, 3, P.RED); r.rect(x + 2, 143 + i * 14, 1, 1, P.RED); }
    });
  }
}

// ------------------------------------------------------------------ loop
let last = performance.now();
function frame(now: number) {
  const raw = Math.max(0, (now - last) / 1000);
  const dt = Math.min(0.05, raw);
  last = now;
  fpsAcc += raw; fpsN++;
  if (fpsAcc > 0.5) { fps = fpsN / fpsAcc; fpsAcc = 0; fpsN = 0; }
  input.poll();
  update(dt);
  render();
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

// test hooks
(window as unknown as Record<string, unknown>).BOSO = {
  get scene() { return scene; }, get game() { return game; }, get attract() { return attract; },
  get fps() { return fps; }, get genDone() { return genDone; },
  start: startFromGate, newGame, toTitle,
};
void drawTextR;
