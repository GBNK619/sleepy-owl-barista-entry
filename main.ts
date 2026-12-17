import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { deflateSync } from "node:zlib";

// Deterministic editorial-cartoon renderer: a sleepy owl barista pouring a
// hilariously crooked foam heart. No random, no Date, no network, no text.
const W = 1024;
const H = 1024;
const px = new Uint8Array(W * H * 4);
type C = [number, number, number, number?];
type P = [number, number];
let clipFn: ((x: number, y: number) => boolean) | null = null;

function put(x: number, y: number, c: C): void {
  x = Math.round(x); y = Math.round(y);
  if (x < 0 || y < 0 || x >= W || y >= H) return;
  if (clipFn && !clipFn(x, y)) return;
  const i = (y * W + x) * 4;
  const a = (c[3] ?? 255) / 255;
  px[i] = Math.round(c[0] * a + px[i] * (1 - a));
  px[i + 1] = Math.round(c[1] * a + px[i + 1] * (1 - a));
  px[i + 2] = Math.round(c[2] * a + px[i + 2] * (1 - a));
  px[i + 3] = 255;
}
function withClip(fn: (x: number, y: number) => boolean, draw: () => void): void {
  const prev = clipFn; clipFn = fn; draw(); clipFn = prev;
}
function inEllipse(cx: number, cy: number, rx: number, ry: number, rot = 0): (x: number, y: number) => boolean {
  const co = Math.cos(rot), si = Math.sin(rot);
  return (x, y) => {
    const dx = x - cx, dy = y - cy;
    const u = (dx * co + dy * si) / rx, v = (-dx * si + dy * co) / ry;
    return u * u + v * v <= 1;
  };
}
function rect(x: number, y: number, w: number, h: number, c: C): void {
  for (let j = Math.floor(y); j < y + h; j++)
    for (let i = Math.floor(x); i < x + w; i++) put(i, j, c);
}
function vGradient(y0: number, y1: number, top: C, bottom: C): void {
  for (let y = y0; y < y1; y++) {
    const t = (y - y0) / Math.max(1, y1 - y0);
    rect(0, y, W, 1, [
      Math.round(top[0] + (bottom[0] - top[0]) * t),
      Math.round(top[1] + (bottom[1] - top[1]) * t),
      Math.round(top[2] + (bottom[2] - top[2]) * t),
    ]);
  }
}
function radial(cx: number, cy: number, r: number, c: C, maxAlpha: number): void {
  for (let y = Math.floor(cy - r); y <= cy + r; y++)
    for (let x = Math.floor(cx - r); x <= cx + r; x++) {
      const d = Math.hypot(x - cx, y - cy) / r;
      if (d <= 1) put(x, y, [c[0], c[1], c[2], Math.round(maxAlpha * (1 - d) * (1 - d))]);
    }
}
function ellipse(cx: number, cy: number, rx: number, ry: number, c: C, rot = 0): void {
  const test = inEllipse(cx, cy, rx, ry, rot), R = Math.max(rx, ry) + 2;
  for (let y = Math.floor(cy - R); y <= cy + R; y++)
    for (let x = Math.floor(cx - R); x <= cx + R; x++) if (test(x, y)) put(x, y, c);
}
function circle(cx: number, cy: number, r: number, c: C): void { ellipse(cx, cy, r, r, c); }
function poly(pts: P[], c: C): void {
  const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]);
  for (let y = Math.floor(Math.min(...ys)); y <= Math.max(...ys); y++)
    for (let x = Math.floor(Math.min(...xs)); x <= Math.max(...xs); x++) {
      let inside = false;
      for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
        const [xi, yi] = pts[i], [xj, yj] = pts[j];
        if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
      }
      if (inside) put(x, y, c);
    }
}
function line(a: P, b: P, w: number, c: C): void {
  const minX = Math.floor(Math.min(a[0], b[0]) - w), maxX = Math.ceil(Math.max(a[0], b[0]) + w);
  const minY = Math.floor(Math.min(a[1], b[1]) - w), maxY = Math.ceil(Math.max(a[1], b[1]) + w);
  const dx = b[0] - a[0], dy = b[1] - a[1], len2 = dx * dx + dy * dy || 1;
  for (let y = minY; y <= maxY; y++)
    for (let x = minX; x <= maxX; x++) {
      const t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / len2));
      const ex = a[0] + t * dx - x, ey = a[1] + t * dy - y;
      if (ex * ex + ey * ey <= (w / 2) * (w / 2)) put(x, y, c);
    }
}
function strokePoly(pts: P[], w: number, c: C): void {
  for (let i = 0; i < pts.length; i++) line(pts[i], pts[(i + 1) % pts.length], w, c);
}
function strokeEllipse(cx: number, cy: number, rx: number, ry: number, w: number, c: C, rot = 0, a0 = 0, a1 = Math.PI * 2): void {
  const steps = 240, co = Math.cos(rot), si = Math.sin(rot);
  let prev: P | null = null;
  for (let i = 0; i <= steps; i++) {
    const t = a0 + ((a1 - a0) * i) / steps;
    const ex = Math.cos(t) * rx, ey = Math.sin(t) * ry;
    const p: P = [cx + ex * co - ey * si, cy + ex * si + ey * co];
    if (prev) line(prev, p, w, c);
    prev = p;
  }
}
function roundedRect(x: number, y: number, w: number, h: number, r: number, c: C): void {
  rect(x + r, y, w - 2 * r, h, c); rect(x, y + r, w, h - 2 * r, c);
  circle(x + r, y + r, r, c); circle(x + w - r, y + r, r, c);
  circle(x + r, y + h - r, r, c); circle(x + w - r, y + h - r, r, c);
}
function curve(a: P, ctrl: P, b: P, w: number, c: C): void {
  let prev = a;
  for (let i = 1; i <= 70; i++) {
    const t = i / 70, u = 1 - t;
    const p: P = [u * u * a[0] + 2 * u * t * ctrl[0] + t * t * b[0],
                  u * u * a[1] + 2 * u * t * ctrl[1] + t * t * b[1]];
    line(prev, p, w, c); prev = p;
  }
}
function heart(cx: number, cy: number, s: number, c: C): void {
  // Deliberately crooked: rotated ~20 degrees, left lobe much fatter than
  // the right, flattened to sit on the coffee surface in perspective.
  const pts: P[] = [], rot = 0.35, co = Math.cos(rot), si = Math.sin(rot);
  for (let i = 0; i < 110; i++) {
    const t = (i / 110) * Math.PI * 2;
    let hx = 16 * Math.pow(Math.sin(t), 3);
    const hy = -(13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t));
    hx *= hx < 0 ? 1.32 : 0.76;
    const X = hx * s, Y = hy * s * 0.42;
    pts.push([cx + X * co - Y * si, cy + X * si + Y * co]);
  }
  poly(pts, c);
}
function sparkle(cx: number, cy: number, r: number, c: C): void {
  poly([[cx, cy - r], [cx + r * 0.28, cy - r * 0.28], [cx + r, cy], [cx + r * 0.28, cy + r * 0.28],
        [cx, cy + r], [cx - r * 0.28, cy + r * 0.28], [cx - r, cy], [cx - r * 0.28, cy - r * 0.28]], c);
}
function bean(cx: number, cy: number, rot: number): void {
  ellipse(cx, cy, 21, 14, [92, 52, 32], rot);
  strokeEllipse(cx, cy, 21, 14, 4, [58, 32, 20], rot);
  const co = Math.cos(rot), si = Math.sin(rot);
  curve([cx - 15 * co, cy - 15 * si], [cx + 6 * si, cy - 6 * co], [cx + 15 * co, cy + 15 * si], 5, [58, 32, 20]);
}

