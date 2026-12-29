// Fonte própria do jogo: maiúsculas condensadas de letreiro pintado, haste de 2 px, 9 px de altura.
// Fonte única: o canvas desenha estes mapas e ui/fontface.js gera um TrueType a partir deles.

export const CAP = 9;
export const ASCENT = 12; // 9 de caixa alta + 3 para acentos
export const DESCENT = 3;

const g = (s) => s.split(' ');

const BASE = {
  A: g('.###. ##### ##.## ##.## ##.## ##### ##.## ##.## ##.##'),
  B: g('####. ##.## ##.## ##.## ####. ##.## ##.## ##.## ####.'),
  C: g('.#### ##... ##... ##... ##... ##... ##... ##... .####'),
  D: g('####. ##.## ##.## ##.## ##.## ##.## ##.## ##.## ####.'),
  E: g('##### ##... ##... ##... ####. ##... ##... ##... #####'),
  F: g('##### ##... ##... ##... ####. ##... ##... ##... ##...'),
  G: g('.#### ##... ##... ##... ##.## ##.## ##.## ##.## .####'),
  H: g('##.## ##.## ##.## ##.## ##### ##.## ##.## ##.## ##.##'),
  I: g('## ## ## ## ## ## ## ## ##'),
  J: g('...## ...## ...## ...## ...## ...## ##.## ##.## .###.'),
  K: g('##.## ##.## ##.#. ####. ###.. ####. ##.#. ##.## ##.##'),
  L: g('##... ##... ##... ##... ##... ##... ##... ##... #####'),
  M: g('##...## ###.### ####### ##.#.## ##.#.## ##...## ##...## ##...## ##...##'),
  N: g('##..## ##..## ###.## ###.## ###### ##.### ##.### ##..## ##..##'),
  O: g('.###. ##.## ##.## ##.## ##.## ##.## ##.## ##.## .###.'),
  P: g('####. ##.## ##.## ##.## ####. ##... ##... ##... ##...'),
  Q: g('.###. ##.## ##.## ##.## ##.## ##.## ##.## ##.#. .##.#'),
  R: g('####. ##.## ##.## ##.## ####. ###.. ####. ##.## ##.##'),
  S: g('.#### ##... ##... ##... .###. ...## ...## ...## ####.'),
  T: g('###### ..##.. ..##.. ..##.. ..##.. ..##.. ..##.. ..##.. ..##..'),
  U: g('##.## ##.## ##.## ##.## ##.## ##.## ##.## ##.## .###.'),
  V: g('##.## ##.## ##.## ##.## ##.## ##.## ##.## .###. ..#..'),
  W: g('##...## ##...## ##...## ##...## ##.#.## ##.#.## ####### ###.### ##...##'),
  X: g('##.## ##.## ##.## .###. ..#.. .###. ##.## ##.## ##.##'),
  Y: g('##..## ##..## ##..## ###### .####. ..##.. ..##.. ..##.. ..##..'),
  Z: g('##### ...## ...## ..##. ..##. .##.. ##... ##... #####'),
  0: g('.###. ##.## ##.## ##.## ##.## ##.## ##.## ##.## .###.'),
  1: g('..##. .###. ..##. ..##. ..##. ..##. ..##. ..##. .####'),
  2: g('.###. ##.## ...## ...## ..##. .##.. ##... ##... #####'),
  3: g('####. ...## ...## ...## .###. ...## ...## ...## ####.'),
  4: g('...## ..### .#### ##.## ##.## ##### ...## ...## ...##'),
  5: g('##### ##... ##... ##... ####. ...## ...## ...## ####.'),
  6: g('.###. ##... ##... ##... ####. ##.## ##.## ##.## .###.'),
  7: g('##### ...## ...## ..##. ..##. .##.. .##.. .##.. .##..'),
  8: g('.###. ##.## ##.## ##.## .###. ##.## ##.## ##.## .###.'),
  9: g('.###. ##.## ##.## ##.## .#### ...## ...## ...## .###.'),
  '.': g('.. .. .. .. .. .. .. ## ##'),
  ':': g('.. .. ## ## .. .. ## ## ..'),
  '!': g('## ## ## ## ## ## .. ## ##'),
  '?': g('.###. ##.## ...## ..##. .##.. .##.. ..... .##.. .##..'),
  '-': g('... ... ... ... ### ... ... ... ...'),
  '+': g('..... ..... ..#.. ..#.. ##### ..#.. ..#.. ..... .....'),
  '/': g('...## ...## ..##. ..##. ..#.. .##.. .##.. ##... ##...'),
  '(': g('.## ##. ##. ##. ##. ##. ##. ##. .##'),
  ')': g('##. .## .## .## .## .## .## .## ##.'),
  "'": g('## ## .# .. .. .. .. .. ..'),
  '"': g('##.## ##.## .#..# ..... ..... ..... ..... ..... .....'),
  '$': g('..#.. .#### ##.#. ##.#. .###. ..### ..### ####. ..#..'),
  '&': g('.##.. #..#. #..#. .##.. .##.. #..## #..#. #..#. .##.#'),
  '%': g('##..# ##..# ...#. ...#. ..#.. .#... .#... #..## #..##'),
  '×': g('..... ..... ##.## .###. ..#.. .###. ##.## ..... .....'),
  '>': g('##... .##.. ..##. ...## ...## ..##. .##.. ##... .....'),
  '<': g('...## ..##. .##.. ##... ##... .##.. ..##. ...## .....'),
};

