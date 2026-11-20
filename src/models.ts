// Procedural voxel models -> sprite stacks.
import { P } from './palette';
import { Vox, vbox, vell, vcylY, vcylZ, vline, glow, rotateVox, toStack, StackModel } from './voxel';
import { DEG, hashi } from './mathx';

// Colour slots remapped per gang / car
export const S_PRI = P.HOTPINK, S_SEC = P.YELLOW, S_COAT = P.PPINK;

const BW = 32, BD = 21, BH = 40, CY = 10;
const Y = (d: number) => CY + d;
export const BIKE_SCALE = 0.8;
const ORIGIN = [16, CY + 0.5, 0];
export const BIKE_PIPE = { x: (1 - 16) * BIKE_SCALE, y: 4 * BIKE_SCALE, z: 17 * BIKE_SCALE };
export const BIKE_TAIL = { x: (3 - 16) * BIKE_SCALE, z: 9 * BIKE_SCALE };

type Pose = 'none' | 'punchL' | 'punchR' | 'kickL' | 'kickR' | 'batL' | 'batR' | 'flag' | 'superman' | 'nofoot';
interface BikeOpts { pose?: Pose; rider?: boolean; bike?: boolean; flag?: boolean; }

function buildBike(o: BikeOpts): Vox {
  const g = new Vox(BW, BD, BH);
  const pose = o.pose ?? 'none';
  const TIRE = P.ASPH2, RIM = P.LGREY, CHR = P.LGREY, MET = P.GREY, BLK = P.NIGHT;
  const PRI = S_PRI, SEC = S_SEC, COAT = S_COAT, SKIN = P.CREAM, HAIR = P.NIGHT;
  if (o.bike !== false) {
    for (const wx of [8.5, 23.5]) {
      vcylY(g, wx, 4.5, 4.3, Y(-1), Y(1), TIRE);
      vcylY(g, wx, 4.5, 2.4, Y(-1), Y(1), RIM);
      vcylY(g, wx, 4.5, 1.0, Y(-1), Y(1), MET);
    }
    vline(g, 8, CY, 4, 13, CY, 7, 0.5, MET);           // swingarm
    vbox(g, 12, Y(-3), 4, 17, Y(3), 9, MET);           // engine
    for (const z of [5, 7, 9]) vbox(g, 12, Y(-3), z, 17, Y(3), z, P.ASPH);
    vbox(g, 13, Y(-3), 6, 16, Y(-3), 8, CHR);
    for (const sd of [-4, 4]) {                        // takeyari pipes
      vline(g, 15, Y(sd > 0 ? 3 : -3), 4, 7, Y(sd), 5, 0.5, CHR);
      vline(g, 7, Y(sd), 5, 1, Y(sd), 17, 0.5, CHR);
      glow(true); g.set(1, Y(sd), 17, P.ORANGE); glow(false);
    }
    vline(g, 12, CY, 10, 21, CY, 13, 0.5, PRI);        // backbone
    vell(g, 17.5, CY + 0.5, 12.5, 3.6, 2.7, 2.1, PRI); // tank
    vbox(g, 14, CY, 14, 20, CY, 14, SEC);
    vbox(g, 8, Y(-2), 10, 14, Y(2), 11, BLK);          // seat
    vbox(g, 6, Y(-2), 11, 7, Y(2), 15, BLK);           // sandan backrest
    vbox(g, 6, Y(-2), 16, 6, Y(2), 18, BLK);
    vbox(g, 6, Y(-2), 18, 7, Y(2), 18, SEC);
    vbox(g, 3, Y(-1), 8, 7, Y(1), 10, PRI);            // tail
    glow(true); vbox(g, 3, Y(-1), 9, 3, Y(1), 9, P.RED); glow(false);
    for (const sd of [-1, 1]) vline(g, 23, Y(sd), 4, 21, Y(sd), 14, 0.5, CHR); // forks
    vell(g, 22.5, CY + 0.5, 14.5, 2.6, 3.4, 2.8, PRI); // rocket cowl
    vbox(g, 23, Y(-3), 14, 24, Y(3), 14, SEC);
    vbox(g, 21, Y(-2), 17, 21, Y(2), 22, P.PALE);      // windscreen
    vbox(g, 21, Y(-1), 23, 21, Y(1), 25, P.PALE);
    glow(true); vbox(g, 25, Y(-1), 14, 25, Y(1), 15, P.CREAM); glow(false);
    vline(g, 20, Y(-5), 18, 20, Y(5), 18, 0.5, CHR);  // shibori bars
    for (const sd of [-5, 5]) { vline(g, 20, Y(sd), 18, 20, Y(sd), 21, 0.5, CHR); g.set(20, Y(sd), 21, BLK); }
  }
  if (o.flag) {
    if (pose === 'flag') {
      vline(g, 5, Y(3), 12, 14, Y(3), 38, 0.5, P.LGREY);
      for (let z = 30; z <= 37; z++) for (let x = 6; x <= 11; x++) {
        const xx = x - (37 - z) * 0.35;
        g.set(xx, Y(3), z, z < 32 ? PRI : z < 35 ? P.WHITE : SEC);
      }
    } else {
      vline(g, 5, Y(3), 12, 4, Y(3), 38, 0.5, P.LGREY);
      for (let z = 29; z <= 37; z++) for (let x = 0; x <= 3; x++) {
        const band = z < 32 ? PRI : z < 35 ? P.WHITE : SEC;
        g.set(x, Y(3) + (x === 0 ? 0 : 0), z - (x === 0 ? 1 : 0), x === 1 && z === 33 ? P.RED : band);
      }
    }
  }
  if (o.rider !== false) {
    const legL = pose === 'kickL' || pose === 'nofoot', legR = pose === 'kickR' || pose === 'nofoot';
    if (pose === 'superman') {
      for (const sd of [2, -2]) vline(g, 11, Y(sd), 13, 3, Y(sd), 17, 0.9, COAT);
      vbox(g, 1, Y(-3), 17, 3, Y(3), 18, BLK);
    } else {
      for (const sd of [1, -1]) {
        const ext = sd > 0 ? legL : legR;
        if (ext) {
          vline(g, 11, Y(2.5 * sd), 12, 13, Y(9 * sd), 9, 0.9, COAT);
          vell(g, 13.5, Y(9.5 * sd) + 0.5, 9.5, 1.4, 1.4, 1.2, BLK);
        } else {
          vline(g, 10, Y(2.5 * sd), 12, 16, Y(3 * sd), 11, 0.9, COAT);
          vline(g, 16, Y(3 * sd), 11, 14, Y(3.5 * sd), 6, 0.8, COAT);
          vbox(g, 13, Y(sd > 0 ? 3 : -4), 5, 15, Y(sd > 0 ? 4 : -3), 6, BLK);
        }
      }
    }
    vbox(g, 10, Y(-3), 12, 13, Y(3), 17, COAT);       // tokkofuku coat
    vbox(g, 11, Y(-3), 18, 15, Y(3), 21, COAT);
    vbox(g, 10, Y(-3), 13, 13, Y(3), 14, SEC);        // sarashi sash
    // embroidered kanji-ish emblem on the coat back
    for (const [dy, z] of [[-2, 16], [-1, 17], [0, 16], [1, 17], [2, 16], [0, 18], [-1, 19], [1, 19], [0, 20]]) g.set(10, Y(dy), z, PRI);
    vbox(g, 11, Y(-3), 21, 11, Y(3), 21, SEC);
    vbox(g, 8, Y(-3), 11, 9, Y(3), 16, COAT);
    for (const sd of [1, -1]) {
      const side = sd > 0 ? 'L' : 'R';
      if (pose === 'punch' + side) {
        vline(g, 14, Y(3.5 * sd), 20, 15, Y(9.4 * sd), 20, 0.8, COAT);
        vell(g, 15.5, Y(9.6 * sd) + 0.5, 20.5, 1.3, 1.3, 1.3, SKIN);
      } else if (pose === 'bat' + side) {
        vline(g, 14, Y(3.5 * sd), 20, 15, Y(8 * sd), 21, 0.8, COAT);
        vline(g, 15, Y(8 * sd), 21, 20, Y(9.6 * sd), 28, 0.9, P.WOOD);
        vell(g, 20.5, Y(9.6 * sd) + 0.5, 28.5, 1.2, 1.2, 1.4, P.WOOD);
      } else {
        vline(g, 14, Y(3.5 * sd), 20, 20, Y(5 * sd), 19, 0.8, COAT);
      }
    }
    vell(g, 15.5, CY + 0.5, 23.5, 2.1, 2.1, 2.2, SKIN); // head
    vbox(g, 17, Y(-1), 22, 17, Y(1), 23, P.WHITE);      // mask
    vell(g, 14.6, CY + 0.5, 25, 1.9, 2.2, 1.6, HAIR);   // back hair
    vell(g, 17.6, CY + 0.5, 25.8, 2.7, 1.9, 1.3, HAIR); // regent pompadour
    vbox(g, 14, Y(-2), 24, 16, Y(2), 24, P.WHITE);      // hachimaki
    vline(g, 13, CY, 24, 10, CY, 23, 0.5, P.WHITE);
  }
  return g;
}