const INK: C = [74, 44, 32];
const BROWN: C = [150, 96, 58];
const DARK: C = [112, 67, 40];
const CREAM: C = [255, 241, 216];
const TEAL: C = [37, 129, 116];
const TEAL_D: C = [27, 102, 92];

// ---------- cozy morning cafe background ----------
vGradient(0, 780, [250, 231, 196], [240, 205, 158]);
radial(512, 360, 620, [255, 246, 214], 70);
// arched window, pale morning sky, low sun, soft hills
roundedRect(52, 64, 262, 372, 104, [255, 250, 236]);
roundedRect(72, 84, 222, 332, 88, [190, 226, 233]);
withClip(inEllipse(183, 250, 111, 166), () => {
  radial(140, 150, 130, [255, 220, 130], 190);
  circle(140, 150, 36, [255, 208, 94]);
  ellipse(120, 392, 150, 62, [150, 196, 150]);
  ellipse(268, 408, 140, 66, [122, 178, 132]);
  ellipse(238, 150, 42, 15, [255, 252, 244, 220]);
  ellipse(268, 138, 30, 13, [255, 252, 244, 220]);
});
line([183, 84], [183, 416], 11, [255, 250, 236]);
line([72, 250], [294, 250], 11, [255, 250, 236]);
strokeEllipse(183, 250, 131, 186, 7, [214, 176, 128]);
// shelf with jars, upper right (no labels, no text)
rect(742, 238, 238, 16, [150, 96, 58]);
line([742, 254], [980, 254], 6, INK);
for (const [jx, jc] of [[772, [196, 84, 64]], [838, [84, 140, 120]], [904, [226, 168, 84]]] as [number, C][]) {
  roundedRect(jx, 168, 52, 70, 12, jc);
  roundedRect(jx + 6, 154, 40, 18, 7, [120, 76, 46]);
  line([jx + 13, 182], [jx + 13, 224], 9, [255, 255, 255, 90]);
}
// hanging lamps with warm glow
for (const [lx, ly, s] of [[668, 118, 1], [912, 92, 0.78]] as [number, number, number][]) {
  radial(lx, ly + 46 * s, 150 * s, [255, 214, 130], 110);
  line([lx, 0], [lx, ly - 34 * s], 7, INK);
  poly([[lx - 16 * s, ly - 38 * s], [lx + 16 * s, ly - 38 * s], [lx + 58 * s, ly + 26 * s], [lx - 58 * s, ly + 26 * s]], [52, 104, 96]);
  strokePoly([[lx - 16 * s, ly - 38 * s], [lx + 16 * s, ly - 38 * s], [lx + 58 * s, ly + 26 * s], [lx - 58 * s, ly + 26 * s]], 6, INK);
  circle(lx, ly + 34 * s, 17 * s, [255, 222, 140]);
}
// little framed coffee-bean picture, left wall
roundedRect(56, 486, 104, 128, 10, [120, 76, 46]);
roundedRect(68, 498, 80, 104, 8, [255, 246, 226]);
bean(108, 550, 0.5);

