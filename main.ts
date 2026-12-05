// News 31 work1 — "Friday 4 December 2026" newspaper image, 1024x1024.
// Written from scratch. Node 22+, stdlib only. Deterministic: no Date/random/network.
// Renders at 2x supersampling (2048), box-averages down to 1024, encodes PNG by hand.
// Visual system follows the News 29 champion (mals620), measured in
// ~/workspace/makefun/n31-mals620-study.md: cream page, big Didone serif date masthead
// (Playfair Display Bold ~48px, navy ink), red italic serif subline, "FRIDAY IN UTC"
// timeline strip, one big lead feature, numbered world map, 12 cards in 4 columns with
// data chips, 3-column ALSO ON, DATE CHECK box + navy badge legend at the bottom.
import * as fs from "node:fs";
import * as zlib from "node:zlib";
import * as path from "node:path";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";

const SS = 2; // supersampling factor
const PW = 1024; // page width (1024-space)
const PH = 1024; // page height
const CW = PW * SS; // canvas width
const CH = PH * SS; // canvas height

type RGB = [number, number, number];
type Pt = [number, number];

// ---------- palette (mals620 system, colors measured from the champion) ----------
const CREAM: RGB = [243, 240, 231];
const CARD: RGB = [255, 253, 246];
const INK: RGB = [20, 20, 20];
const RED: RGB = [170, 40, 38];
const NAVY: RGB = [20, 34, 61];
const GOLD: RGB = [224, 162, 92];
const GREEN: RGB = [52, 124, 62];
const BLUE: RGB = [46, 83, 133];
const ORANGE: RGB = [177, 97, 58];
const PURPLE: RGB = [107, 63, 160];
const SOFT: RGB = [200, 196, 182];
const MAP_OCEAN: RGB = [210, 226, 240];
const MAP_LAND: RGB = [213, 200, 165];
const MAP_LINE: RGB = [168, 152, 118];

// ---------- canvas ----------
class Canvas {
  buf: Uint8Array;
  constructor() {
    this.buf = new Uint8Array(CW * CH * 3);
    this.fill(CREAM);
  }
  fill(c: RGB) {
    const b = this.buf;
    for (let i = 0; i < CW * CH; i++) {
      b[i * 3] = c[0];
      b[i * 3 + 1] = c[1];
      b[i * 3 + 2] = c[2];
    }
  }
  set(cx: number, cy: number, c: RGB) {
    if (cx < 0 || cy < 0 || cx >= CW || cy >= CH) return;
    const i = (cy * CW + cx) * 3;
    this.buf[i] = c[0];
    this.buf[i + 1] = c[1];
    this.buf[i + 2] = c[2];
  }
  // rect in 1024-space
  rect(x: number, y: number, w: number, h: number, c: RGB) {
    const x0 = Math.max(0, Math.round(x * SS));
    const y0 = Math.max(0, Math.round(y * SS));
    const x1 = Math.min(CW, Math.round((x + w) * SS));
    const y1 = Math.min(CH, Math.round((y + h) * SS));
    for (let cy = y0; cy < y1; cy++) {
      let i = (cy * CW + x0) * 3;
      for (let cx = x0; cx < x1; cx++) {
        this.buf[i] = c[0];
        this.buf[i + 1] = c[1];
        this.buf[i + 2] = c[2];
        i += 3;
      }
    }
  }
  // hollow rect (stroke) in 1024-space, line width lw
  strokeRect(x: number, y: number, w: number, h: number, c: RGB, lw = 1) {
    this.rect(x, y, w, lw, c);
    this.rect(x, y + h - lw, w, lw, c);
    this.rect(x, y, lw, h, c);
    this.rect(x + w - lw, y, lw, h, c);
  }
  // horizontal rule
  hline(x: number, y: number, w: number, c: RGB, lw = 1) {
    this.rect(x, y, w, lw, c);
  }
  // even-odd fill of one or more contours (1024-space points)
  fillPolys(contours: Pt[][], c: RGB) {
    // convert to canvas coords
    const cs: Pt[][] = contours.map((poly) =>
      poly.map(([px, py]): Pt => [px * SS, py * SS])
    );
    let yMin = Infinity;
    let yMax = -Infinity;
    for (const poly of cs) {
      for (const [, py] of poly) {
        if (py < yMin) yMin = py;
        if (py > yMax) yMax = py;
      }
    }
    const cy0 = Math.max(0, Math.floor(yMin));
    const cy1 = Math.min(CH - 1, Math.ceil(yMax));
    const xs: number[] = [];
    for (let cy = cy0; cy <= cy1; cy++) {
      const yc = cy + 0.5;
      xs.length = 0;
      for (const poly of cs) {
        for (let i = 0; i < poly.length; i++) {
          const [x1, y1] = poly[i];
          const [x2, y2] = poly[(i + 1) % poly.length];
          if ((y1 <= yc && y2 > yc) || (y2 <= yc && y1 > yc)) {
            const t = (yc - y1) / (y2 - y1);
            xs.push(x1 + t * (x2 - x1));
          }
        }
      }
      if (xs.length < 2) continue;
      xs.sort((a, b) => a - b);
      for (let k = 0; k + 1 < xs.length; k += 2) {
        const xa = Math.max(0, Math.ceil(xs[k] - 0.5));
        const xb = Math.min(CW - 1, Math.floor(xs[k + 1] - 0.5));
        let i = (cy * CW + xa) * 3;
        for (let cx = xa; cx <= xb; cx++) {
          this.buf[i] = c[0];
          this.buf[i + 1] = c[1];
          this.buf[i + 2] = c[2];
          i += 3;
        }
      }
    }
  }
  fillPoly(poly: Pt[], c: RGB) {
    this.fillPolys([poly], c);
  }
  // NON-ZERO winding fill of one or more contours (the TrueType rule).
  // Same scanline core as fillPolys, but each edge crossing carries a
  // direction (+1 when the edge goes down the canvas, -1 when it goes up)
  // and a span is painted only while the accumulated winding number is
  // non-zero. Required for glyphs: a font may draw one glyph from several
  // overlapping contours with the same winding (Playfair's "4" stem, the
  // "d" stem overlapping its bowl, the "g" ear inside its bowl), where
  // even-odd would punch a hole through the overlap, and from a single
  // self-touching contour (Playfair's "6"/"8"/"9"/"e"). For a simple
  // non-self-intersecting polygon this agrees with even-odd.
  fillPolysNZ(contours: Pt[][], c: RGB) {
    const cs: Pt[][] = contours.map((poly) =>
      poly.map(([px, py]): Pt => [px * SS, py * SS])
    );
    let yMin = Infinity;
    let yMax = -Infinity;
    for (const poly of cs) {
      for (const [, py] of poly) {
        if (py < yMin) yMin = py;
        if (py > yMax) yMax = py;
      }
    }
    const cy0 = Math.max(0, Math.floor(yMin));
    const cy1 = Math.min(CH - 1, Math.ceil(yMax));
    const evs: [number, number][] = [];
    for (let cy = cy0; cy <= cy1; cy++) {
      const yc = cy + 0.5;
      evs.length = 0;
      for (const poly of cs) {
        for (let i = 0; i < poly.length; i++) {
          const [x1, y1] = poly[i];
          const [x2, y2] = poly[(i + 1) % poly.length];
          if ((y1 <= yc && y2 > yc) || (y2 <= yc && y1 > yc)) {
            const t = (yc - y1) / (y2 - y1);
            evs.push([x1 + t * (x2 - x1), y2 > y1 ? 1 : -1]);
          }
        }
      }
      if (evs.length < 2) continue;
      evs.sort((a, b) => a[0] - b[0]);
      let winding = 0;
      let i = 0;
      while (i < evs.length) {
        const x = evs[i][0];
        let j = i;
        while (j < evs.length && Math.abs(evs[j][0] - x) < 1e-9) {
          winding += evs[j][1];
          j++;
        }
        const nx = j < evs.length ? evs[j][0] : null;
        if (nx !== null && winding !== 0) {
          const xa = Math.max(0, Math.ceil(x - 0.5));
          const xb = Math.min(CW - 1, Math.floor(nx - 0.5));
          let k = (cy * CW + xa) * 3;
          for (let cx = xa; cx <= xb; cx++) {
            this.buf[k] = c[0];
            this.buf[k + 1] = c[1];
            this.buf[k + 2] = c[2];
            k += 3;
          }
        }
        i = j;
      }
    }
  }
  circle(cx: number, cy: number, r: number, c: RGB) {
    const pts: Pt[] = [];
    const N = 40;
    for (let i = 0; i < N; i++) {
      const a = (i / N) * Math.PI * 2;
      pts.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r]);
    }
    this.fillPoly(pts, c);
  }
  ellipse(cx: number, cy: number, rx: number, ry: number, c: RGB) {
    const pts: Pt[] = [];
    const N = 40;
    for (let i = 0; i < N; i++) {
      const a = (i / N) * Math.PI * 2;
      pts.push([cx + Math.cos(a) * rx, cy + Math.sin(a) * ry]);
    }
    this.fillPoly(pts, c);
  }
  // thick line (1024-space), width lw
  line(x1: number, y1: number, x2: number, y2: number, lw: number, c: RGB) {
    const dx = x2 - x1;
    const dy = y2 - y1;
    const len = Math.hypot(dx, dy);
    if (len < 0.001) {
      this.circle(x1, y1, lw / 2, c);
      return;
    }
    const nx = (-dy / len) * (lw / 2);
    const ny = (dx / len) * (lw / 2);
    this.fillPoly(
      [
        [x1 + nx, y1 + ny],
        [x2 + nx, y2 + ny],
        [x2 - nx, y2 - ny],
        [x1 - nx, y1 - ny],
      ],
      c
    );
    this.circle(x1, y1, lw / 2, c);
    this.circle(x2, y2, lw / 2, c);
  }
  polyline(pts: Pt[], lw: number, c: RGB) {
    for (let i = 0; i + 1 < pts.length; i++) {
      this.line(pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1], lw, c);
    }
  }
  // downsample 2x box average -> 1024 RGB buffer
  downsample(): Uint8Array {
    const out = new Uint8Array(PW * PH * 3);
    const b = this.buf;
    for (let y = 0; y < PH; y++) {
      for (let x = 0; x < PW; x++) {
        const oi = (y * PW + x) * 3;
        let r = 0;
        let g = 0;
        let bl = 0;
        for (let dy = 0; dy < SS; dy++) {
          for (let dx = 0; dx < SS; dx++) {
            const i = ((y * SS + dy) * CW + x * SS + dx) * 3;
            r += b[i];
            g += b[i + 1];
            bl += b[i + 2];
          }
        }
        out[oi] = Math.round(r / (SS * SS));
        out[oi + 1] = Math.round(g / (SS * SS));
        out[oi + 2] = Math.round(bl / (SS * SS));
      }
    }
    return out;
  }
}