function stackOf(g: Vox, origin = ORIGIN, scale = BIKE_SCALE) { return toStack(g, origin[0], origin[1], scale); }
function rotStack(g: Vox, axis: 0 | 1, ang: number, pivot: number[], scale = BIKE_SCALE, crop = true) {
  const r = rotateVox(g, axis, ang, pivot, [ORIGIN], crop);
  return toStack(r.g, r.refs[0][0], r.refs[0][1], scale);
}

export interface BikeSet {
  lean: StackModel[]; wheelie: StackModel[];
  punchL: StackModel; punchR: StackModel; kickL: StackModel; kickR: StackModel;
  batL: StackModel; batR: StackModel; flag: StackModel; superman: StackModel; nofoot: StackModel;
  lying: StackModel; tumble: StackModel[];
}
export const LEAN_STEP = 12 * DEG;

function buildBikeSet(): BikeSet {
  const base = buildBike({ flag: true });
  const lean: StackModel[] = [];
  for (let k = -3; k <= 3; k++) {
    if (k === 0) lean.push(stackOf(base));
    else lean.push(rotStack(base, 0, -k * LEAN_STEP, [16, CY + 0.5, 0]));
  }
  const wheelie = [14, 26, 38, 52].map((a) => rotStack(base, 1, a * DEG, [8.5, CY + 0.5, 0]));
  const pose = (p: Pose) => stackOf(buildBike({ flag: true, pose: p }));
  const lyingG = buildBike({ rider: false });
  const lyingR = rotateVox(lyingG, 0, 84 * DEG, [16, CY + 0.5, 0], [ORIGIN], true);
  const lying = toStack(lyingR.g, lyingR.refs[0][0], lyingR.refs[0][1], BIKE_SCALE);
  const riderG = buildBike({ bike: false });
  const tumble = [0, 1, 2, 3].map((k) => {
    const r = rotateVox(riderG, 1, k * 90 * DEG, [14, CY + 0.5, 17], [[14, CY + 0.5, 17]], false);
    // origin at body centre; z origin = refs z (so render z = pos.z - refZ*scale)
    const st = toStack(r.g, r.refs[0][0], r.refs[0][1], BIKE_SCALE);
    (st as StackModel & { oz: number }).oz = r.refs[0][2] * BIKE_SCALE;
    return st;
  });
  return {
    lean, wheelie,
    punchL: pose('punchL'), punchR: pose('punchR'), kickL: pose('kickL'), kickR: pose('kickR'),
    batL: pose('batL'), batR: pose('batR'), flag: pose('flag'), superman: pose('superman'), nofoot: pose('nofoot'),
    lying, tumble,
  };
}