// ---------- the owl ----------
ellipse(430, 792, 285, 42, [120, 76, 46, 90]); // soft shadow behind counter line
// ear tufts with messy tips
poly([[252, 262], [272, 128], [318, 196], [352, 142], [372, 232]], DARK);
strokePoly([[252, 262], [272, 128], [318, 196], [352, 142], [372, 232]], 7, INK);
poly([[608, 262], [588, 128], [542, 196], [508, 142], [488, 232]], DARK);
strokePoly([[608, 262], [588, 128], [542, 196], [508, 142], [488, 232]], 7, INK);
// body: ink silhouette, brown fill, clipped side shading and belly light
ellipse(430, 548, 264, 312, INK);
ellipse(430, 548, 252, 300, BROWN);
withClip(inEllipse(430, 548, 252, 300), () => {
  ellipse(628, 560, 120, 300, [96, 56, 34, 105]);
  ellipse(300, 430, 130, 230, [255, 214, 160, 70]);
  radial(430, 640, 250, [255, 226, 178], 60);
});
// stray ruffled feathers on the crown and cheeks
for (const [a, b] of [[[322, 196], [292, 146]], [[372, 178], [360, 122]], [[470, 176], [492, 124]],
                      [[532, 198], [566, 152]], [[214, 470], [168, 446]], [[648, 462], [694, 434]]] as [P, P][])
  line(a, b, 11, DARK);