// ---------- CRC32 + PNG ----------
const CRC_TABLE: Uint32Array = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();
function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const td = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(td), 0);
  return Buffer.concat([len, td, crc]);
}
function encodePNG(rgb: Uint8Array, w: number, h: number): Buffer {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // color type RGB
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;
  const raw = Buffer.alloc(h * (1 + w * 3));
  for (let y = 0; y < h; y++) {
    raw[y * (1 + w * 3)] = 0; // filter none
    raw.set(rgb.subarray(y * w * 3, (y + 1) * w * 3), y * (1 + w * 3) + 1);
  }
  const idat = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", ihdr),
    chunk("IDAT", idat),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

// ---------- TTF parsing (cmap + glyf + hmtx, written from scratch) ----------
function u16(b: Buffer, o: number): number {
  return b.readUInt16BE(o);
}
function i16(b: Buffer, o: number): number {
  return b.readInt16BE(o);
}
function u32(b: Buffer, o: number): number {
  return b.readUInt32BE(o);
}

interface GlyphOutline {
  contours: Pt[][]; // font units, y up
  advance: number; // font units
}

class Font {
  buf: Buffer;
  unitsPerEm: number;
  numGlyphs: number;
  indexToLocFormat: number;
  locaOff: number;
  glyfOff: number;
  hmtxOff: number;
  numHMetrics: number;
  cmap4: { end: number[]; start: number[]; delta: number[]; rangeOff: number[]; rangeBase: number } | null = null;
  cmap12: { start: number; end: number; glyph: number }[] = [];
  glyphCache = new Map<number, GlyphOutline>();

  constructor(file: string) {
    this.buf = fs.readFileSync(file);
    const b = this.buf;
    const numTables = u16(b, 4);
    const tables = new Map<string, number>();
    for (let i = 0; i < numTables; i++) {
      const o = 12 + i * 16;
      const tag = b.toString("ascii", o, o + 4);
      tables.set(tag, u32(b, o + 8));
    }
    const head = tables.get("head")!;
    const maxp = tables.get("maxp")!;
    const hhea = tables.get("hhea")!;
    this.unitsPerEm = u16(b, head + 18);
    this.indexToLocFormat = i16(b, head + 50);
    this.numGlyphs = u16(b, maxp + 4);
    this.numHMetrics = u16(b, hhea + 34);
    this.locaOff = tables.get("loca")!;
    this.glyfOff = tables.get("glyf")!;
    this.hmtxOff = tables.get("hmtx")!;
    this.parseCmap(tables.get("cmap")!);
  }

  parseCmap(off: number) {
    const b = this.buf;
    const n = u16(b, off + 2);
    let fmt4 = -1;
    let fmt12 = -1;
    for (let i = 0; i < n; i++) {
      const rec = off + 4 + i * 8;
      const platform = u16(b, rec);
      const encoding = u16(b, rec + 2);
      const sub = off + u32(b, rec + 4);
      const fmt = u16(b, sub);
      if (fmt === 12) fmt12 = sub;
      else if (fmt === 4 && (platform === 3 || platform === 0)) fmt4 = sub;
    }
    if (fmt12 >= 0) {
      const nGroups = u32(b, fmt12 + 12);
      for (let i = 0; i < nGroups; i++) {
        const o = fmt12 + 16 + i * 12;
        this.cmap12.push({
          start: u32(b, o),
          end: u32(b, o + 4),
          glyph: u32(b, o + 8),
        });
      }
    } else if (fmt4 >= 0) {
      const segCount = u16(b, fmt4 + 6) / 2;
      const end = [];
      const start = [];
      const delta = [];
      const rangeOff = [];
      for (let i = 0; i < segCount; i++) end.push(u16(b, fmt4 + 14 + i * 2));
      for (let i = 0; i < segCount; i++) start.push(u16(b, fmt4 + 16 + segCount * 2 + i * 2));
      for (let i = 0; i < segCount; i++) delta.push(i16(b, fmt4 + 16 + segCount * 4 + i * 2));
      const rangeBase = fmt4 + 16 + segCount * 6;
      for (let i = 0; i < segCount; i++) rangeOff.push(u16(b, rangeBase + i * 2));
      this.cmap4 = { end, start, delta, rangeOff, rangeBase };
    }
  }

  charToGlyph(ch: number): number {
    if (this.cmap12.length > 0) {
      for (const g of this.cmap12) {
        if (ch >= g.start && ch <= g.end) return g.glyph + (ch - g.start);
      }
      return 0;
    }
    const c = this.cmap4;
    if (!c) return 0;
    for (let i = 0; i < c.end.length; i++) {
      if (ch >= c.start[i] && ch <= c.end[i]) {
        if (c.rangeOff[i] === 0) return (ch + c.delta[i]) & 0xffff;
        const idx =
          c.rangeBase + i * 2 + c.rangeOff[i] + (ch - c.start[i]) * 2;
        const g = u16(this.buf, idx);
        return g === 0 ? 0 : (g + c.delta[i]) & 0xffff;
      }
    }
    return 0;
  }

  advance(gid: number): number {
    if (gid < this.numHMetrics) return u16(this.buf, this.hmtxOff + gid * 4);
    return u16(this.buf, this.hmtxOff + (this.numHMetrics - 1) * 4);
  }

  glyphOffset(gid: number): number {
    if (this.indexToLocFormat === 1) {
      return u32(this.buf, this.locaOff + gid * 4);
    }
    return u16(this.buf, this.locaOff + gid * 2) * 2;
  }

  getGlyph(gid: number): GlyphOutline {
    const hit = this.glyphCache.get(gid);
    if (hit) return hit;
    const out: GlyphOutline = { contours: [], advance: this.advance(gid) };
    this.glyphCache.set(gid, out);
    if (gid >= this.numGlyphs) return out;
    const g0 = this.glyphOffset(gid);
    const g1 = this.glyphOffset(gid + 1);
    if (g1 <= g0) return out;
    const b = this.buf;
    const go = this.glyfOff + g0;
    const nContours = i16(b, go);
    if (nContours >= 0) {
      this.parseSimple(go, nContours, out.contours);
    } else {
      this.parseComposite(go, out.contours);
    }
    return out;
  }

  parseSimple(go: number, nContours: number, contours: Pt[][]) {
    const b = this.buf;
    const endPts: number[] = [];
    for (let i = 0; i < nContours; i++) endPts.push(u16(b, go + 10 + i * 2));
    const nPts = endPts.length ? endPts[endPts.length - 1] + 1 : 0;
    if (nPts === 0) return;
    const instrLen = u16(b, go + 10 + nContours * 2);
    let o = go + 12 + nContours * 2 + instrLen;
    const flags: number[] = [];
    while (flags.length < nPts) {
      const f = b[o++];
      flags.push(f);
      if (f & 0x08) {
        const rep = b[o++];
        for (let i = 0; i < rep; i++) flags.push(f);
      }
    }
    const xs: number[] = [];
    let x = 0;
    for (let i = 0; i < nPts; i++) {
      const f = flags[i];
      if (f & 0x02) {
        const dx = b[o++];
        x += f & 0x10 ? dx : -dx;
      } else if (!(f & 0x10)) {
        x += i16(b, o);
        o += 2;
      }
      xs.push(x);
    }
    const ys: number[] = [];
    let y = 0;
    for (let i = 0; i < nPts; i++) {
      const f = flags[i];
      if (f & 0x04) {
        const dy = b[o++];
        y += f & 0x20 ? dy : -dy;
      } else if (!(f & 0x20)) {
        y += i16(b, o);
        o += 2;
      }
      ys.push(y);
    }
    let start = 0;
    for (let c = 0; c < nContours; c++) {
      const end = endPts[c];
      const pts: { x: number; y: number; on: boolean }[] = [];
      for (let i = start; i <= end; i++) {
        pts.push({ x: xs[i], y: ys[i], on: (flags[i] & 0x01) !== 0 });
      }
      const poly = this.flattenContour(pts);
      if (poly.length >= 3) contours.push(poly);
      start = end + 1;
    }
  }

  parseComposite(go: number, contours: Pt[][]) {
    const b = this.buf;
    let o = go + 10;
    for (;;) {
      const flags = u16(b, o);
      const compGid = u16(b, o + 2);
      o += 4;
      let arg1 = 0;
      let arg2 = 0;
      if (flags & 0x0001) {
        arg1 = i16(b, o);
        arg2 = i16(b, o + 2);
        o += 4;
      } else {
        arg1 = b[o];
        arg2 = b[o + 1];
        o += 2;
      }
      let a = 1;
      let bb = 0;
      let cc = 0;
      let d = 1;
      if (flags & 0x0008) {
        const s = i16(b, o) / 16384;
        a = s;
        d = s;
        o += 2;
      } else if (flags & 0x0040) {
        a = i16(b, o) / 16384;
        d = i16(b, o + 2) / 16384;
        o += 4;
      } else if (flags & 0x0080) {
        a = i16(b, o) / 16384;
        bb = i16(b, o + 2) / 16384;
        cc = i16(b, o + 4) / 16384;
        d = i16(b, o + 6) / 16384;
        o += 8;
      }
      const dx = flags & 0x0002 ? arg1 : 0;
      const dy = flags & 0x0002 ? arg2 : 0;
      const sub = this.getGlyph(compGid);
      for (const poly of sub.contours) {
        contours.push(
          poly.map(([px, py]): Pt => [
            px * a + py * bb + dx,
            px * cc + py * d + dy,
          ])
        );
      }
      if (!(flags & 0x0020)) break;
    }
  }

  // quadratic contour -> flattened polygon (font units, y up)
  flattenContour(
    pts: { x: number; y: number; on: boolean }[]
  ): Pt[] {
    if (pts.length === 0) return [];
    // build expanded point list with on/off flags, handling wrap
    const exp: { x: number; y: number; on: boolean }[] = [];
    const n = pts.length;
    let startIdx = 0;
    if (!pts[0].on) {
      if (pts[n - 1].on) {
        startIdx = n - 1;
      } else {
        exp.push({
          x: (pts[0].x + pts[n - 1].x) / 2,
          y: (pts[0].y + pts[n - 1].y) / 2,
          on: true,
        });
        startIdx = 0;
      }
    }
    for (let i = 0; i < n; i++) exp.push(pts[(startIdx + i) % n]);
    const out: Pt[] = [];
    const first = exp[0];
    out.push([first.x, first.y]);
    let i = 1;
    while (i < exp.length) {
      const p = exp[i];
      if (p.on) {
        out.push([p.x, p.y]);
        i++;
      } else {
        const nxt = exp[(i + 1) % exp.length];
        let ex: number;
        let ey: number;
        let last = false;
        if (nxt.on) {
          ex = nxt.x;
          ey = nxt.y;
          last = true;
        } else {
          ex = (p.x + nxt.x) / 2;
          ey = (p.y + nxt.y) / 2;
        }
        const steps = 10;
        for (let s = 1; s <= steps; s++) {
          const t = s / steps;
          const mt = 1 - t;
          out.push([
            mt * mt * out[out.length - 1][0] + 2 * mt * t * p.x + t * t * ex,
            mt * mt * out[out.length - 1][1] + 2 * mt * t * p.y + t * t * ey,
          ]);
        }
        i += last ? 2 : 1;
      }
    }
    return out;
  }

  // width of text in 1024-space px
  measure(text: string, size: number): number {
    let w = 0;
    for (const ch of text) {
      const gid = this.charToGlyph(ch.codePointAt(0)!);
      w += (this.advance(gid) * size) / this.unitsPerEm;
    }
    return w;
  }
}

// ---------- text drawing ----------
interface TextOpts {
  align?: "left" | "center" | "right";
  italic?: boolean;
  tracking?: number;
}

function drawText(
  cv: Canvas,
  font: Font,
  text: string,
  x: number,
  y: number, // baseline, 1024-space
  size: number,
  color: RGB,
  opts: TextOpts = {}
) {
  const align = opts.align ?? "left";
  const track = opts.tracking ?? 0;
  let w = font.measure(text, size) + track * Math.max(0, text.length - 1);
  let ox = x;
  if (align === "center") ox = x - w / 2;
  else if (align === "right") ox = x - w;
  const scale = size / font.unitsPerEm;
  const shear = opts.italic ? 0.22 : 0;
  for (const ch of text) {
    const gid = font.charToGlyph(ch.codePointAt(0)!);
    const g = font.getGlyph(gid);
    // Fill ALL contours of the glyph together with the non-zero rule.
    // Filling contours one at a time paints every counter solid (the
    // inner contour is inked over the hole), which is what closed the
    // counters of "0"/"4"/"o"/"a"/"d"/"e" in every font. Filling them
    // together with even-odd would still be wrong for Playfair, whose
    // contours overlap with the same winding ("4" stem, "d" stem/bowl,
    // "g" ear) — non-zero is the TrueType rule and fills the overlaps.
    const polys: Pt[][] = g.contours.map((contour) =>
      contour.map(([gx, gy]): Pt => {
        const px = ox + gx * scale;
        const py = y - gy * scale;
        // fake italic: shear around baseline
        return [px + (y - py) * shear, py];
      })
    );
    if (polys.length > 0) cv.fillPolysNZ(polys, color);
    ox += g.advance * scale + track;
  }
}

function wrapText(
  font: Font,
  text: string,
  size: number,
  maxW: number
): string[] {
  const words = text.split(/\s+/).filter((w) => w.length > 0);
  const lines: string[] = [];
  let cur = "";
  for (const word of words) {
    const test = cur ? cur + " " + word : word;
    if (font.measure(test, size) <= maxW || !cur) {
      cur = test;
    } else {
      lines.push(cur);
      cur = word;
    }
  }
  if (cur) lines.push(cur);
  return lines;
}

function drawTextBlock(
  cv: Canvas,
  font: Font,
  text: string,
  x: number,
  y: number, // top of first line (baseline of first line = y + size)
  size: number,
  lineH: number,
  maxW: number,
  color: RGB,
  maxLines = 99
): number {
  const lines = wrapText(font, text, size, maxW).slice(0, maxLines);
  lines.forEach((ln, i) => {
    drawText(cv, font, ln, x, y + size + i * lineH, size, color);
  });
  return lines.length;
}

// Body with a red bold opening phrase (mals620 style): the lead words are
// drawn in leadFont/RED, the rest in restFont/INK, wrapped as one flow.
// `lead` must be a literal prefix of the body; `rest` is the remainder.
function drawLeadBody(
  cv: Canvas,
  f: Fonts,
  x: number,
  y: number, // top of first line (baseline of first line = y + size)
  size: number,
  lineH: number,
  maxW: number,
  maxLines: number,
  lead: string,
  rest: string,
  leadFont: Font,
  restFont: Font
): void {
  const toks: { w: string; font: Font; color: RGB }[] = [];
  for (const w of lead.split(/\s+/).filter(Boolean)) toks.push({ w, font: leadFont, color: RED });
  for (const w of rest.split(/\s+/).filter(Boolean)) toks.push({ w, font: restFont, color: INK });
  const spaceW = f.sans.measure(" ", size);
  const lines: typeof toks[] = [];
  let cur: typeof toks = [];
  let curW = 0;
  for (const t of toks) {
    const tw = t.font.measure(t.w, size);
    const add = cur.length ? spaceW + tw : tw;
    if (cur.length && curW + add > maxW) {
      lines.push(cur);
      cur = [t];
      curW = tw;
    } else {
      cur.push(t);
      curW += add;
    }
  }
  if (cur.length) lines.push(cur);
  lines.slice(0, maxLines).forEach((ln, i) => {
    let lx = x;
    const by = y + size + i * lineH;
    ln.forEach((t, j) => {
      if (j > 0) lx += spaceW;
      drawText(cv, t.font, t.w, lx, by, size, t.color);
      lx += t.font.measure(t.w, size);
    });
  });
}

// ---------- world map (coarse equirectangular continents, lon/lat) ----------
const CONTINENTS: Pt[][] = [
  // North America
  [[-168, 66], [-160, 58], [-150, 60], [-140, 60], [-135, 58], [-130, 54], [-125, 49], [-124, 42], [-120, 34], [-114, 29], [-110, 24], [-105, 20], [-97, 16], [-92, 15], [-86, 12], [-83, 9], [-79, 9], [-81, 13], [-84, 16], [-87, 21], [-90, 21], [-91, 19], [-96, 19], [-97, 26], [-93, 30], [-89, 30], [-84, 30], [-81, 26], [-80, 32], [-76, 35], [-74, 40], [-70, 42], [-68, 45], [-65, 44], [-60, 47], [-55, 52], [-60, 55], [-65, 60], [-68, 58], [-78, 62], [-85, 66], [-92, 66], [-95, 69], [-110, 68], [-125, 70], [-140, 70], [-155, 71], [-165, 68]],
  // Greenland
  [[-58, 64], [-52, 60], [-43, 60], [-40, 64], [-32, 68], [-25, 70], [-20, 74], [-25, 76], [-40, 80], [-55, 80], [-60, 76], [-58, 70]],
  // South America
  [[-79, 9], [-77, 4], [-80, -3], [-81, -6], [-77, -12], [-72, -18], [-70, -23], [-70, -30], [-72, -37], [-73, -44], [-74, -50], [-70, -54], [-66, -55], [-65, -45], [-62, -40], [-58, -34], [-52, -32], [-48, -28], [-41, -23], [-39, -17], [-35, -9], [-35, -6], [-40, -3], [-44, -2], [-50, 0], [-53, 4], [-58, 6], [-62, 9], [-68, 11], [-72, 12], [-76, 10]],
  // Africa
  [[-17, 15], [-16, 20], [-15, 27], [-10, 31], [-5, 35], [0, 36], [10, 37], [11, 34], [20, 32], [25, 32], [30, 31], [32, 31], [34, 28], [35, 23], [37, 20], [39, 15], [41, 11], [43, 11], [46, 11], [51, 12], [51, 10], [48, 5], [44, 0], [41, -3], [40, -8], [40, -15], [36, -20], [33, -26], [30, -30], [26, -34], [20, -35], [17, -32], [15, -27], [13, -18], [12, -10], [13, -5], [9, -1], [9, 4], [-8, 5], [-13, 8], [-17, 12]],
  // Eurasia
  [[-9, 37], [-9, 43], [-2, 44], [-1, 46], [-4, 48], [-1, 50], [3, 51], [6, 53], [8, 55], [8, 57], [10, 59], [12, 56], [18, 56], [21, 55], [24, 58], [23, 60], [21, 64], [25, 66], [28, 69], [32, 70], [40, 68], [45, 68], [52, 68], [60, 69], [68, 68], [72, 72], [75, 73], [80, 73], [85, 76], [95, 76], [105, 77], [112, 74], [118, 73], [125, 72], [132, 71], [140, 72], [150, 70], [158, 69], [162, 66], [170, 66], [178, 65], [178, 62], [170, 60], [162, 60], [158, 52], [156, 50], [150, 59], [142, 59], [141, 52], [140, 45], [135, 43], [130, 42], [127, 40], [126, 38], [122, 38], [120, 34], [122, 30], [120, 25], [110, 20], [108, 17], [105, 9], [103, 7], [100, 6], [98, 10], [95, 15], [92, 21], [89, 22], [86, 20], [83, 17], [80, 13], [77, 8], [76, 10], [73, 16], [70, 20], [67, 24], [62, 25], [58, 25], [56, 26], [54, 26], [52, 25], [50, 29], [48, 30], [50, 26], [52, 24], [55, 24], [57, 25], [59, 22], [58, 20], [55, 17], [52, 15], [48, 14], [44, 13], [42, 15], [40, 15], [39, 20], [38, 24], [36, 28], [34, 28], [33, 31], [30, 36], [27, 37], [26, 38], [23, 36], [22, 37], [20, 40], [18, 40], [15, 40], [12, 42], [10, 44], [8, 44], [6, 43], [3, 43], [0, 40], [-2, 37], [-6, 36]],
  // Australia
  [[113, -22], [114, -30], [115, -34], [118, -35], [124, -33], [129, -32], [132, -32], [135, -35], [138, -35], [140, -38], [145, -38], [150, -37], [153, -32], [153, -27], [150, -22], [146, -19], [142, -15], [142, -11], [140, -17], [136, -15], [135, -12], [132, -11], [130, -13], [126, -14], [122, -17], [118, -20]],
  // United Kingdom
  [[-5, 50], [-3, 53], [-5, 56], [-3, 58], [-1, 57], [0, 53], [1, 51], [-2, 50]],
  // Japan
  [[130, 31], [132, 33], [135, 34], [137, 35], [139, 37], [140, 39], [141, 41], [141, 44], [143, 42], [144, 44], [142, 45], [140, 42], [139, 38], [137, 35], [135, 33], [132, 32]],
  // Indonesia
  [[95, 5], [98, 3], [100, 0], [102, -3], [104, -5], [106, -6], [108, -7], [110, -7], [112, -7], [114, -8], [116, -8], [118, -9], [120, -10], [122, -9], [124, -10], [126, -9], [128, -8], [130, -4], [131, -1], [128, 1], [126, 1], [124, 1], [122, 1], [120, 0], [118, 1], [116, 0], [114, -1], [112, -3], [110, -5], [108, -6], [106, -7], [104, -6], [102, -4], [100, -1], [98, 2]],
  // New Zealand
  [[167, -45], [170, -43], [173, -41], [175, -38], [177, -37], [176, -40], [174, -42], [172, -43], [169, -46]],
  // Madagascar
  [[44, -16], [47, -15], [50, -16], [49, -20], [47, -24], [45, -25], [43, -22], [43, -18]],
  // Sri Lanka
  [[80, 6], [81, 7], [80, 9], [79, 8]],
];

// pin positions: [story number, lat, lon, dx, dy] — all on land, checked by hand.
// dx/dy (1024-px) nudge a pin's drawn circle off its true point with a leader line,
// only where two pins would otherwise sit on top of each other.
const PINS: [number, number, number, number, number][] = [
  [1, 50.45, 30.52, 0, 0], // Kyiv
  [2, 28.61, 77.21, 0, 0], // New Delhi
  [3, 27.1, 56.3, 2, -16], // Iranian coast at Hormuz (circle nudged onto Turkmenistan, leader to the coast)
  [4, 39.04, 125.75, -14, -6], // Pyongyang (circle nudged west so it clears Seoul)
  [5, 14.6, 120.98, 0, 0], // Manila
  [6, 24.71, 46.68, 0, 0], // Riyadh
  [7, 41.9, 12.5, 0, 0], // Rome
  [8, -33.87, 151.21, 0, 0], // Sydney
  [9, 37.4, -122.1, 0, 0], // California
  [10, 37.57, 126.98, 0, 0], // Seoul
  [11, 38.9, -77.04, 0, 0], // Washington DC
  [12, 0.35, 32.58, 0, 0], // Kampala
  [13, -34.9, -56.16, 0, 0], // Montevideo
];

function drawMap(cv: Canvas, mx: number, my: number, mw: number, mh: number, fonts: Fonts) {
  cv.rect(mx, my, mw, mh, MAP_OCEAN);
  const proj = (lon: number, lat: number): Pt => [
    mx + ((lon + 180) / 360) * mw,
    my + ((82 - lat) / 140) * mh,
  ];
  for (const cont of CONTINENTS) {
    const poly = cont.map(([lon, lat]) => proj(lon, lat));
    cv.fillPoly(poly, MAP_LAND);
    cv.polyline([...poly, poly[0]], 0.8, MAP_LINE);
  }
  for (const [n, lat, lon, dx, dy] of PINS) {
    const [px, py] = proj(lon, lat);
    const cx = px + dx;
    const cy = py + dy;
    if (dx !== 0 || dy !== 0) {
      cv.line(px, py, cx, cy, 1, INK);
      cv.circle(px, py, 2, NAVY);
    }
    cv.circle(cx, cy, 6.5, NAVY);
    drawText(cv, fonts.sansBold, String(n), cx, cy + (n < 10 ? 3 : 2.6), n < 10 ? 8.5 : 7.5, [255, 255, 255], { align: "center" });
  }
}

// ---------- scenes ----------
interface Fonts {
  serif: Font;
  serifItalic: Font;
  sans: Font;
  sansBold: Font;
}

function flame(cv: Canvas, x: number, y: number, s: number) {
  // teardrop flame, s = height
  cv.fillPoly(
    [
      [x, y - s],
      [x + s * 0.32, y - s * 0.45],
      [x + s * 0.28, y],
      [x - s * 0.28, y],
      [x - s * 0.32, y - s * 0.45],
    ],
    [255, 176, 32]
  );
  cv.fillPoly(
    [
      [x, y - s * 0.62],
      [x + s * 0.16, y - s * 0.3],
      [x + s * 0.13, y],
      [x - s * 0.13, y],
      [x - s * 0.16, y - s * 0.3],
    ],
    [255, 224, 130]
  );
}

function candle(cv: Canvas, x: number, y: number, w: number, h: number, body: RGB) {
  cv.rect(x, y, w, h, body);
  cv.rect(x - 1, y + h - 2, w + 2, 2, [120, 100, 70]);
  flame(cv, x + w / 2, y - 1, 9);
}

const SCENES: Record<number, (cv: Canvas, f: Fonts, x: number, y: number, w: number, h: number) => void> = {
  // 1 Kyiv — night, half-mast flag + candles (lead scene, big)
  1(cv, _f, x, y, w, h) {
    cv.rect(x, y, w, h, [16, 28, 54]);
    cv.rect(x, y + h * 0.62, w, h * 0.38, [24, 38, 68]);
    // dusk gradient: sky lightens toward the horizon
    cv.rect(x, y + h * 0.3, w, h * 0.16, [20, 34, 62]);
    cv.rect(x, y + h * 0.46, w, h * 0.16, [26, 42, 72]);
    // moon glow, upper right
    cv.circle(x + w * 0.88, y + h * 0.2, 16, [40, 54, 86]);
    cv.circle(x + w * 0.88, y + h * 0.2, 10, [232, 228, 205]);
    cv.circle(x + w * 0.88, y + h * 0.2, 6, [250, 246, 225]);
    // stars (fixed positions)
    const stars: Pt[] = [[0.08, 0.1], [0.2, 0.06], [0.33, 0.14], [0.5, 0.07], [0.62, 0.16], [0.75, 0.08], [0.88, 0.15], [0.95, 0.05], [0.42, 0.2], [0.15, 0.24]];
    for (const [sx, sy] of stars) cv.circle(x + sx * w, y + sy * h, 1.2, [255, 255, 255]);
    // city silhouette (tall narrow buildings)
    const blds: [number, number, number][] = [[0.02, 0.1, 0.52], [0.14, 0.12, 0.45], [0.28, 0.1, 0.55], [0.4, 0.14, 0.48], [0.56, 0.1, 0.56], [0.68, 0.12, 0.5], [0.82, 0.1, 0.56]];
    for (const [bx, bw, bh] of blds) {
      cv.rect(x + bx * w, y + h - bh * h, bw * w, bh * h, [38, 52, 78]);
    }
    // domed building + tall tower with antenna and red beacon
    cv.rect(x + w * 0.72, y + h * 0.58, w * 0.08, h * 0.42, [42, 56, 84]);
    cv.circle(x + w * 0.76, y + h * 0.58, 8, [52, 68, 98]);
    cv.rect(x + w * 0.47, y + h * 0.38, w * 0.05, h * 0.62, [34, 48, 74]);
    cv.rect(x + w * 0.492, y + h * 0.3, 2, h * 0.08, [120, 120, 120]);
    cv.circle(x + w * 0.5, y + h * 0.3, 2, [255, 80, 60]);
    // lit windows (three rows + tower windows)
    for (let i = 0; i < 21; i++) {
      const wx = x + (0.05 + (i % 7) * 0.13) * w;
      const wy = y + h * (0.5 + Math.floor(i / 7) * 0.08);
      cv.rect(wx, wy, 3, 4, [255, 200, 90]);
    }
    for (let i = 0; i < 7; i++) {
      const wx = x + (0.1 + i * 0.13) * w;
      cv.rect(wx, y + h * 0.42, 3, 4, [255, 210, 120]);
    }
    for (const wy of [0.44, 0.52, 0.6]) {
      cv.rect(x + w * 0.485, y + h * wy, 3, 4, [255, 210, 120]);
    }
    // flag pole + half-mast Ukrainian flag
    const px = x + w * 0.22;
    cv.rect(px, y + h * 0.12, 3, h * 0.72, [200, 200, 200]);
    cv.circle(px + 1.5, y + h * 0.12, 3, [220, 190, 60]);
    const fw = w * 0.24;
    const fh = h * 0.13;
    const fy = y + h * 0.24; // lowered: half-mast
    cv.rect(px + 3, fy, fw, fh / 2, [0, 91, 187]);
    cv.rect(px + 3, fy + fh / 2, fw, fh / 2, [255, 213, 0]);
    // candles foreground: three tall + a row of small vigil candles
    candle(cv, x + w * 0.62, y + h * 0.78, 10, 26, [240, 235, 220]);
    candle(cv, x + w * 0.68, y + h * 0.72, 9, 32, [235, 225, 200]);
    candle(cv, x + w * 0.74, y + h * 0.8, 10, 24, [245, 240, 225]);
    for (let i = 0; i < 7; i++) {
      candle(cv, x + w * (0.05 + i * 0.075), y + h * 0.86, 6, 14, [238, 232, 215]);
    }
    // vigil crowd silhouettes in front of the candle glow
    for (let i = 0; i < 4; i++) {
      const px2 = x + w * (0.36 + i * 0.06);
      cv.circle(px2, y + h * 0.84, 5, [12, 16, 26]);
      cv.rect(px2 - 6, y + h * 0.89, 12, h * 0.11, [12, 16, 26]);
    }
    cv.ellipse(x + w * 0.68, y + h * 0.97, w * 0.16, 4, [255, 176, 32]);
    cv.ellipse(x + w * 0.22, y + h * 0.97, w * 0.18, 3, [255, 176, 32]);
  },
  // 2 India — bank building + 6.00%
  2(cv, f, x, y, w, h) {
    cv.rect(x, y, w, h, [216, 222, 230]);
    const bx = x + w * 0.06;
    const bw = w * 0.52;
    // pediment
    cv.fillPoly([[bx, y + h * 0.3], [bx + bw / 2, y + h * 0.08], [bx + bw, y + h * 0.3]], [240, 235, 220]);
    cv.rect(bx, y + h * 0.3, bw, h * 0.06, [200, 190, 170]);
    // columns
    for (let i = 0; i < 5; i++) {
      cv.rect(bx + 4 + i * (bw - 8) / 4.6, y + h * 0.36, 6, h * 0.44, [245, 240, 228]);
    }
    // dark doorway between the middle columns
    cv.rect(bx + bw * 0.42, y + h * 0.52, bw * 0.16, h * 0.28, [60, 52, 44]);
    // Indian flag on the pediment
    cv.rect(bx + bw / 2 - 1, y + h * 0.0, 2, h * 0.09, [90, 80, 60]);
    cv.rect(bx + bw / 2 + 1, y + h * 0.01, w * 0.09, h * 0.025, [255, 153, 51]);
    cv.rect(bx + bw / 2 + 1, y + h * 0.035, w * 0.09, h * 0.025, [255, 255, 255]);
    cv.rect(bx + bw / 2 + 1, y + h * 0.06, w * 0.09, h * 0.025, [19, 136, 8]);
    // trees flanking the steps
    for (const tx of [x + w * 0.02, x + w * 0.9]) {
      cv.rect(tx, y + h * 0.62, 3, h * 0.24, [90, 60, 30]);
      cv.circle(tx + 1, y + h * 0.56, 9, [40, 110, 50]);
      cv.circle(tx + 1, y + h * 0.48, 7, [50, 125, 60]);
    }
    cv.rect(bx - 4, y + h * 0.8, bw + 8, h * 0.05, [180, 170, 150]);
    cv.rect(bx - 8, y + h * 0.86, bw + 16, h * 0.05, [160, 150, 130]);
    // big rate text (kept clear of the top-right badge)
    drawText(cv, f.sansBold, "6.00%", x + w * 0.6, y + h * 0.6, 19, NAVY);
    // red up arrow
    const ax = x + w * 0.88;
    const ay = y + h * 0.56;
    cv.fillPoly([[ax, ay - 14], [ax + 8, ay - 2], [ax + 3, ay - 2], [ax + 3, ay + 10], [ax - 3, ay + 10], [ax - 3, ay - 2], [ax - 8, ay - 2]], RED);
    drawText(cv, f.sansBold, "REPO", x + w * 0.6, y + h * 0.78, 9, RED);
  },
  // 3 Iran — tanker + sea mine
  3(cv, f, x, y, w, h) {
    cv.rect(x, y, w, h * 0.42, [220, 232, 236]);
    cv.rect(x, y + h * 0.42, w, h * 0.58, [46, 107, 138]);
    // tanker hull
    cv.fillPoly([[x + w * 0.06, y + h * 0.55], [x + w * 0.72, y + h * 0.55], [x + w * 0.66, y + h * 0.78], [x + w * 0.12, y + h * 0.78]], [30, 30, 34]);
    cv.rect(x + w * 0.06, y + h * 0.5, w * 0.66, h * 0.06, [178, 52, 44]);
    cv.rect(x + w * 0.6, y + h * 0.32, w * 0.1, h * 0.18, [240, 240, 240]);
    cv.rect(x + w * 0.62, y + h * 0.36, w * 0.02, h * 0.05, [30, 30, 34]);
    cv.rect(x + w * 0.66, y + h * 0.36, w * 0.02, h * 0.05, [30, 30, 34]);
    cv.rect(x + w * 0.52, y + h * 0.4, w * 0.05, h * 0.1, [240, 200, 60]);
    // hull detail: waterline stripe, portholes, deck containers, funnel + smoke
    cv.line(x + w * 0.07, y + h * 0.6, x + w * 0.7, y + h * 0.6, 1.5, [200, 200, 200]);
    for (let i = 0; i < 6; i++) {
      cv.circle(x + w * (0.16 + i * 0.09), y + h * 0.68, 2.2, [180, 190, 200]);
    }
    // containers on deck
    const contCols: RGB[] = [[200, 60, 40], [40, 110, 160], [220, 180, 60]];
    for (let i = 0; i < 3; i++) {
      cv.rect(x + w * (0.08 + i * 0.13), y + h * 0.42, w * 0.11, h * 0.08, contCols[i]);
    }
    // funnel with black top + smoke column
    cv.rect(x + w * 0.44, y + h * 0.36, w * 0.06, h * 0.14, [178, 52, 44]);
    cv.rect(x + w * 0.44, y + h * 0.36, w * 0.06, h * 0.04, [30, 30, 34]);
    cv.circle(x + w * 0.47, y + h * 0.3, 5, [150, 150, 150]);
    cv.circle(x + w * 0.5, y + h * 0.22, 7, [165, 165, 165]);
    // bow wave + anchor
    cv.polyline([[x + w * 0.68, y + h * 0.78], [x + w * 0.72, y + h * 0.82], [x + w * 0.76, y + h * 0.78]], 1.5, [255, 255, 255]);
    cv.circle(x + w * 0.68, y + h * 0.6, 2.5, [220, 220, 220]);
    // distant tanker on the horizon + gulls
    cv.fillPoly([[x + w * 0.02, y + h * 0.44], [x + w * 0.16, y + h * 0.44], [x + w * 0.14, y + h * 0.5], [x + w * 0.04, y + h * 0.5]], [90, 120, 140]);
    cv.rect(x + w * 0.1, y + h * 0.38, w * 0.03, h * 0.06, [90, 120, 140]);
    for (const [gx, gy] of [[0.42, 0.12], [0.5, 0.08]] as Pt[]) {
      cv.line(x + w * gx, y + h * gy, x + w * (gx + 0.02), y + h * (gy - 0.02), 1.2, [60, 60, 60]);
      cv.line(x + w * (gx + 0.02), y + h * (gy - 0.02), x + w * (gx + 0.04), y + h * gy, 1.2, [60, 60, 60]);
    }
    // fire on the tanker deck + smoke
    flame(cv, x + w * 0.3, y + h * 0.5, 12);
    flame(cv, x + w * 0.36, y + h * 0.5, 9);
    flame(cv, x + w * 0.42, y + h * 0.5, 7);
    cv.circle(x + w * 0.32, y + h * 0.38, 6, [120, 120, 120]);
    cv.circle(x + w * 0.36, y + h * 0.3, 8, [140, 140, 140]);
    cv.circle(x + w * 0.41, y + h * 0.22, 10, [160, 160, 160]);
    cv.circle(x + w * 0.46, y + h * 0.15, 11, [170, 170, 170]);
    cv.circle(x + w * 0.5, y + h * 0.1, 8, [180, 180, 180]);
    // US warship silhouette, right
    cv.fillPoly([[x + w * 0.78, y + h * 0.62], [x + w * 0.97, y + h * 0.62], [x + w * 0.94, y + h * 0.72], [x + w * 0.81, y + h * 0.72]], [90, 100, 110]);
    cv.rect(x + w * 0.85, y + h * 0.5, w * 0.05, h * 0.12, [90, 100, 110]);
    drawText(cv, f.sansBold, "US", x + w * 0.875, y + h * 0.6, 9, [255, 255, 255], { align: "center" });
    // second mine, left + more waves + gulls
    const mx2 = x + w * 0.2;
    const my2 = y + h * 0.84;
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      cv.line(mx2, my2, mx2 + Math.cos(a) * 7, my2 + Math.sin(a) * 7, 1.5, [20, 20, 20]);
    }
    cv.circle(mx2, my2, 5, [20, 20, 20]);
    // sea mine
    const mx = x + w * 0.84;
    const my = y + h * 0.68;
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      cv.line(mx, my, mx + Math.cos(a) * 10, my + Math.sin(a) * 10, 2, [20, 20, 20]);
    }
    cv.circle(mx, my, 7, [20, 20, 20]);
    // waves
    cv.line(x + w * 0.05, y + h * 0.86, x + w * 0.2, y + h * 0.86, 1.5, [255, 255, 255]);
    cv.line(x + w * 0.3, y + h * 0.9, x + w * 0.45, y + h * 0.9, 1.5, [255, 255, 255]);
    cv.line(x + w * 0.78, y + h * 0.88, x + w * 0.95, y + h * 0.88, 1.5, [255, 255, 255]);
  },
  // 4 Kim train — dawn + green train
  4(cv, _f, x, y, w, h) {
    cv.rect(x, y, w, h * 0.35, [242, 166, 90]);
    cv.rect(x, y + h * 0.35, w, h * 0.3, [232, 180, 160]);
    cv.rect(x, y + h * 0.65, w, h * 0.35, [120, 140, 110]);
    cv.circle(x + w * 0.8, y + h * 0.28, 12, [255, 236, 180]);
    // mountain silhouettes behind the train
    cv.fillPoly([[x, y + h * 0.65], [x + w * 0.2, y + h * 0.3], [x + w * 0.42, y + h * 0.65]], [90, 115, 85]);
    cv.fillPoly([[x + w * 0.3, y + h * 0.65], [x + w * 0.55, y + h * 0.38], [x + w * 0.8, y + h * 0.65]], [100, 125, 95]);
    // pine trees
    for (const px of [0.04, 0.94]) {
      cv.fillPoly([[x + w * px, y + h * 0.62], [x + w * (px + 0.035), y + h * 0.44], [x + w * (px + 0.07), y + h * 0.62]], [40, 90, 45]);
    }
    // birds at dawn
    for (const [bx, by] of [[0.55, 0.2], [0.62, 0.15]] as Pt[]) {
      cv.line(x + w * bx, y + h * by, x + w * (bx + 0.02), y + h * (by - 0.02), 1.5, [60, 60, 60]);
      cv.line(x + w * (bx + 0.02), y + h * (by - 0.02), x + w * (bx + 0.04), y + h * by, 1.5, [60, 60, 60]);
    }
    // train body
    const ty = y + h * 0.42;
    cv.rect(x + w * 0.08, ty, w * 0.84, h * 0.3, [46, 125, 50]);
    cv.rect(x + w * 0.08, ty, w * 0.84, h * 0.07, [30, 90, 34]);
    for (let i = 0; i < 5; i++) {
      cv.rect(x + w * (0.12 + i * 0.15), ty + h * 0.11, w * 0.1, h * 0.12, [255, 226, 140]);
    }
    cv.rect(x + w * 0.08, ty + h * 0.26, w * 0.84, h * 0.04, [200, 40, 40]);
    // red star on the front car
    const sx = x + w * 0.86;
    const sy = ty + h * 0.15;
    cv.fillPoly([[sx, sy - 6], [sx + 2, sy - 2], [sx + 6, sy - 1], [sx + 3, sy + 2], [sx + 4, sy + 6], [sx, sy + 4], [sx - 4, sy + 6], [sx - 3, sy + 2], [sx - 6, sy - 1], [sx - 2, sy - 2]], [220, 40, 40]);
    // wheels + rails
    for (let i = 0; i < 4; i++) cv.circle(x + w * (0.16 + i * 0.2), ty + h * 0.36, 3.5, [20, 20, 20]);
    cv.rect(x, y + h * 0.78, w, 2, [60, 60, 60]);
    cv.rect(x, y + h * 0.86, w, 2, [60, 60, 60]);
  },
  // 5 Duterte — courthouse + gavel
  5(cv, _f, x, y, w, h) {
    cv.rect(x, y, w, h, [232, 226, 208]);
    const bx = x + w * 0.08;
    const bw = w * 0.5;
    cv.fillPoly([[bx, y + h * 0.28], [bx + bw / 2, y + h * 0.08], [bx + bw, y + h * 0.28]], [200, 190, 170]);
    for (let i = 0; i < 4; i++) {
      cv.rect(bx + 5 + i * (bw - 10) / 3.6, y + h * 0.28, 6, h * 0.42, [245, 240, 228]);
    }
    // dark doorway + steps
    cv.rect(bx + bw * 0.4, y + h * 0.48, bw * 0.2, h * 0.22, [70, 60, 50]);
    cv.rect(bx - 4, y + h * 0.7, bw + 8, h * 0.05, [170, 160, 140]);
    // Philippine flag on a pole, right of the building
    const fx = x + w * 0.62;
    cv.rect(fx, y + h * 0.1, 2, h * 0.6, [90, 80, 60]);
    cv.rect(fx + 2, y + h * 0.1, w * 0.16, h * 0.09, [0, 56, 168]);
    cv.rect(fx + 2, y + h * 0.19, w * 0.16, h * 0.09, [206, 17, 38]);
    cv.circle(fx + 2 + w * 0.03, y + h * 0.19, 4, [255, 220, 60]);
    // papers on the witness table
    cv.rect(x + w * 0.68, y + h * 0.82, w * 0.2, h * 0.1, [245, 240, 228]);
    cv.line(x + w * 0.7, y + h * 0.85, x + w * 0.84, y + h * 0.85, 1, [120, 120, 120]);
    cv.line(x + w * 0.7, y + h * 0.89, x + w * 0.82, y + h * 0.89, 1, [120, 120, 120]);
    // gavel
    const gx = x + w * 0.68;
    const gy = y + h * 0.5;
    cv.line(gx - 14, gy + 14, gx + 16, gy - 12, 5, [120, 72, 32]);
    cv.rect(gx + 8, gy - 20, 26, 12, [90, 52, 20]);
    cv.ellipse(gx + 4, gy + 22, 22, 5, [150, 110, 60]);
    cv.rect(gx - 18, gy + 20, 44, 5, [120, 80, 40]);
  },
  // 6 Riyadh missile — night skyline + interceptor trail
  6(cv, _f, x, y, w, h) {
    cv.rect(x, y, w, h, [16, 30, 51]);
    const stars: Pt[] = [[0.1, 0.12], [0.25, 0.08], [0.45, 0.15], [0.6, 0.07], [0.8, 0.12], [0.92, 0.08]];
    for (const [sx, sy] of stars) cv.circle(x + sx * w, y + sy * h, 1.1, [255, 255, 255]);
    // skyline (tall narrow buildings)
    const blds: [number, number, number][] = [[0.0, 0.12, 0.5], [0.14, 0.1, 0.42], [0.26, 0.12, 0.55], [0.4, 0.1, 0.48], [0.52, 0.12, 0.58], [0.66, 0.1, 0.45], [0.78, 0.12, 0.55], [0.9, 0.1, 0.48]];
    for (const [bx, bw, bh] of blds) cv.rect(x + bx * w, y + h - bh * h, bw * w, bh * h, [8, 14, 28]);
    for (let i = 0; i < 10; i++) {
      cv.rect(x + (0.04 + (i % 5) * 0.19) * w, y + h * (0.62 + Math.floor(i / 5) * 0.12), 3, 4, [255, 210, 110]);
    }
    // missile trail + flash (kept clear of the top-right badge)
    cv.line(x + w * 0.3, y + h * 0.95, x + w * 0.6, y + h * 0.32, 2.5, [255, 200, 90]);
    cv.line(x + w * 0.3, y + h * 0.95, x + w * 0.57, y + h * 0.38, 1.5, [255, 240, 180]);
    // second interceptor trail, lower right
    cv.line(x + w * 0.72, y + h * 0.98, x + w * 0.86, y + h * 0.55, 2, [255, 180, 80]);
    // burst star at the intercept point
    const bx = x + w * 0.62;
    const by = y + h * 0.28;
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      cv.line(bx, by, bx + Math.cos(a) * 12, by + Math.sin(a) * 12, 2, [255, 220, 120]);
    }
    cv.circle(bx, by, 7, [255, 220, 120]);
    cv.circle(bx, by, 3.5, [255, 255, 255]);
    // crescent moon, top left
    cv.circle(x + w * 0.1, y + h * 0.16, 8, [240, 235, 210]);
    cv.circle(x + w * 0.125, y + h * 0.14, 7, [16, 30, 51]);
  },
  // 7 Italy strike — red train + prohibition sign
  7(cv, _f, x, y, w, h) {
    cv.rect(x, y, w, h, [242, 230, 200]);
    // overhead wires
    cv.line(x, y + h * 0.12, x + w, y + h * 0.12, 1, [120, 110, 100]);
    cv.line(x, y + h * 0.18, x + w, y + h * 0.18, 1, [120, 110, 100]);
    // station canopy + pillars
    cv.rect(x, y + h * 0.02, w, h * 0.08, [150, 40, 40]);
    cv.rect(x, y + h * 0.1, w, h * 0.02, [120, 30, 30]);
    for (const px of [0.06, 0.5, 0.94]) {
      cv.rect(x + w * px, y + h * 0.12, 3, h * 0.6, [90, 80, 70]);
    }
    // hanging clock under the canopy
    cv.circle(x + w * 0.5, y + h * 0.2, 7, [40, 40, 40]);
    cv.circle(x + w * 0.5, y + h * 0.2, 5.5, [250, 245, 235]);
    cv.line(x + w * 0.5, y + h * 0.2, x + w * 0.5, y + h * 0.2 - 4, 1.2, [40, 40, 40]);
    cv.line(x + w * 0.5, y + h * 0.2, x + w * 0.5 + 3, y + h * 0.2 + 1, 1.2, [40, 40, 40]);
    // departure board, left (dark board, pale lines)
    cv.rect(x + w * 0.02, y + h * 0.16, w * 0.18, h * 0.14, [30, 30, 34]);
    cv.line(x + w * 0.04, y + h * 0.2, x + w * 0.18, y + h * 0.2, 1.2, [220, 220, 200]);
    cv.line(x + w * 0.04, y + h * 0.24, x + w * 0.15, y + h * 0.24, 1.2, [220, 220, 200]);
    cv.line(x + w * 0.04, y + h * 0.28, x + w * 0.12, y + h * 0.28, 1.2, [200, 60, 50]);
    // platform
    cv.rect(x, y + h * 0.86, w, h * 0.14, [180, 170, 150]);
    // sleepers between the rails
    for (let i = 0; i < 12; i++) {
      cv.rect(x + w * (0.02 + i * 0.08), y + h * 0.72, 3, h * 0.08, [120, 110, 100]);
    }
    // rails
    cv.rect(x, y + h * 0.72, w, 2, [90, 80, 70]);
    cv.rect(x, y + h * 0.8, w, 2, [90, 80, 70]);
    // signal light (red = stopped), right of the train
    cv.rect(x + w * 0.83, y + h * 0.52, 3, h * 0.2, [60, 60, 60]);
    cv.circle(x + w * 0.83 + 1.5, y + h * 0.5, 5, [40, 40, 40]);
    cv.circle(x + w * 0.83 + 1.5, y + h * 0.5, 3, [220, 40, 40]);
    // train
    const ty = y + h * 0.3;
    cv.rect(x + w * 0.04, ty, w * 0.62, h * 0.38, [196, 40, 40]);
    cv.rect(x + w * 0.04, ty, w * 0.62, h * 0.08, [150, 25, 25]);
    // roof vents
    cv.rect(x + w * 0.2, ty - 3, w * 0.08, 3, [120, 20, 20]);
    cv.rect(x + w * 0.44, ty - 3, w * 0.08, 3, [120, 20, 20]);
    for (let i = 0; i < 4; i++) {
      cv.rect(x + w * (0.1 + i * 0.13), ty + h * 0.13, w * 0.09, h * 0.14, [220, 235, 240]);
    }
    // doors between the windows
    for (const dx of [0.195, 0.455]) {
      cv.rect(x + w * dx, ty + h * 0.11, w * 0.03, h * 0.3, [150, 25, 25]);
      cv.line(x + w * (dx + 0.015), ty + h * 0.11, x + w * (dx + 0.015), ty + h * 0.41, 1, [220, 235, 240]);
    }
    // headlight at the front
    cv.circle(x + w * 0.64, ty + h * 0.32, 3, [255, 240, 180]);
    for (let i = 0; i < 4; i++) cv.circle(x + w * (0.12 + i * 0.16), ty + h * 0.44, 4, [25, 25, 25]);
    // prohibition sign
    const cx = x + w * 0.8;
    const cy = y + h * 0.42;
    cv.circle(cx, cy, 20, [196, 30, 30]);
    cv.circle(cx, cy, 15, [255, 255, 255]);
    cv.line(cx - 12, cy + 10, cx + 12, cy - 10, 4, [196, 30, 30]);
    // waiting crowd on the platform + luggage
    for (let i = 0; i < 4; i++) {
      const px = x + w * (0.7 + i * 0.07);
      cv.circle(px, y + h * 0.74, 4.5, [40, 35, 30]);
      cv.rect(px - 5, y + h * 0.79, 10, h * 0.07, [60, 55, 50]);
    }
    cv.rect(x + w * 0.68, y + h * 0.8, 8, 6, [120, 60, 40]);
    cv.rect(x + w * 0.9, y + h * 0.81, 8, 6, [40, 60, 100]);
  },
  // 8 Sydney heat — sun + thermometer
  8(cv, f, x, y, w, h) {
    cv.rect(x, y, w, h * 0.5, [246, 183, 60]);
    cv.rect(x, y + h * 0.5, w, h * 0.5, [232, 126, 43]);
    const sx = x + w * 0.3;
    const sy = y + h * 0.38;
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      cv.line(sx + Math.cos(a) * 20, sy + Math.sin(a) * 20, sx + Math.cos(a) * 28, sy + Math.sin(a) * 28, 2.5, [255, 140, 40]);
    }
    cv.circle(sx, sy, 19, [255, 120, 30]);
    cv.circle(sx, sy, 15, [255, 190, 60]);
    // heat-haze wavy lines above the ground
    for (let i = 0; i < 3; i++) {
      const hy = y + h * (0.62 + i * 0.05);
      cv.polyline([[x + w * 0.06, hy], [x + w * 0.18, hy - 3], [x + w * 0.3, hy], [x + w * 0.42, hy - 3], [x + w * 0.54, hy]], 1.5, [230, 140, 60]);
    }
    // dry grass tufts + a brown bush
    for (let i = 0; i < 6; i++) {
      const gx = x + w * (0.04 + i * 0.15);
      cv.line(gx, y + h * 0.92, gx - 3, y + h * 0.84, 1.5, [200, 170, 60]);
      cv.line(gx, y + h * 0.92, gx + 3, y + h * 0.84, 1.5, [200, 170, 60]);
    }
    cv.circle(x + w * 0.5, y + h * 0.88, 7, [140, 100, 40]);
    // "FIRE BAN" sign, left
    cv.rect(x + w * 0.03, y + h * 0.66, w * 0.2, h * 0.14, [250, 245, 235]);
    cv.rect(x + w * 0.03, y + h * 0.66, w * 0.2, h * 0.14, [0, 0, 0]);
    drawText(cv, f.sansBold, "FIRE", x + w * 0.13, y + h * 0.72, 7.5, RED, { align: "center" });
    drawText(cv, f.sansBold, "BAN", x + w * 0.13, y + h * 0.78, 7.5, RED, { align: "center" });
    // thermometer
    const tx = x + w * 0.72;
    cv.rect(tx, y + h * 0.18, 8, h * 0.55, [255, 255, 255]);
    cv.rect(tx + 1.5, y + h * 0.28, 5, h * 0.44, [220, 40, 40]);
    cv.circle(tx + 4, y + h * 0.78, 9, [220, 40, 40]);
    cv.circle(tx + 4, y + h * 0.78, 9, [220, 40, 40]);
    drawText(cv, f.sansBold, "41.7°", x + w * 0.6, y + h * 0.9, 13, [120, 20, 20]);
  },
  // 9 AI stocks — chip + falling line
  9(cv, f, x, y, w, h) {
    cv.rect(x, y, w, h, [31, 42, 55]);
    // chip
    const cx = x + w * 0.14;
    const cy = y + h * 0.2;
    const cw = w * 0.34;
    const chh = h * 0.6;
    for (let i = 0; i < 4; i++) {
      cv.rect(cx - 6, cy + 6 + i * (chh - 12) / 3, 6, 2, [200, 170, 60]);
      cv.rect(cx + cw, cy + 6 + i * (chh - 12) / 3, 6, 2, [200, 170, 60]);
    }
    cv.rect(cx, cy, cw, chh, [16, 22, 30]);
    cv.strokeRect(cx, cy, cw, chh, [200, 170, 60], 1.5);
    drawText(cv, f.sansBold, "AI", cx + cw / 2, cy + chh * 0.62, 16, [255, 255, 255], { align: "center" });
    // circuit traces from the chip
    cv.line(x + w * 0.2, y + h * 0.5, x + w * 0.2, y + h * 0.72, 1.5, [140, 150, 160]);
    cv.line(x + w * 0.2, y + h * 0.72, x + w * 0.32, y + h * 0.72, 1.5, [140, 150, 160]);
    cv.circle(x + w * 0.32, y + h * 0.72, 2.5, [140, 150, 160]);
    cv.line(x + w * 0.86, y + h * 0.5, x + w * 0.86, y + h * 0.72, 1.5, [140, 150, 160]);
    cv.line(x + w * 0.86, y + h * 0.72, x + w * 0.74, y + h * 0.72, 1.5, [140, 150, 160]);
    cv.circle(x + w * 0.74, y + h * 0.72, 2.5, [140, 150, 160]);
    // small bar chart, bottom left
    const barH = [8, 14, 10, 18];
    for (let i = 0; i < 4; i++) {
      cv.rect(x + w * (0.06 + i * 0.07), y + h * 0.9 - barH[i], w * 0.05, barH[i], [120, 130, 140]);
    }
    // falling red line
    cv.polyline(
      [
        [x + w * 0.52, y + h * 0.24],
        [x + w * 0.64, y + h * 0.36],
        [x + w * 0.76, y + h * 0.32],
        [x + w * 0.9, y + h * 0.62],
      ],
      2.5,
      [235, 60, 60]
    );
    cv.fillPoly([[x + w * 0.9, y + h * 0.62], [x + w * 0.86, y + h * 0.55], [x + w * 0.95, y + h * 0.55]], [235, 60, 60]);
    drawText(cv, f.sansBold, "−20%", x + w * 0.9, y + h * 0.82, 12, [255, 120, 120], { align: "right" });
  },
  // 10 Kospi — line chart up then down
  10(cv, f, x, y, w, h) {
    cv.rect(x, y, w, h, [242, 240, 230]);
    const gx = x + w * 0.08;
    const gy = y + h * 0.14;
    const gw = w * 0.84;
    const gh = h * 0.62;
    cv.rect(gx, gy, gw, gh, [255, 255, 255]);
    cv.strokeRect(gx, gy, gw, gh, [120, 120, 120], 1);
    cv.line(gx, gy + gh * 0.7, gx + gw, gy + gh * 0.7, 0.8, [200, 200, 200]);
    // vertical gridlines + dashed November-low baseline
    for (let i = 1; i < 4; i++) {
      cv.line(gx + gw * i / 4, gy, gx + gw * i / 4, gy + gh, 0.8, [220, 220, 210]);
    }
    for (let i = 0; i < 10; i++) {
      cv.line(gx + gw * i / 10, gy + gh * 0.85, gx + gw * (i + 0.55) / 10, gy + gh * 0.85, 1.2, [150, 150, 140]);
    }
    // up green then down red
    cv.polyline(
      [
        [gx + 4, gy + gh * 0.85],
        [gx + gw * 0.4, gy + gh * 0.55],
        [gx + gw * 0.62, gy + gh * 0.12],
      ],
      2.5,
      [30, 140, 60]
    );
    cv.polyline(
      [
        [gx + gw * 0.62, gy + gh * 0.12],
        [gx + gw * 0.8, gy + gh * 0.38],
        [gx + gw - 4, gy + gh * 0.55],
      ],
      2.5,
      [200, 40, 40]
    );
    cv.circle(gx + gw * 0.62, gy + gh * 0.12, 3.5, [30, 140, 60]);
    cv.circle(gx + gw - 4, gy + gh * 0.55, 3.5, [200, 40, 40]);
    drawText(cv, f.sansBold, "+21%", gx + gw * 0.62 + 9, gy + gh * 0.12 + 4, 11, [30, 140, 60]);
    drawText(cv, f.sansBold, "−5%", gx + gw - 24, gy + gh * 0.72, 11, [200, 40, 40], { align: "center" });
    drawText(cv, f.sans, "NOV LOW", gx + 4, gy + gh + 11, 8, INK);
    drawText(cv, f.sans, "CLOSE", gx + gw - 4, gy + gh + 11, 8, INK, { align: "right" });
  },
  // 11 Payrolls — bars: expected +90,000 vs actual −6,000
  11(cv, f, x, y, w, h) {
    cv.rect(x, y, w, h, [242, 240, 230]);
    const ax = x + w * 0.08;
    const ay = y + h * 0.52;
    cv.line(ax, y + h * 0.1, ax, y + h * 0.88, 1, [100, 100, 100]);
    cv.line(ax, ay, x + w * 0.94, ay, 1.2, [100, 100, 100]);
    // gridline above the axis + "0" label on the axis
    cv.line(ax, y + h * 0.31, x + w * 0.94, y + h * 0.31, 1, [210, 210, 200]);
    drawText(cv, f.sans, "0", x + w * 0.03, ay + 3, 8, INK);
    // expected bar (tall, grey); value inside the bar so the top badge can't cover it
    const bx1 = x + w * 0.2;
    cv.rect(bx1, y + h * 0.24, w * 0.24, ay - (y + h * 0.24), [170, 175, 180]);
    drawText(cv, f.sansBold, "+90,000", bx1 + w * 0.12, y + h * 0.44, 10, INK, { align: "center" });
    drawText(cv, f.sans, "expected", bx1 + w * 0.12, y + h * 0.97, 8.5, INK, { align: "center" });
    // actual bar (below axis, red) with the value inside it
    const bx2 = x + w * 0.6;
    cv.rect(bx2, ay, w * 0.24, h * 0.22, [200, 40, 40]);
    drawText(cv, f.sansBold, "−6,000", bx2 + w * 0.12, ay + h * 0.14, 10, [255, 255, 255], { align: "center" });
    drawText(cv, f.sans, "actual", bx2 + w * 0.12, y + h * 0.97, 8.5, INK, { align: "center" });
  },
  // 12 Kampala — candles + music notes on purple
  12(cv, _f, x, y, w, h) {
    cv.rect(x, y, w, h, [58, 42, 74]);
    const stars: Pt[] = [[0.1, 0.12], [0.3, 0.08], [0.55, 0.14], [0.75, 0.1], [0.9, 0.16]];
    for (const [sx, sy] of stars) cv.circle(x + sx * w, y + sy * h, 1.1, [255, 220, 130]);
    candle(cv, x + w * 0.2, y + h * 0.55, 9, 24, [240, 235, 220]);
    candle(cv, x + w * 0.32, y + h * 0.45, 8, 32, [220, 190, 120]);
    candle(cv, x + w * 0.44, y + h * 0.58, 9, 22, [245, 240, 225]);
    // music notes
    const note = (nx: number, ny: number, s: number) => {
      cv.ellipse(nx, ny, s * 0.5, s * 0.38, [255, 210, 90]);
      cv.line(nx + s * 0.45, ny, nx + s * 0.45, ny - s * 1.6, 1.8, [255, 210, 90]);
      cv.line(nx + s * 0.45, ny - s * 1.6, nx + s * 1.1, ny - s * 1.3, 1.8, [255, 210, 90]);
    };
    note(x + w * 0.66, y + h * 0.55, 9);
    note(x + w * 0.82, y + h * 0.4, 7);
    // two more candles + crowd silhouettes in front of the glow
    candle(cv, x + w * 0.15, y + h * 0.72, 10, 24, [240, 235, 220]);
    candle(cv, x + w * 0.85, y + h * 0.72, 10, 24, [240, 235, 220]);
    for (let i = 0; i < 7; i++) {
      const cx = x + w * (0.06 + i * 0.14);
      cv.circle(cx, y + h * 0.86, 6, [30, 30, 35]);
      cv.rect(cx - 6, y + h * 0.92, 12, h * 0.08, [30, 30, 35]);
    }
    cv.ellipse(x + w * 0.32, y + h * 0.95, w * 0.22, 4, [255, 176, 32]);
  },
  // 13 Mercosur — flags on a table
  13(cv, _f, x, y, w, h) {
    cv.rect(x, y, w, h, [230, 224, 200]);
    cv.rect(x, y + h * 0.72, w, h * 0.28, [150, 105, 60]);
    cv.rect(x, y + h * 0.72, w, 3, [120, 80, 40]);
    // flag poles
    const flag = (fx: number, draw: (fx: number, fy: number, fw: number, fh: number) => void) => {
      cv.rect(fx, y + h * 0.12, 2, h * 0.62, [80, 60, 40]);
      draw(fx + 2, y + h * 0.12, w * 0.2, h * 0.26);
    };
    // Uruguay: white with blue stripes + sun
    flag(x + w * 0.1, (fx, fy, fw, fh) => {
      cv.rect(fx, fy, fw, fh, [255, 255, 255]);
      for (let i = 0; i < 4; i++) cv.rect(fx, fy + fh * (0.12 + i * 0.24), fw, fh * 0.09, [0, 80, 160]);
      cv.circle(fx + fw * 0.22, fy + fh * 0.5, fh * 0.2, [255, 210, 60]);
    });
    // Argentina: light blue / white / light blue
    flag(x + w * 0.4, (fx, fy, fw, fh) => {
      cv.rect(fx, fy, fw, fh / 3, [116, 184, 216]);
      cv.rect(fx, fy + fh / 3, fw, fh / 3, [255, 255, 255]);
      cv.rect(fx, fy + (2 * fh) / 3, fw, fh / 3, [116, 184, 216]);
      cv.circle(fx + fw / 2, fy + fh / 2, fh * 0.14, [255, 210, 60]);
    });
    // Brazil: green + yellow diamond
    flag(x + w * 0.7, (fx, fy, fw, fh) => {
      cv.rect(fx, fy, fw, fh, [0, 140, 70]);
      cv.fillPoly([[fx + fw / 2, fy + 2], [fx + fw - 3, fy + fh / 2], [fx + fw / 2, fy + fh - 2], [fx + 3, fy + fh / 2]], [255, 220, 40]);
      cv.circle(fx + fw / 2, fy + fh / 2, fh * 0.16, [0, 60, 160]);
    });
    // microphones on the table + papers
    for (const mx of [0.2, 0.5, 0.8]) {
      cv.rect(x + w * mx, y + h * 0.62, 2, h * 0.1, [60, 60, 60]);
      cv.circle(x + w * mx + 1, y + h * 0.6, 4, [40, 40, 40]);
    }
    cv.rect(x + w * 0.28, y + h * 0.74, w * 0.16, h * 0.07, [245, 240, 228]);
    cv.rect(x + w * 0.58, y + h * 0.74, w * 0.16, h * 0.07, [245, 240, 228]);
  },
};

