// BŌSŌ '86 — 32-colour master palette.
// A mash-up of FF1 (NES window blues, bone white), Metal Gear Solid (olive drab,
// steel teal, codec green, alert red), Tomba! (hot pink, lime, sky) and
// Arch Rivals (court wood, jersey red/yellow) — pushed into an 80s night-run mood.

export const PAL_HEX: number[] = [
  0x000000, 0x0c0a1e, 0x1c1a3c, 0x2e2a5e, 0x0018a8, 0x2038ec, 0x3cbcfc, 0xa4e4fc,
  0xfcfcfc, 0xbcbcbc, 0x7c7c7c, 0x4a4a52, 0x2a2a30, 0x2e4a52, 0x4a5a3a, 0x6e7a4a,
  0x38b868, 0x9cf0a8, 0x1e5a2a, 0x80d010, 0xac7c00, 0xf8b800, 0xfce0a8, 0xf87858,
  0xe45c10, 0xd82800, 0x881400, 0xe40058, 0xfc74b4, 0xf8b8f8, 0x6844fc, 0x503000,
];

export const P = {
  BLACK: 0, NIGHT: 1, INDIGO: 2, DUSK: 3, FFBLUE: 4, ROYAL: 5, SKY: 6, PALE: 7,
  WHITE: 8, LGREY: 9, GREY: 10, ASPH: 11, ASPH2: 12, TEAL: 13, OLIVE: 14, OLIVE2: 15,
  CODEC: 16, CODEC2: 17, GRASS: 18, LIME: 19, WOOD: 20, YELLOW: 21, CREAM: 22, SALMON: 23,
  ORANGE: 24, RED: 25, DRED: 26, HOTPINK: 27, PINK: 28, PPINK: 29, VIOLET: 30, BROWN: 31,
} as const;

export const PAL_RGB: number[][] = PAL_HEX.map((h) => [(h >> 16) & 255, (h >> 8) & 255, h & 255]);
export const PAL32 = new Uint32Array(32);
for (let i = 0; i < 32; i++) {
  const [r, g, b] = PAL_RGB[i];
  PAL32[i] = (0xff000000 | (b << 16) | (g << 8) | r) >>> 0;
}

export function nearest(r: number, g: number, b: number): number {
  let best = 0, bd = 1e18;
  for (let i = 0; i < 32; i++) {
    const c = PAL_RGB[i];
    const dr = r - c[0], dg = g - c[1], db = b - c[2];
    const rm = (r + c[0]) * 0.5;
    const d = (2 + rm / 256) * dr * dr + 4 * dg * dg + (2 + (255 - rm) / 256) * db * db;
    if (d < bd) { bd = d; best = i; }
  }
  return best;
}

// Lighting LUT: [tint][level 0..15][colour]. Level 8 = identity.
// Below 8 darkens toward a night indigo; above 8 brightens toward the tint.
export const TINT_N = 0, TINT_W = 1, TINT_P = 2, TINT_C = 3;
export const LUT = new Uint8Array(4 * 16 * 32);
const TINT_RGB = [[255, 255, 255], [255, 176, 84], [255, 84, 196], [120, 200, 255]];
for (let t = 0; t < 4; t++) {
  for (let l = 0; l < 16; l++) {
    for (let c = 0; c < 32; c++) {
      const k = (t << 9) | (l << 5) | c;
      if (l === 8 || c === 0) { LUT[k] = c; continue; }
      let [r, g, b] = PAL_RGB[c];
      if (l < 8) {
        const f = l / 8;
        r = r * f * 0.92 + 12 * (1 - f);
        g = g * f * 0.86 + 8 * (1 - f);
        b = b * f + 38 * (1 - f);
      } else {
        const k2 = (l - 8) / 7;
        const tc = TINT_RGB[t];
        r = Math.min(255, r * (1 + 0.35 * k2) + tc[0] * 0.42 * k2);
        g = Math.min(255, g * (1 + 0.35 * k2) + tc[1] * 0.42 * k2);
        b = Math.min(255, b * (1 + 0.35 * k2) + tc[2] * 0.42 * k2);
      }
      LUT[k] = nearest(r, g, b);
    }
  }
}

// 4x4 ordered-dither thresholds (0..1)
export const BAYER = new Float32Array([0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map((v) => (v + 0.5) / 16));