// ---------------------------------------------------------------- cars
function buildCar(kind: 'car' | 'cop' | 'truck'): Vox {
  if (kind === 'truck') {
    const g = new Vox(60, 21, 24);
    for (const x of [8.5, 18.5, 49.5]) { vcylY(g, x, 3.5, 3.4, 0, 2, P.ASPH2); vcylY(g, x, 3.5, 3.4, 18, 20, P.ASPH2); }
    vbox(g, 1, 1, 4, 42, 19, 22, S_SEC);
    vbox(g, 1, 1, 12, 42, 1, 15, S_PRI); vbox(g, 1, 19, 12, 42, 19, 15, S_PRI);
    vbox(g, 44, 1, 3, 58, 19, 16, S_PRI);
    vbox(g, 58, 2, 10, 58, 18, 14, P.TEAL);
    vbox(g, 45, 1, 10, 54, 1, 14, P.TEAL); vbox(g, 45, 19, 10, 54, 19, 14, P.TEAL);
    vbox(g, 43, 2, 2, 59, 18, 3, P.ASPH);
    glow(true);
    vbox(g, 59, 2, 5, 59, 4, 6, P.CREAM); vbox(g, 59, 16, 5, 59, 18, 6, P.CREAM);
    vbox(g, 0, 2, 5, 0, 3, 6, P.RED); vbox(g, 0, 17, 5, 0, 18, 6, P.RED);
    vbox(g, 46, 3, 17, 47, 17, 17, P.ORANGE);
    glow(false);
    return g;
  }
  const g = new Vox(42, 19, 16);
  for (const x of [8.5, 33.5]) { vcylY(g, x, 3.5, 3.3, 0, 2, P.ASPH2); vcylY(g, x, 3.5, 3.3, 16, 18, P.ASPH2); }
  vbox(g, 1, 1, 2, 40, 17, 7, S_PRI);
  vbox(g, 12, 2, 8, 29, 16, 12, S_SEC);
  vbox(g, 13, 2, 9, 28, 2, 11, P.TEAL); vbox(g, 13, 16, 9, 28, 16, 11, P.TEAL);
  vbox(g, 20, 2, 9, 20, 2, 11, S_SEC); vbox(g, 20, 16, 9, 20, 16, 11, S_SEC);
  vbox(g, 29, 3, 8, 29, 15, 11, P.TEAL); vbox(g, 12, 3, 9, 12, 15, 11, P.TEAL);
  vbox(g, 41, 1, 2, 41, 17, 4, P.LGREY); vbox(g, 0, 1, 2, 0, 17, 4, P.LGREY);
  vbox(g, 41, 6, 4, 41, 12, 6, P.ASPH);
  if (kind === 'cop') {
    vbox(g, 13, 1, 3, 28, 1, 7, P.WHITE); vbox(g, 13, 17, 3, 28, 17, 7, P.WHITE);
    vbox(g, 16, 1, 5, 25, 1, 5, P.ASPH2); vbox(g, 16, 17, 5, 25, 17, 5, P.ASPH2);
    glow(true);
    vbox(g, 18, 3, 13, 23, 8, 13, P.RED); vbox(g, 18, 10, 13, 23, 15, 13, P.DRED);
    glow(false);
    vbox(g, 18, 9, 13, 23, 9, 13, P.LGREY);
  }
  glow(true);
  vbox(g, 41, 2, 5, 41, 4, 6, P.CREAM); vbox(g, 41, 14, 5, 41, 16, 6, P.CREAM);
  vbox(g, 0, 2, 5, 0, 4, 6, P.RED); vbox(g, 0, 14, 5, 0, 16, 6, P.RED);
  glow(false);
  return g;
}