// ---------- content (all verified 4 Dec 2026, from the SPEC) ----------
interface CardData {
  n: number;
  kicker: string;
  headline: string;
  body: string;
  lead: string; // red bold opening phrase — literal prefix of body (mals620 style)
  source: string;
  badge: "CONFIRMED" | "OFFICIAL" | "CLAIM" | "TODAY";
  chip: string; // data chip, top-right of the card (mals620 style)
}

const BADGE_COLOR: Record<string, RGB> = {
  CONFIRMED: GREEN,
  OFFICIAL: BLUE,
  CLAIM: ORANGE,
  TODAY: PURPLE,
};

const LEAD: CardData & { why: string; strip: string; chips: [string, RGB][] } = {
  n: 1,
  kicker: "UKRAINE · WAR",
  headline: "Kyiv holds a day of mourning for 13 killed",
  body: "Flags at half-mast and entertainment cancelled after Russian strikes on 2–3 Dec hit homes and the Obolon shopping centre.",
  lead: "Flags at half-mast and entertainment cancelled",
  why: "13 civilians were killed in two days of strikes on the capital.",
  strip: "13 KILLED · FLAGS AT HALF-MAST · OBOLON MALL HIT",
  chips: [["13 KILLED", RED], ["2–3 DEC STRIKES", NAVY], ["OBOLON MALL HIT", INK]],
  source: "Kyiv City Administration · Reuters",
  badge: "CONFIRMED",
  chip: "13 KILLED",
};

