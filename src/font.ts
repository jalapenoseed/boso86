// 5x7 bitmap font + kanji rasteriser (thresholded, so it stays crisp pixel-art).
import type { Renderer } from './renderer';

const G: Record<string, string> = {
  'A': '.###.#...##...#######...##...##...#', 'B': '####.#...##...#####.#...##...#####.',
  'C': '.###.#...##....#....#....#...#.###.', 'D': '####.#...##...##...##...##...#####.',
  'E': '######....#....####.#....#....#####', 'F': '######....#....####.#....#....#....',
  'G': '.###.#...##....#.####...##...#.####', 'H': '#...##...##...#######...##...##...#',
  'I': '.###...#....#....#....#....#...###.', 'J': '..###...#....#....#....#.#..#..##..',
  'K': '#...##..#.#.#..##...#.#..#..#.#...#', 'L': '#....#....#....#....#....#....#####',
  'M': '#...###.###.#.##.#.##...##...##...#', 'N': '#...##...###..##.#.##..###...##...#',
  'O': '.###.#...##...##...##...##...#.###.', 'P': '####.#...##...#####.#....#....#....',
  'Q': '.###.#...##...##...##.#.##..#..##.#', 'R': '####.#...##...#####.#.#..#..#.#...#',
  'S': '.#####....#.....###.....#....#####.', 'T': '#####..#....#....#....#....#....#..',
  'U': '#...##...##...##...##...##...#.###.', 'V': '#...##...##...##...##...#.#.#...#..',
  'W': '#...##...##...##.#.##.#.##.#.#.#.#.', 'X': '#...##...#.#.#...#...#.#.#...##...#',
  'Y': '#...##...#.#.#...#....#....#....#..', 'Z': '#####....#...#...#...#...#....#####',
  '0': '.###.#...##..###.#.###..##...#.###.', '1': '..#...##....#....#....#....#...###.',
  '2': '.###.#...#....#...#...#...#...#####', '3': '####.....#....#.###.....#....#####.',
  '4': '...#...##..#.#.#..#.#####...#....#.', '5': '######....####.....#....##...#.###.',
  '6': '..##..#...#....####.#...##...#.###.', '7': '#####....#...#...#...#....#....#...',
  '8': '.###.#...##...#.###.#...##...#.###.', '9': '.###.#...##...#.####....#...#..##..',
  ' ': '...................................', '!': '..#....#....#....#....#.........#..',
  '?': '.###.#...#....#...#...#.........#..', '.': '..........................##...##..',
  ',': '....................##....#...#....', ':': '......##...##.........##...##......',
  '-': '...............#####...............', '+': '.......#....#..#####..#....#.......',
  '/': '....#....#...#...#...#...#....#....', "'": '..#....#...#.......................',
  '"': '.#.#..#.#..........................', '(': '...#...#...#....#....#.....#.....#.',
  ')': '.#.....#.....#....#....#...#...#...', '%': '##..###.#....#...#...#....#.###..##',
  '>': '.#.....#.....#.....#...#...#...#...', '<': '...#...#...#...#.....#.....#.....#.',
  '=': '..........#####.....#####..........', '#': '.#.#..#.#.#####.#.#.#####.#.#..#.#.',
  '*': '.....#.#.#.###.#####.###.#.#.#.....', '&': '.##..#..#.#.#...#...#.#.##..#..##.#',
  'Ñ': '.##.##.##.#...###..##.#.##..###...#', 'Ō': '#####......###.#...##...##...#.###.',
  '_': '..............................#####', '[': '.###..#....#....#....#....#....###.',
  ']': '.###....#....#....#....#....#..###.', '@': '.###.#...##.###.#.##.###.#.....###.',
};
const MASK = new Map<string, Uint8Array>();
for (const k in G) {
  const s = G[k];
  const m = new Uint8Array(35);
  for (let i = 0; i < 35; i++) m[i] = s.charCodeAt(i) === 35 ? 1 : 0;
  MASK.set(k, m);
}

export const textW = (s: string, sc = 1) => (s.length ? s.length * 6 * sc - sc : 0);

export interface TextOpts { sc?: number; outline?: number; shadow?: number; grad?: number[]; }

function raw(r: Renderer, s: string, x: number, y: number, col: number, sc: number, grad?: number[]) {
  let cx = x;
  for (const ch of s) {
    const m = MASK.get(ch);
    if (m) {
      for (let gy = 0; gy < 7; gy++) {
        const c = grad ? grad[Math.min(grad.length - 1, ((gy * grad.length) / 7) | 0)] : col;
        for (let gx = 0; gx < 5; gx++) if (m[gy * 5 + gx]) r.rect(cx + gx * sc, y + gy * sc, sc, sc, c);
      }
    }
    cx += 6 * sc;
  }
}

