// Test fixtures: synthetic portraits (PNG, no real people) and a synthetic org-chart deck.
import zlib from 'node:zlib';
import { createRequire } from 'node:module';
import * as C from '../../core.js';

const require = createRequire(import.meta.url);
const CRC = new Int32Array(256).map((_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c; });
const crc32 = (buf) => { let c = -1; for (const b of buf) c = CRC[(c ^ b) & 0xff] ^ (c >>> 8); return (c ^ -1) >>> 0; };
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]); const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
export function encodePNG(w, h, rgba) {
  const raw = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) { raw[y * (w * 4 + 1)] = 0; Buffer.from(rgba.buffer, rgba.byteOffset + y * w * 4, w * 4).copy(raw, y * (w * 4 + 1) + 1); }
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 6;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

/** A cartoon bust on a transparent background (opaque=true paints a coloured studio backdrop). */
export function synthPortrait({ w = 300, h = 400, hue = 0, opaque = false } = {}) {
  const px = new Uint8Array(w * h * 4);
  const set = (x, y, r, g, b, a = 255) => { const i = (y * w + x) * 4; px[i] = r; px[i + 1] = g; px[i + 2] = b; px[i + 3] = a; };
  const suit = [[43, 58, 85], [60, 40, 30], [30, 30, 30], [90, 90, 100]][hue % 4];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (opaque) set(x, y, 170, 190, 205);
    const hx = (x - w / 2) / (w * 0.17), hy = (y - h * 0.4) / (h * 0.17);
    const body = y > h * 0.62 && Math.abs(x - w / 2) < w * 0.36 + (y - h * 0.62) * 0.3;
    const neck = y > h * 0.5 && y <= h * 0.66 && Math.abs(x - w / 2) < w * 0.07;
    if (body) set(x, y, ...suit);
    else if (neck || hx * hx + hy * hy < 1) set(x, y, 231, 183, 147);
    if (hx * hx + hy * hy < 1 && y < h * 0.3) set(x, y, 42, 33, 27);
  }
  return encodePNG(w, h, px);
}

export const SYNTH_PROJECT = {
  settings: {},
  slides: [
    { title: '', hasLeader: true, people: [
      { name: 'Mr. Nguyễn Văn A', title: 'Chủ tịch HĐQT' },
      { name: 'Mrs. Trần Thị B', title: 'Phó chủ tịch\n- Phòng ABC -' },
      { name: 'Ms. Lê Thị C', title: 'Giám đốc vận hành Miền Bắc' },
      { name: 'Mr. Phạm Văn D', title: 'Trưởng BQL\nDự án Đà Nẵng' },
      { name: 'Mrs. Hoàng Thị E', title: 'Trưởng BQL' },
    ] },
    { title: 'SƠ ĐỒ TỔ CHỨC MIỀN NAM', hasLeader: true, people: [
      { name: 'Mr. Võ Văn F', title: 'Giám đốc khu vực phía Nam' },
      { name: 'Ms. Đỗ Thị G', title: 'Trưởng BQL\nDự án X' },
      { name: 'Mr. Bùi Văn H', title: 'Trưởng BQL\nDự án Y' },
    ] },
    { title: 'CẬP NHẬT ĐỘI NGŨ CỤM DỰ ÁN', hasLeader: false, people: [
      { name: 'Mrs. Đặng Thị I', title: 'Phó chủ tịch' },
      { name: 'Mr. Ngô Văn K', title: 'Cố vấn' },
      { name: 'Ms. Dương Thị L', title: 'Giám đốc Quản lý Dự án' },
    ] },
  ],
};

/** Build a synthetic .pptx (Buffer) with the app's own exporter. */
export async function synthDeck(project = SYNTH_PROJECT) {
  const PptxGenJS = require('pptxgenjs');
  const pres = new PptxGenJS();
  const imgs = project.slides.map((s, si) => s.people.map((_, pi) => 'image/png;base64,' + synthPortrait({ hue: si + pi, opaque: (si + pi) % 2 === 0 }).toString('base64')));
  C.buildPptx(pres, project, (si, pi) => imgs[si][pi]);
  return pres.write({ outputType: 'nodebuffer' });
}

export const deps = async () => ({ JSZip: (await import('jszip')).default, DOMParser: (await import('@xmldom/xmldom')).DOMParser });