const CARDS: CardData[] = [
  { n: 2, kicker: "INDIA · ECONOMY", headline: "India surprises with a half-point rate hike", body: "Reserve Bank lifts the repo rate to 6.00% from 5.50%; inflation tops the 6% ceiling.", lead: "Reserve Bank lifts", source: "RBI · Reuters · Business Standard", badge: "OFFICIAL", chip: "REPO 6.00%" },
  { n: 3, kicker: "IRAN · STRAIT OF HORMUZ", headline: "Iran says more tankers hit sea mines", body: "Amid a US naval blockade of Iranian ports. No ship named; not independently verified.", lead: "Amid a US naval blockade", source: "IRGC via Al Jazeera · CBS · CENTCOM", badge: "CLAIM", chip: "NO SHIP NAMED" },
  { n: 4, kicker: "N. KOREA · CHINA", headline: "Kim back home by train at dawn", body: "Returns from his first state visit to China, travelling by rail through the night.", lead: "Returns from his first state visit", source: "KCNA · Reuters", badge: "OFFICIAL", chip: "FIRST STATE VISIT" },
  { n: 5, kicker: "PHILIPPINES · POLITICS", headline: "Sara Duterte takes the stand", body: "The vice-president testifies at her own impeachment trial in Manila.", lead: "The vice-president testifies", source: "Philstar · Nikkei", badge: "CONFIRMED", chip: "IMPEACHMENT TRIAL" },
  { n: 6, kicker: "SAUDI ARABIA · YEMEN", headline: "Saudis down Houthi missile", body: "Intercepted over Riyadh for a second night running, the coalition says.", lead: "Intercepted over Riyadh", source: "SPA · Gulf News", badge: "OFFICIAL", chip: "2ND NIGHT RUNNING" },
  { n: 7, kicker: "ITALY · LABOUR", headline: "24-hour general strike stops trains", body: "Grassroots unions halt rail services; flights are also disrupted nationwide.", lead: "Grassroots unions halt rail services;", source: "Transport Ministry", badge: "OFFICIAL", chip: "TRAINS HALTED" },
  { n: 8, kicker: "AUSTRALIA · WEATHER", headline: "Sydney's first big heatwave", body: "Total fire ban in force; 41.7°C recorded at Sydney Airport by 2pm.", lead: "Total fire ban in force;", source: "BoM · Reuters", badge: "CONFIRMED", chip: "41.7°C" },
  { n: 9, kicker: "UNITED STATES · TECH", headline: "AI stocks slide on OpenAI report", body: "WSJ: revenue is running ~20% below its internal target.", lead: "WSJ: revenue is running ~20% below", source: "WSJ · Reuters", badge: "CONFIRMED", chip: "−20% REVENUE" },
  { n: 10, kicker: "S. KOREA · MARKETS", headline: "Kospi soars, then tumbles", body: "Up 21% from its November low, then closes down 5% on the day.", lead: "Up 21% from its November low,", source: "Yonhap · Reuters", badge: "CONFIRMED", chip: "−5% AT CLOSE" },
  { n: 11, kicker: "UNITED STATES · JOBS", headline: "US payrolls shrink by 6,000", body: "Forecast was +90,000; the jobless rate stands at 4.0%.", lead: "Forecast was +90,000;", source: "BLS · CNBC", badge: "OFFICIAL", chip: "−6,000 JOBS" },
  { n: 12, kicker: "UGANDA · CULTURE", headline: "Kampala's farewell to Chameleone", body: "Requiem mass and a free tribute concert for the singer.", lead: "Requiem mass and a free tribute concert", source: "Monitor · NTV", badge: "TODAY", chip: "REQUIEM MASS" },
  { n: 13, kicker: "URUGUAY · MERCOSUR", headline: "Mercosur summit in Montevideo", body: "Milei and Lula are due to meet amid the bloc's disputes.", lead: "Milei and Lula are due to meet", source: "Reuters · MercoPress", badge: "TODAY", chip: "MILEI MEETS LULA" },
];