// ---------------------------------------------------------------- props
function lamp() {
  const g = new Vox(14, 3, 44);
  vbox(g, 0, 0, 0, 2, 2, 1, P.ASPH);
  vbox(g, 1, 1, 0, 1, 1, 41, P.GREY);
  vline(g, 1, 1, 41, 12, 1, 42, 0.5, P.GREY);
  vbox(g, 10, 0, 42, 13, 2, 42, P.GREY);
  glow(true); vbox(g, 10, 0, 41, 13, 2, 41, P.CREAM); glow(false);
  return toStack(g, 1.5, 1.5, 2);
}
function pine(seed: number) {
  const g = new Vox(15, 15, 30);
  vbox(g, 7, 7, 0, 7, 7, 6, P.BROWN);
  for (let z = 4; z < 30; z++) {
    const f = (z - 4) / 26, tier = (z - 4) % 6;
    const r = (1 - f) * 6.6 + 1.1 - tier * 0.28;
    for (let y = 0; y < 15; y++) for (let x = 0; x < 15; x++) {
      const dx = x + 0.5 - 7.5, dy = y + 0.5 - 7.5, d = Math.hypot(dx, dy);
      if (d > r) continue;
      const n = hashi(x, y + z * 15, seed);
      g.set(x, y, z, d > r - 1.2 ? (n > 0.5 ? P.OLIVE : P.GRASS) : n > 0.8 ? P.TEAL : P.GRASS);
    }
  }
  return toStack(g, 7.5, 7.5, 2.6);
}
function palm(seed: number) {
  const g = new Vox(23, 23, 34);
  let tx = 11, ty = 11;
  const lean = hashi(seed, 3) * 3.5 + 2;
  for (let z = 0; z <= 27; z++) {
    tx = 11 + (z / 27) ** 2 * lean;
    vbox(g, Math.floor(tx), 11, z, Math.floor(tx) + 1, 12, z, z % 3 === 0 ? P.BROWN : P.WOOD);
  }
  ty = 11.5; tx += 0.5;
  for (let a = 0; a < 8; a++) {
    const ang = (a / 8) * Math.PI * 2 + seed;
    for (let k = 0; k < 11; k++) {
      const x = tx + Math.cos(ang) * k, y = ty + Math.sin(ang) * k, z = 29 + 1.6 - (k * k) / 14;
      g.set(x, y, z, k > 7 ? P.OLIVE2 : k % 2 ? P.LIME : P.GRASS);
      g.set(x + Math.cos(ang + 1.57) * 0.8, y + Math.sin(ang + 1.57) * 0.8, z, P.GRASS);
    }
  }
  vell(g, tx, ty, 28, 1.6, 1.6, 1.2, P.BROWN);
  return toStack(g, 11.5, 11.5, 2.6);
}
function rock(seed: number) {
  const g = new Vox(12, 10, 8);
  for (let z = 0; z < 8; z++) for (let y = 0; y < 10; y++) for (let x = 0; x < 12; x++) {
    const a = (x + 0.5 - 6) / 6, b = (y + 0.5 - 5) / 5, c = (z + 0.5) / 7.5;
    const n = hashi(x, y * 13 + z * 131, seed) * 0.35;
    if (a * a + b * b + c * c <= 1 - n) g.set(x, y, z, z > 4 ? P.LGREY : n > 0.2 ? P.TEAL : P.GREY);
  }
  return toStack(g, 6, 5, 2.4);
}
function vending() {
  const g = new Vox(6, 5, 13);
  vbox(g, 0, 0, 0, 5, 4, 12, S_PRI);
  glow(true);
  vbox(g, 5, 1, 6, 5, 3, 11, P.CREAM);
  vbox(g, 5, 1, 8, 5, 3, 8, P.SKY); vbox(g, 5, 1, 10, 5, 3, 10, P.PINK);
  glow(false);
  vbox(g, 5, 1, 2, 5, 3, 3, P.NIGHT);
  return toStack(g, 3, 2.5, 1.6);
}
function cone() {
  const g = new Vox(5, 5, 8);
  for (let z = 0; z < 8; z++) { const r = z === 0 ? 2.6 : 2.2 - z * 0.25; vcylZ(g, 2.5, 2.5, r, z, z, z === 3 || z === 4 ? P.WHITE : P.ORANGE); }
  return toStack(g, 2.5, 2.5, 1.4);
}
function ramp() {
  const g = new Vox(16, 12, 6);
  for (let x = 0; x < 16; x++) {
    const hz = Math.max(0, Math.round(((x + 1) / 16) * 5) - 1);
    for (let y = 0; y < 12; y++) for (let z = 0; z <= hz; z++) {
      const top = z === hz;
      g.set(x, y, z, top ? ((x + y) % 4 < 2 ? P.YELLOW : P.NIGHT) : y === 0 || y === 11 ? P.GREY : P.ASPH);
    }
  }
  return toStack(g, 0, 6, 3);
}
function guardrail() {
  const g = new Vox(10, 1, 5);
  vbox(g, 0, 0, 0, 0, 0, 3, P.GREY);
  vbox(g, 0, 0, 2, 9, 0, 3, P.LGREY);
  return toStack(g, 5, 0.5, 2);
}
function umbrella(seed: number) {
  const g = new Vox(11, 11, 12);
  vbox(g, 5, 5, 0, 5, 5, 10, P.LGREY);
  const cols = [P.HOTPINK, P.WHITE, P.SKY, P.YELLOW];
  const c1 = cols[Math.floor(hashi(seed, 1) * 4)];
  for (let z = 8; z <= 10; z++) {
    const r = 5.5 - (z - 8) * 1.7;
    for (let y = 0; y < 11; y++) for (let x = 0; x < 11; x++) {
      const dx = x + 0.5 - 5.5, dy = y + 0.5 - 5.5;
      if (dx * dx + dy * dy <= r * r) g.set(x, y, z, ((Math.atan2(dy, dx) / Math.PI) * 4 + 8) % 2 < 1 ? c1 : P.WHITE);
    }
  }
  return toStack(g, 5.5, 5.5, 2.2);
}