// Acentos: 2 linhas, depois uma linha de respiro antes da caixa alta.
const MARKS = {
  acute: { 5: g('...## ..##.'), 4: g('..## .##.') },
  grave: { 5: g('##... .##..'), 4: g('##.. .##.') },
  circ: { 5: g('..#.. .#.#.'), 4: g('.##. #..#') },
  tilde: { 5: g('.##.# #.##.'), 4: g('.#.# #.#.') },
  uml: { 5: g('##.## ##.##'), 4: g('#..# #..#') },
};

const ACCENTED = {
  Á: ['A', 'acute'], À: ['A', 'grave'], Â: ['A', 'circ'], Ã: ['A', 'tilde'],
  É: ['E', 'acute'], Ê: ['E', 'circ'], Í: ['I', 'acute'],
  Ó: ['O', 'acute'], Ô: ['O', 'circ'], Õ: ['O', 'tilde'],
  Ú: ['U', 'acute'], Ü: ['U', 'uml'],
};

// Cada glifo: { w, rows, top } onde top é a linha (relativa ao topo da caixa alta) da primeira fileira.
function build() {
  const out = new Map();
  for (const [ch, rows] of Object.entries(BASE)) out.set(ch, { w: rows[0].length, rows, top: 0 });
  out.set(' ', { w: 3, rows: [], top: 0 });
  out.set(',', { w: 2, rows: g('## ## .#'), top: 7 });
  out.set(';', { w: 2, rows: g('## ## .. .. .. ## ## .#'), top: 2 });
  for (const [ch, [base, mark]] of Object.entries(ACCENTED)) {
    let rows = BASE[base];
    if (base === 'I') rows = rows.map(() => '.##.');
    const w = rows[0].length;
    const accent = MARKS[mark][w];
    out.set(ch, { w, rows: [...accent, '.'.repeat(w), ...rows], top: -3 });
  }
  out.set('Ç', { w: 5, rows: [...BASE.C, '..#..', '.##..'], top: 0 });
  return out;
}

export const GLYPHS = build();

export function glyphFor(ch) {
  return GLYPHS.get(ch) ?? GLYPHS.get(ch.toUpperCase()) ?? GLYPHS.get('?');
}

export function measure(text) {
  let w = 0;
  for (const ch of text) w += glyphFor(ch).w + 1;
  return Math.max(0, w - 1);
}

/** Desenha com o topo da caixa alta em y. Opções: shadow (cor), align ('left'|'center'|'right'). */
export function drawText(ctx, text, x, y, color, { scale = 1, shadow = null, align = 'left' } = {}) {
  const width = measure(text) * scale;
  let px = Math.round(align === 'center' ? x - width / 2 : align === 'right' ? x - width : x);
  const py = Math.round(y);
  for (const ch of text) {
    const glyph = glyphFor(ch);
    for (let pass = shadow ? 0 : 1; pass < 2; pass++) {
      ctx.fillStyle = pass ? color : shadow;
      const off = pass ? 0 : scale;
      for (let r = 0; r < glyph.rows.length; r++) {
        const row = glyph.rows[r];
        for (let c = 0; c < row.length; c++) {
          if (row[c] === '#') ctx.fillRect(px + c * scale + off, py + (glyph.top + r) * scale + off, scale, scale);
        }
      }
    }
    px += (glyph.w + 1) * scale;
  }
  return width;
}