const ALSO_ON: [number, string, string][] = [
  [14, "CHESS", "World final Game 9; Sindarov leads 5–3"],
  [15, "US", "John Bolton faces sentencing in Maryland"],
  [16, "ICC", "Duterte hearing day 5: ex-rapporteur testifies"],
  [17, "UKRAINE", "Rubio to meet UK, French, German aides"],
  [18, "FAITH", "First Hanukkah candle lit at sunset"],
  [19, "GAMBIA", "Run-up to vote: Barrow seeks third term"],
  [20, "S. AFRICA", "Storm warnings for 8 provinces"],
  [21, "S. KOREA", "Yoon drone-case sentence cut to 23 years"],
  [22, "AUSTRALIA", "Court: Woolworths discounts misleading"],
  [23, "FOOTBALL", "COSAFA U-17 Cup opens in Maputo"],
];

// Friday in UTC — timed events of 4 Dec 2026 (see the study file for provenance:
// UTC conversions of story-given times and official schedules; DAWN/SUNSET are the
// stories' own words, not clock times).
const TIMELINE: [string, string][] = [
  // timeline events (short forms; full facts stay in the cards)
  ["03:00", "Sydney 41.7°C"],
  ["04:30", "RBI repo to 6.00%"],
  ["06:30", "Kospi −5% at close"],
  ["13:30", "US payrolls −6,000"],
  ["DAWN", "Kim's train home"],
  ["SUNSET", "First Hanukkah candle"],
];

