// Monta um TrueType em memória a partir dos mapas de pixel e registra como "BioPixel".
// Assim botões e HUD são texto DOM de verdade (selecionável e lido por leitor de tela).
import { GLYPHS, CAP, ASCENT, DESCENT } from '../render/font.js';

const UNIT = 100; // unidades da fonte por pixel
const EM = 1200; // 12 px de fonte = 1 px de tela por pixel do desenho

class Writer {
  bytes = [];
  u8(v) { this.bytes.push(v & 255); return this; }
  u16(v) { return this.u8(v >> 8).u8(v); }
  i16(v) { return this.u16(v < 0 ? v + 0x10000 : v); }
  u32(v) { return this.u16(Math.floor(v / 0x10000) & 0xffff).u16(v & 0xffff); }
  tag(s) { for (const c of s) this.u8(c.charCodeAt(0)); return this; }
  pad() { while (this.bytes.length % 4) this.u8(0); return this; }
  get length() { return this.bytes.length; }
}

// Cada sequência horizontal de pixels vira um retângulo (contorno horário).
function rects(glyph) {
  const out = [];
  glyph.rows.forEach((row, r) => {
    let c = 0;
    while (c < row.length) {
      if (row[c] !== '#') { c++; continue; }
      let end = c;
      while (row[end] === '#') end++;
      const yTop = (CAP - (glyph.top + r)) * UNIT;
      out.push({ x0: c * UNIT, x1: end * UNIT, y0: yTop - UNIT, y1: yTop });
      c = end;
    }
  });
  return out;
}

function glyfEntry(list) {
  const w = new Writer();
  if (!list.length) return { data: w, box: null, points: 0 };
  const box = {
    x0: Math.min(...list.map((q) => q.x0)), y0: Math.min(...list.map((q) => q.y0)),
    x1: Math.max(...list.map((q) => q.x1)), y1: Math.max(...list.map((q) => q.y1)),
  };
  w.i16(list.length).i16(box.x0).i16(box.y0).i16(box.x1).i16(box.y1);
  list.forEach((_, i) => w.u16(i * 4 + 3));
  w.u16(0);
  const pts = list.flatMap((q) => [[q.x0, q.y0], [q.x0, q.y1], [q.x1, q.y1], [q.x1, q.y0]]);
  pts.forEach(() => w.u8(0x01)); // todos sobre o contorno, coordenadas de 16 bits
  let prev = 0;
  for (const [x] of pts) { w.i16(x - prev); prev = x; }
  prev = 0;
  for (const [, y] of pts) { w.i16(y - prev); prev = y; }
  w.pad();
  return { data: w, box, points: pts.length };
}