// heart-shaped cream face: two brow lobes over a pointed chin
ellipse(430, 418, 188, 162, CREAM);
circle(356, 348, 94, CREAM); circle(504, 348, 94, CREAM);
poly([[318, 470], [542, 470], [430, 572]], CREAM);
strokeEllipse(430, 418, 188, 162, 5, [226, 196, 152], 0, Math.PI * 0.15, Math.PI * 0.85);
// sleepy brow lines
curve([316, 332], [360, 314], [404, 330], 10, DARK);
curve([458, 326], [502, 312], [546, 330], 10, DARK);
// open eye, glancing down toward the mug
circle(362, 398, 46, [255, 255, 255]);
circle(370, 406, 31, [234, 152, 48]);
circle(374, 410, 16, [40, 26, 20]);
circle(362, 392, 8, [255, 255, 255]); circle(384, 420, 4, [255, 255, 255]);
strokeEllipse(362, 398, 46, 46, 8, INK);
// half-closed eye: heavy lid, curved lash line, pupil peeking underneath
circle(504, 398, 46, [255, 255, 255]);
circle(508, 414, 29, [234, 152, 48]);
circle(510, 420, 14, [40, 26, 20]);
ellipse(504, 366, 50, 36, [247, 222, 184]);
strokeEllipse(504, 394, 46, 31, 10, INK, 0, Math.PI * 0.06, Math.PI * 0.94);
line([460, 394], [442, 380], 8, INK); line([548, 394], [566, 378], 8, INK);
curve([472, 356], [504, 344], [536, 356], 7, [214, 176, 128]);
// small orange beak, slightly open in a yawn
poly([[404, 450], [456, 450], [430, 492]], [242, 140, 44]);
strokePoly([[404, 450], [456, 450], [430, 492]], 6, INK);
ellipse(430, 474, 11, 7, [196, 92, 40]);
// blush
ellipse(298, 468, 36, 19, [244, 150, 140, 150]);
ellipse(564, 468, 36, 19, [244, 150, 140, 150]);

// ---------- apron ----------
curve([348, 500], [430, 560], [512, 500], 17, TEAL_D); // neck strap
const apron: P[] = [[312, 542], [548, 542], [580, 800], [280, 800]];
poly(apron, TEAL);
withClip((x, y) => x > 280 && x < 580 && y > 542 && y < 800, () => {
  ellipse(548, 680, 90, 190, [18, 84, 74, 110]);
  ellipse(330, 620, 70, 170, [120, 214, 196, 60]);
});
strokePoly(apron, 8, INK);
line([312, 600], [560, 600], 7, TEAL_D); // waist seam
for (let x = 330; x < 545; x += 26) line([x, 588], [x + 13, 588], 5, [255, 240, 200, 200]); // stitching
circle(348, 572, 11, [255, 214, 120]); circle(512, 572, 11, [255, 214, 120]);
strokeEllipse(348, 572, 11, 11, 4, INK); strokeEllipse(512, 572, 11, 11, 4, INK);
// pocket with a spoon peeking out
line([492, 648], [518, 596], 11, [196, 206, 214]);
ellipse(522, 590, 13, 18, [220, 230, 238], 0.4);
roundedRect(372, 664, 118, 88, 16, TEAL_D);
strokeEllipse(431, 708, 59, 44, 5, [255, 240, 200, 160]);
// waist-tie bow at the side
poly([[292, 606], [238, 578], [244, 634]], TEAL_D);
poly([[292, 606], [246, 646], [286, 662]], TEAL_D);
circle(294, 610, 14, TEAL_D);