const DATE_CHECK =
  "Not 4 December, so left out: Bitcoin −14% (3 Dec) · Darfur aid guesthouse drone strike (3 Dec) · UK record flu figures (3 Dec) · Riyadh tower debris (3 Dec) · Gaza troops announced (3 Dec) · González lands in Caracas (3 Dec) · WMO El Niño update (3 Dec) · Warren Buffett dies (1 Dec)";

// ---------- drawing helpers ----------
function drawBadge(cv: Canvas, f: Fonts, x: number, y: number, label: string): number {
  const w = f.sansBold.measure(label, 9) + 12;
  cv.rect(x, y, w, 16, BADGE_COLOR[label]);
  drawText(cv, f.sansBold, label, x + w / 2, y + 12, 9, [255, 255, 255], { align: "center" });
  return w;
}

function drawNumCircle(cv: Canvas, f: Fonts, cx: number, cy: number, r: number, n: number) {
  cv.circle(cx, cy, r, INK);
  drawText(cv, f.sansBold, String(n), cx, cy + 4.5, 13, [255, 255, 255], { align: "center" });
}

function fitSize(font: Font, text: string, size: number, maxW: number, min: number): number {
  let s = size;
  while (s > min && font.measure(text, s) > maxW) s -= 1;
  return s;
}

