// Keyboard + gamepad, merged into named actions with edge detection.
export type Act = 'up' | 'down' | 'left' | 'right' | 'throttle' | 'brake' | 'drift' | 'boost' | 'punch' | 'kick'
  | 'wheelie' | 'kaito' | 'flag' | 'cam' | 'cam1' | 'cam2' | 'cam3' | 'pause' | 'ok' | 'back' | 'music' | 'any';

const KEYMAP: Record<string, Act[]> = {
  ArrowUp: ['up', 'throttle'], KeyW: ['up', 'throttle'], ArrowDown: ['down', 'brake'], KeyS: ['down', 'brake'],
  ArrowLeft: ['left'], KeyA: ['left'], ArrowRight: ['right'], KeyD: ['right'],
  ShiftLeft: ['drift'], ShiftRight: ['drift'], Space: ['boost'], KeyJ: ['punch'], KeyZ: ['punch'], KeyK: ['kick'], KeyX: ['kick'],
  KeyI: ['wheelie'], KeyQ: ['wheelie'], KeyL: ['kaito'], KeyE: ['kaito'], KeyF: ['flag'], KeyC: ['cam'], Digit1: ['cam1'], Digit2: ['cam2'], Digit3: ['cam3'],
  Escape: ['pause', 'back'], KeyP: ['pause'], Enter: ['ok'], NumpadEnter: ['ok'], Backspace: ['back'], KeyM: ['music'],
};

export class Input {
  down = new Set<Act>();
  private prev = new Set<Act>();
  private kb = new Set<Act>();
  private pad = new Set<Act>();
  private latch = new Set<Act>();
  steerAxis = 0; throttleAxis = 0; brakeAxis = 0;
  anyPressed = false;
  usingPad = false;
  constructor() {
    window.addEventListener('keydown', (e) => {
      const a = KEYMAP[e.code];
      if (a) { a.forEach((x) => { this.kb.add(x); if (!e.repeat) this.latch.add(x); }); e.preventDefault(); }
      this.kb.add('any'); this.anyPressed = true; this.usingPad = false;
      if (!e.repeat) this.latch.add('any');
      if (e.code === 'Space' || e.code === 'KeyJ' || e.code === 'KeyZ') { this.kb.add('ok'); if (!e.repeat) this.latch.add('ok'); }
    });
    window.addEventListener('keyup', (e) => {
      const a = KEYMAP[e.code];
      if (a) a.forEach((x) => this.kb.delete(x));
      if (e.code === 'Space' || e.code === 'KeyJ' || e.code === 'KeyZ') this.kb.delete('ok');
      this.kb.delete('any');
    });
    window.addEventListener('blur', () => this.kb.clear());
  }
  poll() {
    this.prev = new Set(this.down);
    this.pad.clear();
    this.steerAxis = 0; this.throttleAxis = 0; this.brakeAxis = 0;
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    for (const gp of pads) {
      if (!gp) continue;
      const b = (i: number) => !!gp.buttons[i] && gp.buttons[i].pressed;
      const v = (i: number) => (gp.buttons[i] ? gp.buttons[i].value : 0);
      const ax = gp.axes[0] ?? 0, ay = gp.axes[1] ?? 0;
      if (Math.abs(ax) > 0.2) this.steerAxis = ax;
      if (ax < -0.5 || b(14)) this.pad.add('left');
      if (ax > 0.5 || b(15)) this.pad.add('right');
      if (ay < -0.5 || b(12)) this.pad.add('up');
      if (ay > 0.5 || b(13)) this.pad.add('down');
      this.throttleAxis = Math.max(v(7), b(0) && false ? 1 : 0);
      this.brakeAxis = v(6);
      if (this.throttleAxis > 0.1) this.pad.add('throttle');
      if (this.brakeAxis > 0.1) this.pad.add('brake');
      if (b(0)) { this.pad.add('boost'); this.pad.add('ok'); }
      if (b(2)) this.pad.add('punch');
      if (b(1)) { this.pad.add('kick'); this.pad.add('back'); }
      if (b(3)) this.pad.add('wheelie');
      if (b(5)) this.pad.add('drift');
      if (b(4)) this.pad.add('kaito');
      if (b(12)) this.pad.add('flag');
      if (b(8)) this.pad.add('cam');
      if (b(9)) this.pad.add('pause');
      if (gp.buttons.some((x) => x.pressed)) { this.pad.add('any'); this.usingPad = true; }
    }
    this.down = new Set([...this.kb, ...this.pad, ...this.latch]);
    this.latch.clear();
  }
  held(a: Act) { return this.down.has(a); }
  hit(a: Act) { return this.down.has(a) && !this.prev.has(a); }
  steer() {
    if (this.steerAxis) return this.steerAxis;
    return (this.held('right') ? 1 : 0) - (this.held('left') ? 1 : 0);
  }
  thr() { return Math.max(this.throttleAxis, this.held('throttle') ? 1 : 0); }
  brk() { return Math.max(this.brakeAxis, this.held('brake') ? 1 : 0); }
}