// ---------- wings ----------
ellipse(202, 628, 64, 152, DARK, 0.26); // resting wing
strokeEllipse(202, 628, 64, 152, 7, INK, 0.26);
for (let i = 0; i < 3; i++)
  curve([196 - i * 8, 540 + i * 52], [168 - i * 6, 600 + i * 52], [206 - i * 4, 656 + i * 48], 7, [84, 48, 30]);
line([604, 596], [782, 532], 78, INK); // reaching wing, ink underlay
line([604, 596], [782, 532], 62, BROWN);
curve([640, 580], [712, 552], [772, 536], 8, [84, 48, 30]);

// ---------- stainless pitcher, tilted, spout down-left ----------
strokeEllipse(852, 560, 44, 64, 17, [148, 160, 170], 0.3, -1.25, 1.55); // handle
strokeEllipse(852, 560, 44, 64, 6, INK, 0.3, -1.25, 1.55);
const jug: P[] = [[702, 442], [848, 488], [816, 628], [676, 586]];
poly(jug, [198, 208, 216]);
withClip((x, y) => x > 640 && x < 850 && y > 440 && y < 630, () => {
  poly([[770, 464], [848, 488], [816, 628], [752, 610]], [158, 172, 184]);
  line([726, 468], [706, 578], 24, [240, 246, 250]);
});
strokePoly(jug, 8, INK);
poly([[702, 442], [636, 548], [676, 586]], [178, 190, 200]); // spout
strokePoly([[702, 442], [636, 548], [676, 586]], 7, INK);
ellipse(776, 464, 76, 24, [120, 134, 146], 0.3); // rim
ellipse(776, 462, 64, 18, [255, 252, 244], 0.3); // milk inside
for (let i = 0; i < 3; i++) line([792 + i * 4, 520 + i * 30], [812 + i * 3, 524 + i * 30], 5, [110, 124, 136]);
// wing-tip feathers gripping the handle
for (const [fx, fy] of [[806, 512], [822, 540], [820, 570]] as P[]) {
  ellipse(fx, fy, 26, 15, BROWN, 0.5);
  strokeEllipse(fx, fy, 26, 15, 5, INK, 0.5);
}

// ---------- wooden counter (covers the owl's lower body) ----------
rect(0, 748, W, 58, [204, 146, 92]);
line([0, 748], [W, 748], 7, INK);
for (let x = 40; x < W; x += 150) line([x, 758], [x + 90, 758], 5, [170, 112, 66, 160]);
vGradient(806, H, [158, 100, 60], [128, 78, 46]);
line([0, 806], [W, 806], 7, INK);
for (let x = 128; x < W; x += 170) line([x, 820], [x, 1010], 6, [104, 62, 38, 170]);
ellipse(730, 992, 238, 30, [70, 40, 24, 110]); // mug shadow
ellipse(212, 948, 150, 24, [70, 40, 24, 90]); // plate shadow

// ---------- milk stream ----------
curve([644, 554], [628, 668], [702, 750], 20, [212, 202, 186]);
curve([644, 554], [628, 668], [702, 750], 13, [255, 252, 244]);
circle(688, 742, 9, [255, 252, 244]); circle(716, 748, 7, [255, 252, 244]);