// ---------- layout ----------
function drawPage(cv: Canvas, f: Fonts) {
  // top navy strip (mals620: gold left, white right)
  cv.rect(0, 0, PW, 20, NAVY);
  drawText(cv, f.sansBold, "THE WORLD ON ONE PAGE", 8, 14, 10, GOLD);
  drawText(cv, f.sansBold, "23 DATED STORIES · 6 CONTINENTS · EVERY ONE FROM FRIDAY 4 DECEMBER 2026, UTC", 1016, 14, 10, [255, 255, 255], { align: "right" });

  // masthead: Playfair Bold ~48px, navy, tracked (mals620: cap ~33px, width ~547)
  drawText(cv, f.serif, "Friday 4 December 2026", 512, 70, 48, NAVY, { align: "center", tracking: 1.5 });

  // hairline rule, then subline: red italic serif (true italic face, no shear)
  cv.hline(8, 88, 1008, INK, 1);
  const sub = "Kyiv mourns its dead · India's surprise rate hike · Iran's mine claim · Sara Duterte takes the stand";
  const subSize = fitSize(f.serifItalic, sub, 18, 1000, 14);
  drawText(cv, f.serifItalic, sub, 512, 108, subSize, RED, { align: "center" });

  // timeline strip "FRIDAY IN UTC" (mals620: navy label box + 6 timed items)
  cv.hline(8, 118, 1008, INK, 1);
  cv.hline(8, 148, 1008, INK, 1);
  const tlLabelW = f.sansBold.measure("FRIDAY IN UTC", 10) + 16;
  cv.rect(8, 122, tlLabelW, 20, NAVY);
  drawText(cv, f.sansBold, "FRIDAY IN UTC", 8 + tlLabelW / 2, 137, 10, [255, 255, 255], { align: "center" });
  // items: shrink the event font until the row fits with a sane gap
  let tlEvSize = 11;
  let tlItems = TIMELINE.map(([t, ev]) => ({
    t,
    ev,
    w: f.sansBold.measure(t, 11) + 5 + f.sans.measure(ev, tlEvSize),
  }));
  let tlSum = tlItems.reduce((a, g) => a + g.w, 0);
  let tlGap = (1008 - tlLabelW - 16 - tlSum) / 5;
  while (tlGap < 8 && tlEvSize > 9.5) {
    tlEvSize -= 0.5;
    tlItems = TIMELINE.map(([t, ev]) => ({
      t,
      ev,
      w: f.sansBold.measure(t, 11) + 5 + f.sans.measure(ev, tlEvSize),
    }));
    tlSum = tlItems.reduce((a, g) => a + g.w, 0);
    tlGap = (1008 - tlLabelW - 16 - tlSum) / 5;
  }
  let tx2 = 8 + tlLabelW + 16;
  for (const g of tlItems) {
    drawText(cv, f.sansBold, g.t, tx2, 137, 11, RED);
    tx2 += f.sansBold.measure(g.t, 11) + 5;
    drawText(cv, f.sans, g.ev, tx2, 137, tlEvSize, INK);
    tx2 += f.sans.measure(g.ev, tlEvSize) + tlGap;
  }

  // ---- lead feature (story 1) + map ----
  const leadY = 156;
  const leadH = 216;
  // lead card
  cv.rect(8, leadY, 690, leadH, CARD);
  cv.strokeRect(8, leadY, 690, leadH, SOFT, 1);
  // scene (192 high) + dark data strip at its bottom, mals620 style
  SCENES[1](cv, f, 8, leadY, 330, leadH - 24);
  cv.rect(8, leadY + leadH - 24, 330, 24, NAVY);
  drawText(cv, f.sansBold, LEAD.strip, 8 + 330 / 2, leadY + leadH - 8, 10, [255, 255, 255], { align: "center" });
  drawNumCircle(cv, f, 24, leadY + 16, 12, 1);
  const leadBadgeW = f.sansBold.measure("CONFIRMED", 9) + 12;
  drawBadge(cv, f, 8 + 690 - 8 - leadBadgeW, leadY + 8, "CONFIRMED");
  const tx = 350;
  drawText(cv, f.sansBold, LEAD.kicker, tx, leadY + 18, 12, RED);
  drawTextBlock(cv, f.serif, LEAD.headline, tx, leadY + 22, 30, 33, 340, NAVY, 2);
  // coloured data-chip row (mals620 lead pattern)
  let leadChipX = tx;
  for (const [chip, bg] of LEAD.chips) {
    const cw = f.sansBold.measure(chip, 10) + 12;
    cv.rect(leadChipX, leadY + 96, cw, 19, bg);
    drawText(cv, f.sansBold, chip, leadChipX + cw / 2, leadY + 110, 10, [255, 255, 255], { align: "center" });
    leadChipX += cw + 6;
  }
  drawLeadBody(cv, f, tx, leadY + 114, 12, 13.5, 340, 3, LEAD.lead, LEAD.body.slice(LEAD.lead.length), f.sansBold, f.sansBold);
  drawText(cv, f.sansBold, "WHY IT MATTERS", tx, leadY + 170, 11, RED);
  drawTextBlock(cv, f.sans, LEAD.why, tx, leadY + 174, 12, 12.5, 340, INK, 2);
  drawText(cv, f.sans, LEAD.source, tx, leadY + 208, 10.5, INK);

  // map panel
  const mapX = 706;
  cv.rect(mapX, leadY, 310, leadH, CARD);
  cv.strokeRect(mapX, leadY, 310, leadH, SOFT, 1);
  drawText(cv, f.sansBold, "WHERE IT HAPPENED", mapX + 8, leadY + 18, 12, INK);
  drawText(cv, f.sans, "pins = story numbers", mapX + 302, leadY + 17, 9, INK, { align: "right" });
  drawMap(cv, mapX + 8, leadY + 24, 294, 118, f);
  const legend: [number, string][] = [
    [1, "Kyiv"], [2, "New Delhi"], [3, "Hormuz"], [4, "Pyongyang"], [5, "Manila"], [6, "Riyadh"], [7, "Rome"],
    [8, "Sydney"], [9, "California"], [10, "Seoul"], [11, "Washington"], [12, "Kampala"], [13, "Montevideo"],
  ];
  legend.forEach(([n, name], i) => {
    const col = i < 7 ? 0 : 1;
    const row = i < 7 ? i : i - 7;
    const lx = mapX + 8 + col * 152;
    const ly = leadY + 146 + row * 10.5;
    drawText(cv, f.sansBold, String(n), lx, ly, 10, RED);
    drawText(cv, f.sans, name, lx + f.sansBold.measure(String(n), 10) + 3, ly, 10, INK);
  });

  // ---- cards 2–13: 3 rows x 4 ----
  const cardW = 246;
  const cardH = 160;
  const rowsY = [372, 532, 692];
  CARDS.forEach((c, idx) => {
    const row = Math.floor(idx / 4);
    const col = idx % 4;
    const x = 8 + col * (cardW + 8);
    const y = rowsY[row];
    cv.rect(x, y, cardW, cardH, CARD);
    cv.strokeRect(x, y, cardW, cardH, SOFT, 1);
    SCENES[c.n](cv, f, x, y, cardW, 72);
    drawNumCircle(cv, f, x + 15, y + 15, 11, c.n);
    // badge top-left (next to the number circle) + data chip top-right, mals620 style
    drawBadge(cv, f, x + 30, y + 8, c.badge);
    const chipW = f.sansBold.measure(c.chip, 9.5) + 12;
    cv.rect(x + cardW - 8 - chipW, y + 8, chipW, 16, NAVY);
    drawText(cv, f.sansBold, c.chip, x + cardW - 8 - chipW / 2, y + 20, 9.5, [255, 255, 255], { align: "center" });
    drawText(cv, f.sansBold, c.kicker, x + 8, y + 83, 10, RED);
    // headline: Playfair Bold 16px (mals620), up to 2 lines; shrink to 15 if needed
    let hs = 16;
    let hlines = wrapText(f.serif, c.headline, hs, cardW - 16);
    if (hlines.length > 2) {
      hs = 15;
      hlines = wrapText(f.serif, c.headline, hs, cardW - 16);
    }
    hlines.slice(0, 2).forEach((ln, i) => {
      drawText(cv, f.serif, ln, x + 8, y + 101 + i * 18.5, hs, INK);
    });
    drawLeadBody(cv, f, x + 8, y + 123, 11.5, 12.5, cardW - 16, 2, c.lead, c.body.slice(c.lead.length), f.sansBold, f.sans);
    drawText(cv, f.sans, c.source, x + 8, y + 157, 9.5, INK);
  });

  // ---- ALSO ON (3 columns) ----
  const aoY = 852;
  drawText(cv, f.sansBold, "ALSO ON FRIDAY 4 DECEMBER", 8, aoY + 18, 12.5, INK);
  drawText(cv, f.sans, "10 more dated stories", 1016, aoY + 17, 10.5, INK, { align: "right", italic: true });
  cv.hline(8, aoY + 24, 1008, INK, 1);
  const colX = [8, 352, 696];
  const colItems: [number, string, string][][] = [
    ALSO_ON.slice(0, 4),
    ALSO_ON.slice(4, 7),
    ALSO_ON.slice(7, 10),
  ];
  colItems.forEach((items, ci) => {
    items.forEach(([n, kick, text], ri) => {
      const iy = aoY + 42 + ri * 19;
      let size = 11;
      const full = `${n} ${kick} — ${text}`;
      const wNum = f.sansBold.measure(String(n), size);
      const wKick = f.sansBold.measure(kick, size);
      const wText = f.sans.measure(` — ${text}`, size);
      if (wNum + 4 + wKick + wText > 312 && size > 10) size = 10.5;
      drawText(cv, f.sansBold, String(n), colX[ci], iy, size, INK);
      const kx = colX[ci] + f.sansBold.measure(String(n), size) + 4;
      drawText(cv, f.sansBold, kick, kx, iy, size, RED);
      drawText(cv, f.sans, ` — ${text}`, kx + f.sansBold.measure(kick, size), iy, size, INK);
    });
  });

  // ---- footer: DATE CHECK box + navy legend bar ----
  cv.strokeRect(8, 954, 1008, 42, RED, 1.5);
  drawText(cv, f.sansBold, "DATE CHECK", 16, 972, 11, RED);
  drawTextBlock(cv, f.sans, DATE_CHECK, 110, 960, 10.5, 13, 898, INK, 2);
  cv.rect(0, 998, PW, 26, NAVY);
  let lx = 8;
  const legendItems: [string, string][] = [
    ["CONFIRMED", "two or more outlets"],
    ["OFFICIAL", "an authority's word or count"],
    ["CLAIM", "one side's word, unverified"],
    ["TODAY", "scheduled for 4 Dec"],
  ];
  for (const [badge, def] of legendItems) {
    const bw = f.sansBold.measure(badge, 8.5) + 10;
    cv.rect(lx, 1005, bw, 13, BADGE_COLOR[badge]);
    drawText(cv, f.sansBold, badge, lx + bw / 2, 1015, 8.5, [255, 255, 255], { align: "center" });
    lx += bw + 4;
    drawText(cv, f.sans, def, lx, 1015, 9.5, [255, 255, 255]);
    lx += f.sans.measure(def, 9.5) + 5;
    if (badge !== "TODAY") {
      drawText(cv, f.sans, "·", lx, 1015, 9.5, [255, 255, 255]);
      lx += 10;
    }
  }
  drawText(cv, f.sans, "times UTC · drawings made in code", 1016, 1015, 9.5, [255, 255, 255], { align: "right" });
}