// T-O-K-K-O letters: glyph extruded, standing upright (glyph x -> local y, rows -> z)
const LG: Record<string, string> = {
  T: '#####..#....#....#....#....#....#..', O: '.###.#...##...##...##...##...#.###.', K: '#...##..#.#.#..##...#.#..#..#.#...#',
};
function letter(ch: string) {
  const g = new Vox(2, 5, 7);
  const s = LG[ch];
  glow(true);
  for (let r = 0; r < 7; r++) for (let c = 0; c < 5; c++) if (s[r * 5 + c] === '#') {
    g.set(1, 4 - c, 6 - r, P.YELLOW); g.set(0, 4 - c, 6 - r, P.ORANGE);
  }
  glow(false);
  return toStack(g, 1, 2.5, 4.2);
}

export interface ModelLib {
  bike: BikeSet;
  car: StackModel; cop: StackModel; truck: StackModel;
  lamp: StackModel; pines: StackModel[]; palms: StackModel[]; rocks: StackModel[];
  vending: StackModel; cone: StackModel; ramp: StackModel; rail: StackModel; umbrellas: StackModel[];
  letters: Record<string, StackModel>;
}
export function buildModels(): ModelLib {
  return {
    bike: buildBikeSet(),
    car: toStack(buildCar('car'), 21, 9.5, 1.1),
    cop: toStack(buildCar('cop'), 21, 9.5, 1.1),
    truck: toStack(buildCar('truck'), 30, 10.5, 1.15),
    lamp: lamp(),
    pines: [1, 2, 3].map(pine), palms: [4, 5, 6].map(palm), rocks: [7, 8, 9].map(rock),
    vending: vending(), cone: cone(), ramp: ramp(), rail: guardrail(), umbrellas: [1, 2].map(umbrella),
    letters: { T: letter('T'), O: letter('O'), K: letter('K') },
  };
}

export function makeRemap(pri: number, sec: number, coat: number) {
  const m = new Uint8Array(32);
  for (let i = 0; i < 32; i++) m[i] = i;
  m[S_PRI] = pri; m[S_SEC] = sec; m[S_COAT] = coat;
  return m;
}