export function drawText(r: Renderer, str: string, x: number, y: number, col: number, o: TextOpts = {}) {
  const s = str.toUpperCase();
  const sc = o.sc ?? 1;
  x = Math.round(x); y = Math.round(y);
  if (o.shadow !== undefined) raw(r, s, x + Math.max(1, sc >> 1), y + Math.max(1, sc >> 1), o.shadow, sc);
  if (o.outline !== undefined) {
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if (dx || dy) raw(r, s, x + dx, y + dy, o.outline, sc);
  }
  raw(r, s, x, y, col, sc, o.grad);
  return textW(s, sc);
}
export function drawTextC(r: Renderer, s: string, cx: number, y: number, col: number, o: TextOpts = {}) {
  return drawText(r, s, cx - textW(s, o.sc ?? 1) / 2, y, col, o);
}
export function drawTextR(r: Renderer, s: string, rx: number, y: number, col: number, o: TextOpts = {}) {
  return drawText(r, s, rx - textW(s, o.sc ?? 1), y, col, o);
}

// ---------- Kanji / kana via the browser's fonts, thresholded to 1-bit ----------
export interface Mask { w: number; h: number; d: Uint8Array; }
const KC = new Map<string, Mask>();
const FONT_STACK = '"Hiragino Kaku Gothic ProN","Hiragino Sans","Yu Gothic","Meiryo","Noto Sans CJK JP","Noto Sans JP","MS Gothic",sans-serif';
export function kanjiMask(text: string, size: number, vertical = false): Mask {
  const key = `${text}|${size}|${vertical ? 1 : 0}`;
  const hit = KC.get(key);
  if (hit) return hit;
  const chars = [...text];
  const cv = document.createElement('canvas');
  const cw = vertical ? size + 2 : Math.ceil(size * chars.length * 1.05) + 4;
  const ch = vertical ? Math.ceil(size * chars.length * 1.02) + 2 : size + 4;
  cv.width = cw; cv.height = ch;
  const ctx = cv.getContext('2d')!;
  ctx.fillStyle = '#fff';
  ctx.textBaseline = 'top';
  ctx.font = `900 ${size}px ${FONT_STACK}`;
  if (vertical) {
    chars.forEach((c, i) => {
      const w = ctx.measureText(c).width;
      ctx.fillText(c, Math.round((cw - w) / 2), Math.round(i * size * 1.02) + 1);
    });
  } else ctx.fillText(text, 2, 2);
  const img = ctx.getImageData(0, 0, cw, ch).data;
  const d = new Uint8Array(cw * ch);
  for (let i = 0; i < cw * ch; i++) d[i] = img[i * 4 + 3] > 120 ? 1 : 0;
  // trim
  let x0 = cw, x1 = -1, y0 = ch, y1 = -1;
  for (let y = 0; y < ch; y++) for (let x = 0; x < cw; x++) if (d[y * cw + x]) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  let m: Mask;
  if (x1 < 0) m = { w: 1, h: 1, d: new Uint8Array(1) };
  else {
    const w = x1 - x0 + 1, h = y1 - y0 + 1, out = new Uint8Array(w * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) out[y * w + x] = d[(y + y0) * cw + x + x0];
    m = { w, h, d: out };
  }
  KC.set(key, m);
  return m;
}
export function drawMask(r: Renderer, m: Mask, x: number, y: number, col: number, outline?: number, grad?: number[]) {
  x = Math.round(x); y = Math.round(y);
  if (outline !== undefined) {
    for (let j = 0; j < m.h; j++) for (let i = 0; i < m.w; i++) if (m.d[j * m.w + i]) {
      r.rect(x + i - 1, y + j - 1, 3, 3, outline);
    }
  }
  for (let j = 0; j < m.h; j++) {
    const c = grad ? grad[Math.min(grad.length - 1, ((j * grad.length) / m.h) | 0)] : col;
    for (let i = 0; i < m.w; i++) if (m.d[j * m.w + i]) r.px(x + i, y + j, c);
  }
}
export function drawKanji(r: Renderer, text: string, x: number, y: number, size: number, col: number, outline?: number, grad?: number[]) {
  const m = kanjiMask(text, size);
  drawMask(r, m, x, y, col, outline, grad);
  return m;
}