// ---------- big red mug, crooked foam heart ----------
strokeEllipse(908, 866, 64, 80, 36, INK, 0, -1.25, 1.25);
strokeEllipse(908, 866, 64, 80, 23, [198, 56, 50], 0, -1.25, 1.25);
const mug: P[] = [[558, 758], [902, 758], [874, 970], [586, 970]];
poly(mug, [208, 64, 56]);
withClip((x, y) => x > 558 && x < 902 && y > 758 && y < 970, () => {
  poly([[800, 758], [902, 758], [874, 970], [790, 970]], [168, 44, 42]);
  line([612, 806], [624, 926], 24, [238, 118, 102]);
});
strokePoly(mug, 9, INK);
ellipse(730, 984, 218, 32, INK);
ellipse(730, 978, 208, 28, [255, 244, 224]);
ellipse(730, 974, 150, 18, [240, 220, 192]);
ellipse(730, 758, 174, 48, INK);
ellipse(730, 758, 162, 41, [98, 56, 35]);
ellipse(676, 748, 84, 22, [128, 80, 48, 160]); // coffee sheen
heart(722, 754, 4.4, [255, 246, 228]);
circle(640, 738, 10, [255, 246, 228]); // stray foam blob, part of the charm
circle(822, 778, 7, [255, 246, 228]);
sparkle(596, 706, 17, [255, 222, 140]);
sparkle(864, 700, 13, [255, 222, 140]);

// ---------- steam curls ----------
curve([606, 720], [578, 660], [612, 596], 11, [255, 252, 246, 190]);
curve([606, 720], [578, 660], [612, 596], 6, [255, 255, 255, 220]);
curve([856, 724], [886, 664], [850, 604], 11, [255, 252, 246, 170]);
curve([856, 724], [886, 664], [850, 604], 6, [255, 255, 255, 200]);

// ---------- croissant on a plate, scattered beans ----------
ellipse(212, 936, 142, 30, INK);
ellipse(212, 930, 134, 27, [255, 244, 224]);
ellipse(212, 926, 96, 18, [240, 220, 192]);
for (const [cx, cy, rx, ry, rot] of [[128, 902, 44, 26, -0.7], [172, 880, 52, 32, -0.35],
                                    [222, 874, 56, 34, 0], [272, 882, 50, 30, 0.4],
                                    [306, 906, 40, 24, 0.75]] as [number, number, number, number, number][]) {
  ellipse(cx, cy, rx, ry, [222, 152, 74], rot);
  strokeEllipse(cx, cy, rx, ry, 5, [160, 98, 44], rot);
  ellipse(cx - rx * 0.25, cy - ry * 0.35, rx * 0.45, ry * 0.4, [244, 190, 110, 180], rot);
}
bean(452, 908, 0.4); bean(502, 940, -0.5); bean(416, 952, 1.1);
bean(946, 946, 0.7); bean(96, 992, -0.3);

// ---------- PNG encoder: CRC32 table + zlib deflate, filter 0, RGBA ----------
const crcTable = new Int32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  crcTable[n] = c;
}
function crc32(buf: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = crcTable[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + data.length);
  const dv = new DataView(out.buffer);
  dv.setUint32(0, data.length);
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
  out.set(data, 8);
  dv.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)));
  return out;
}
if (W !== 1024 || H !== 1024) throw new Error("entry.png must be 1024x1024");
const raw = new Uint8Array(H * (1 + W * 4));
for (let y = 0; y < H; y++) {
  raw[y * (1 + W * 4)] = 0; // filter type 0 on every scanline
  raw.set(px.subarray(y * W * 4, (y + 1) * W * 4), y * (1 + W * 4) + 1);
}
const ihdr = new Uint8Array(13);
const idv = new DataView(ihdr.buffer);
idv.setUint32(0, W); idv.setUint32(4, H);
ihdr[8] = 8; ihdr[9] = 6; // 8-bit RGBA
const parts = [
  new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]),
  chunk("IHDR", ihdr),
  chunk("IDAT", deflateSync(raw, { level: 9 })),
  chunk("IEND", new Uint8Array(0)),
];
const png = new Uint8Array(parts.reduce((s, p) => s + p.length, 0));
let off = 0;
for (const p of parts) { png.set(p, off); off += p.length; }
if (png.length > 1024 * 1024) throw new Error("entry.png exceeds 1 MiB");
const outDir = process.env.MAKEFUN_OUTPUT_DIR ?? "/output";
mkdirSync(outDir, { recursive: true });
writeFileSync(join(outDir, "entry.png"), png);