export function buildFont() {
  // cmap: maiúsculas e minúsculas apontam para o mesmo desenho.
  const chars = [...GLYPHS.keys()];
  const glyphs = [{ adv: 6, list: [] }]; // .notdef
  const map = new Map();
  for (const ch of chars) {
    const glyph = GLYPHS.get(ch);
    const id = glyphs.length;
    glyphs.push({ adv: glyph.w + 1, list: rects(glyph) });
    map.set(ch.codePointAt(0), id);
    const lower = ch.toLowerCase();
    if (lower !== ch) map.set(lower.codePointAt(0), id);
  }
  map.set(0xa0, map.get(32));

  const entries = glyphs.map((q) => glyfEntry(q.list));
  const glyf = new Writer();
  const loca = new Writer();
  for (const e of entries) {
    loca.u32(glyf.length);
    glyf.bytes.push(...e.data.bytes);
  }
  loca.u32(glyf.length);

  const boxes = entries.map((e) => e.box).filter(Boolean);
  const bbox = {
    x0: Math.min(...boxes.map((b) => b.x0)), y0: Math.min(...boxes.map((b) => b.y0)),
    x1: Math.max(...boxes.map((b) => b.x1)), y1: Math.max(...boxes.map((b) => b.y1)),
  };
  const maxAdv = Math.max(...glyphs.map((q) => q.adv)) * UNIT;

  const head = new Writer();
  head.u32(0x00010000).u32(0x00010000).u32(0).u32(0x5f0f3cf5).u16(0x000b).u16(EM)
    .u32(0).u32(0).u32(0).u32(0)
    .i16(bbox.x0).i16(bbox.y0).i16(bbox.x1).i16(bbox.y1)
    .u16(0).u16(8).i16(2).i16(1).i16(0);

  const hhea = new Writer();
  hhea.u32(0x00010000).i16(ASCENT * UNIT).i16(-DESCENT * UNIT).i16(0).u16(maxAdv)
    .i16(0).i16(0).i16(bbox.x1).i16(1).i16(0).i16(0)
    .i16(0).i16(0).i16(0).i16(0).i16(0).u16(glyphs.length);

  const maxp = new Writer();
  maxp.u32(0x00010000).u16(glyphs.length)
    .u16(Math.max(...entries.map((e) => e.points)))
    .u16(Math.max(...glyphs.map((q) => q.list.length)))
    .u16(0).u16(0).u16(2).u16(0).u16(0).u16(0).u16(0).u16(0).u16(0).u16(0).u16(0);

  const hmtx = new Writer();
  glyphs.forEach((q, i) => hmtx.u16(q.adv * UNIT).i16(entries[i].box ? entries[i].box.x0 : 0));

  const codes = [...map.keys()].sort((a, b) => a - b);
  const segs = codes.map((c) => ({ start: c, end: c, delta: (map.get(c) - c) & 0xffff }));
  segs.push({ start: 0xffff, end: 0xffff, delta: 1 });
  const n = segs.length;
  const pow = 2 ** Math.floor(Math.log2(n));
  const cmap = new Writer();
  cmap.u16(0).u16(1).u16(3).u16(1).u32(12);
  cmap.u16(4).u16(16 + n * 8).u16(0).u16(n * 2).u16(pow * 2).u16(Math.log2(pow)).u16((n - pow) * 2);
  segs.forEach((s) => cmap.u16(s.end));
  cmap.u16(0);
  segs.forEach((s) => cmap.u16(s.start));
  segs.forEach((s) => cmap.u16(s.delta));
  segs.forEach(() => cmap.u16(0));

  const os2 = new Writer();
  os2.u16(4).i16(600).u16(700).u16(3).u16(0)
    .i16(600).i16(600).i16(0).i16(100).i16(600).i16(600).i16(0).i16(400)
    .i16(100).i16(400).i16(0);
  for (let i = 0; i < 10; i++) os2.u8(0);
  os2.u32(3).u32(0).u32(0).u32(0).tag('BIOH').u16(0x0040)
    .u16(codes[0]).u16(codes[codes.length - 1])
    .i16(ASCENT * UNIT).i16(-DESCENT * UNIT).i16(0).u16(ASCENT * UNIT).u16(DESCENT * UNIT)
    .u32(1).u32(0).i16(CAP * UNIT).i16(CAP * UNIT).u16(0).u16(32).u16(1);

  const names = [[1, 'BioPixel'], [2, 'Regular'], [3, 'BioPixel 1'], [4, 'BioPixel'], [6, 'BioPixel']];
  const name = new Writer();
  name.u16(0).u16(names.length).u16(6 + names.length * 12);
  let off = 0;
  for (const [id, s] of names) {
    name.u16(3).u16(1).u16(0x409).u16(id).u16(s.length * 2).u16(off);
    off += s.length * 2;
  }
  for (const [, s] of names) for (const c of s) name.u16(c.charCodeAt(0));

  const post = new Writer();
  post.u32(0x00030000).u32(0).i16(-100).i16(50).u32(0).u32(0).u32(0).u32(0).u32(0);

  const tables = { 'OS/2': os2, cmap, glyf, head, hhea, hmtx, loca, maxp, name, post };
  const tags = Object.keys(tables).sort();
  const count = tags.length;
  const p2 = 2 ** Math.floor(Math.log2(count));
  const file = new Writer();
  file.u32(0x00010000).u16(count).u16(p2 * 16).u16(Math.log2(p2)).u16((count - p2) * 16);
  let offset = 12 + count * 16;
  const sum = (bytes) => {
    let s = 0;
    for (let i = 0; i < bytes.length; i += 4) {
      s = (s + (((bytes[i] << 24) | ((bytes[i + 1] ?? 0) << 16) | ((bytes[i + 2] ?? 0) << 8) | (bytes[i + 3] ?? 0)) >>> 0)) >>> 0;
    }
    return s;
  };
  for (const tag of tags) {
    const data = tables[tag].bytes;
    file.tag(tag).u32(sum(data)).u32(offset).u32(data.length);
    offset += Math.ceil(data.length / 4) * 4;
  }
  for (const tag of tags) {
    file.bytes.push(...tables[tag].bytes);
    file.pad();
  }
  return new Uint8Array(file.bytes);
}

export async function installFont() {
  const face = new FontFace('BioPixel', buildFont().buffer);
  await face.load();
  document.fonts.add(face);
}