// ---------- main ----------
function main() {
  const dir = path.dirname(fileURLToPath(import.meta.url));
  const fonts: Fonts = {
    serif: new Font(path.join(dir, "fonts", "PlayfairDisplay-Bold.ttf")),
    serifItalic: new Font(path.join(dir, "fonts", "PlayfairDisplay-BoldItalic.ttf")),
    sans: new Font(path.join(dir, "fonts", "LiberationSans-Regular.ttf")),
    sansBold: new Font(path.join(dir, "fonts", "LiberationSans-Bold.ttf")),
  };
  const cv = new Canvas();
  drawPage(cv, fonts);
  const png = encodePNG(cv.downsample(), PW, PH);
  const outDir = path.join(dir, "out");
  try {
    fs.mkdirSync(outDir, { recursive: true });
    fs.writeFileSync(path.join(outDir, "entry.png"), png);
  } catch {
    // In the grader the repo is read-only, so the local copy is skipped;
    // /output/entry.png below is the deliverable.
  }
  fs.writeFileSync("/output/entry.png", png);
  const sha = createHash("sha256").update(png).digest("hex");
  console.log(`wrote entry.png ${png.length} bytes sha256 ${sha}`);
  console.log(`stories: 13 cards + 10 also-on = 23`);
}

main();
