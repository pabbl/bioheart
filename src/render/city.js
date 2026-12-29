// Camadas estáticas do bairro, desenhadas uma vez por fase.
// LUZ: uma direção só, do alto à esquerda. Topos e bordas norte/oeste claros, bordas sul/leste escuras,
// sombra projetada para baixo e para a direita.
// Nada aqui afeta a partida: ruas e calçadas saem das bordas dos quarteirões, o resto é enfeite com seed própria.
import { PAL, mix, decorRandom, makeCanvas } from './palette.js';
import { drawText, measure } from './font.js';
import { rasterize } from './sprites.js';
import { t } from '../ui/i18n.js';
import { paintRioBackdrop, paintRioRock } from './rio-theme.js';
import { paintMapDetails, paintRoof } from './map-detail.js';
import { hasEuropeTheme, paintEuropeGround, paintEuropeBuilding, paintEuropeLandmark, paintEuropeWaterObstacle, europeLabels } from './europe-theme.js';

/** Sobra de cidade em volta do tabuleiro, para telas que mostram além dele. */
export const BLEED_X = 176;
export const BLEED_Y = 232;

const ASPHALT = '#47535d';
const SIDEWALK = '#777c80';
const CURB = '#a0a399';

const rect = (ctx, color, x, y, w, h) => {
  if (w <= 0 || h <= 0) return;
  ctx.fillStyle = color;
  ctx.fillRect(x, y, w, h);
};

function speckle(ctx, rng, x, y, w, h, colors, density) {
  const n = Math.round(w * h * density);
  for (let i = 0; i < n; i++) {
    ctx.fillStyle = colors[(rng() * colors.length) | 0];
    ctx.fillRect(x + ((rng() * w) | 0), y + ((rng() * h) | 0), rng() < 0.2 ? 2 : 1, 1);
  }
}

/** Calçada de cada quarteirão e ruas entre eles, derivadas das bordas compartilhadas. */
export function streetPlan(level) {
  const solid = level.obstacles.filter((o) => o.kind === 'predio');
  const corridor = (border, axis, size) => {
    const before = solid.filter((o) => o[axis] + o[size] <= border).map((o) => o[axis] + o[size]);
    const after = solid.filter((o) => o[axis] >= border).map((o) => o[axis]);
    const a = before.length ? Math.max(...before) : border - 12;
    const b = after.length ? Math.min(...after) : border + 12;
    return { from: Math.max(a, border - 18), to: Math.min(b, border + 18), at: border };
  };
  const uniq = (list) => [...new Set(list)].sort((a, b) => a - b);
  const vertical = uniq(level.sectors.map((s) => s.x).filter((x) => x > 0)).map((x) => corridor(x, 'x', 'w'));
  const horizontal = uniq(level.sectors.map((s) => s.y).filter((y) => y > 0)).map((y) => corridor(y, 'y', 'h'));
  const blocks = level.sectors.map((s) => {
    const left = vertical.find((v) => v.at === s.x)?.to ?? s.x + 10;
    const right = vertical.find((v) => v.at === s.x + s.w)?.from ?? s.x + s.w - 10;
    const top = horizontal.find((h) => h.at === s.y)?.to ?? s.y + 10;
    const bottom = horizontal.find((h) => h.at === s.y + s.h)?.from ?? s.y + s.h - 10;
    const covered = solid.reduce((sum, o) => {
      const w = Math.max(0, Math.min(o.x + o.w, right) - Math.max(o.x, left));
      const h = Math.max(0, Math.min(o.y + o.h, bottom) - Math.max(o.y, top));
      return sum + w * h;
    }, 0);
    return { x: left, y: top, w: right - left, h: bottom - top, square: covered / ((right - left) * (bottom - top)) < 0.45 };
  });
  return { vertical, horizontal, blocks };
}

function paintStreets(ctx, rng, level, plan) {
  const x0 = -BLEED_X;
  const y0 = -BLEED_Y;
  const W = level.w + BLEED_X * 2;
  const H = level.h + BLEED_Y * 2;
  const porto = level.theme === 'porto', rio = level.theme === 'rio';
  const road = porto ? '#a5947c' : rio ? '#657b87' : ASPHALT;
  const grain = porto ? ['#988870', '#b1a189', '#a38c74'] : rio ? ['#5e7381', '#708591', '#667680'] : ['#404a54', '#505b65', '#454e57'];
  rect(ctx, road, x0, y0, W, H);
  speckle(ctx, rng, x0, y0, W, H, grain, 0.09);

  // A cidade portuária tem piso histórico, não asfalto industrial.
  if (porto) {
    for (let y = y0; y < y0 + H; y += 4)
      for (let x = x0 - ((y & 4) ? 3 : 0); x < x0 + W; x += 7) {
        rect(ctx, '#93836c', x, y, 7, 1);
        rect(ctx, '#93836c', x, y, 1, 4);
      }
  }
  const dash = mix(PAL.cal, road, 0.45);
  const crossing = (x, y) => plan.vertical.some((v) => x > v.from - 14 && x < v.to + 14)
    && plan.horizontal.some((h) => y > h.from - 14 && y < h.to + 14);
  for (const v of plan.vertical) {
    for (let y = y0; y < y0 + H; y += 12) if (!crossing(v.at, y + 3)) rect(ctx, dash, v.at - 1, y, 1, 6);
  }
  for (const h of plan.horizontal) {
    for (let x = x0; x < x0 + W; x += 12) if (!crossing(x + 3, h.at)) rect(ctx, dash, x, h.at - 1, 6, 1);
  }
  // faixas de pedestre nos braços dos cruzamentos
  const zebra = mix(PAL.cal, road, 0.3);
  for (const v of plan.vertical) {
    for (const h of plan.horizontal) {
      for (let x = v.from + 2; x < v.to - 2; x += 5) {
        rect(ctx, zebra, x, h.from - 9, 3, 7);
        rect(ctx, zebra, x, h.to + 2, 3, 7);
      }
      for (let y = h.from + 2; y < h.to - 2; y += 5) {
        rect(ctx, zebra, v.from - 9, y, 7, 3);
        rect(ctx, zebra, v.to + 2, y, 7, 3);
      }
    }
  }
  // remendos de asfalto e rachaduras, em grupos
  for (let i = 0; i < 26; i++) {
    const x = x0 + rng() * W;
    const y = y0 + rng() * H;
    rect(ctx, porto ? '#93836d' : rio ? '#586d79' : '#3d4650', Math.round(x), Math.round(y), 8 + ((rng() * 14) | 0), 4 + ((rng() * 6) | 0));
    let cx = x;
    let cy = y;
    for (let j = 0; j < 14; j++) {
      cx += rng() < 0.6 ? 1 : 0;
      cy += rng() < 0.5 ? 1 : -1;
      rect(ctx, porto ? '#89755f' : rio ? '#4e646c' : '#303b43', Math.round(cx), Math.round(cy), 1, 1);
    }
  }
}

function paintBlocks(ctx, rng, plan, theme) {
  const porto = theme === 'porto', rio = theme === 'rio';
  for (const b of plan.blocks) {
    rect(ctx, '#3a3c5c', b.x - 3, b.y - 3, b.w + 6, b.h + 6);
    rect(ctx, CURB, b.x - 2, b.y - 2, b.w + 4, b.h + 4);
    rect(ctx, '#646c70', b.x - 1, b.y - 1, b.w + 3, b.h + 3);
    if (porto) paintPortoStone(ctx, b);
    else if (rio) {
      // No Rio, o piso de mosaico fica reservado à orla; a cidade tem passeios claros.
      rect(ctx, '#b5bcad', b.x, b.y, b.w, b.h);
      for (let y = b.y; y < b.y + b.h; y += 9) rect(ctx, '#a6b1a5', b.x, y, b.w, 1);
      for (let y = b.y; y < b.y + b.h; y += 9)
        for (let x = b.x + ((y & 1) ? 6 : 0); x < b.x + b.w; x += 12)
          rect(ctx, '#a6b1a5', x, y, 1, Math.min(9, b.y + b.h - y));
    }
    else if (b.square) paintPortugueseStone(ctx, b);
    else {
      rect(ctx, SIDEWALK, b.x, b.y, b.w, b.h);
      for (let y = b.y; y < b.y + b.h; y += 8) rect(ctx, '#697276', b.x, y, b.w, 1);
      for (let y = b.y, row = 0; y < b.y + b.h; y += 8, row++) {
        for (let x = b.x + (row % 2) * 6; x < b.x + b.w; x += 12) rect(ctx, '#697276', x, y, 1, Math.min(8, b.y + b.h - y));
      }
      // quintais de terra batida
      for (let i = 0; i < 5; i++) {
        const w = 10 + ((rng() * 22) | 0);
        const h = 8 + ((rng() * 14) | 0);
        const x = b.x + ((rng() * (b.w - w)) | 0);
        const y = b.y + ((rng() * (b.h - h)) | 0);
        rect(ctx, '#7c6b70', x + 1, y, w - 2, h);
        rect(ctx, '#7c6b70', x, y + 1, w, h - 2);
        speckle(ctx, rng, x, y, w, h, ['#6e5f66', '#8e7b7c', '#5f8470'], 0.12);
      }
    }
    speckle(ctx, rng, b.x, b.y, b.w, b.h, ['#8c9290', '#626a6e'], 0.025);
  }
}

// Pedra portuguesa em ondas, como nas praças brasileiras.
function paintPortugueseStone(ctx, b) {
  const light = '#9a95a6';
  const dark = '#565271';
  for (let y = 0; y < b.h; y++) {
    for (let x = 0; x < b.w; x++) {
      const wave = Math.round(Math.sin((x / 22) * Math.PI) * 4);
      const band = Math.floor((y + wave + 160) / 7) % 2;
      const grain = ((x * 7 + y * 13) % 11) < 2;
      rect(ctx, band ? dark : grain ? '#8b8699' : light, b.x + x, b.y + y, 1, 1);
    }
  }
}

// Mosaico geométrico de praça portuária, com juntas bem visíveis entre as lajes.
function paintPortoStone(ctx, b) {
  rect(ctx, '#a59a82', b.x, b.y, b.w, b.h);
  for (let y = 0; y < b.h; y += 12) {
    for (let x = 0; x < b.w; x += 12) {
      const xx = b.x + x, yy = b.y + y;
      const roomW = Math.min(12, b.w - x), roomH = Math.min(12, b.h - y);
      const color = (x + y) % 24 ? '#888b82' : '#b0a388';
      rect(ctx, color, xx, yy, roomW, roomH);
      rect(ctx, '#756e68', xx, yy, roomW, 1);
      rect(ctx, '#756e68', xx, yy, 1, roomH);
      if (roomW >= 9 && roomH >= 9) {
        rect(ctx, '#a48f74', xx + 3, yy + 3, 5, 5);
        rect(ctx, '#6d7270', xx + 4, yy + 4, 3, 3);
      }
    }
  }
}

const TANK = [
  '...tTTTt...', '.tTTTTTTTt.', 'tTTkkkkkTTt', 'tTkTTTTTktd', 'tTTkkkkkTtd', 'ttttttttttd',
  'tTttTttTttd', 'tTttTttTttd', 'tttttttttdd', '.ddddddddd.', '...ddddd...',
];
const DISH = ['..ggg..', '.gGGGg.', 'gGGGGGg', 'gGGkGGg', '.gGkGg.', '..gkg..', '...k...', '..kkk..'];

const DECOR_PAL = {
  t: '#4a6fa5', T: '#7096c4', d: '#2f4a78', k: '#242846', g: '#9499b4', G: '#c3c5d4',
};

let tankSprite;
let dishSprite;

const ROOFS = {
  // telha de cerâmica: água norte iluminada, água sul na sombra, cumeeira no meio
  ceramic(ctx, rng, x, y, w, h) {
    const base = ['#a0605a', '#8f5852', '#a86c58'][(rng() * 3) | 0];
    const mid = y + (h >> 1);
    rect(ctx, mix(base, PAL.cal, 0.14), x, y, w, mid - y);
    rect(ctx, mix(base, PAL.breu, 0.16), x, mid, w, y + h - mid);
    for (let r = y + 2; r < y + h; r += 4) {
      rect(ctx, mix(base, PAL.breu, r < mid ? 0.2 : 0.38), x, r, w, 1);
      for (let c = x + ((r >> 2) % 2) * 2; c < x + w; c += 4) rect(ctx, mix(base, PAL.breu, r < mid ? 0.14 : 0.32), c, r - 2, 1, 2);
    }
    rect(ctx, mix(base, PAL.cal, 0.34), x, mid - 1, w, 2);
    rect(ctx, mix(base, PAL.breu, 0.42), x, mid + 1, w, 1);
  },
  // amianto ondulado, com pedras e tijolos segurando
  amianto(ctx, rng, x, y, w, h) {
    const base = ['#7c80a0', '#74758f', '#80879c'][(rng() * 3) | 0];
    rect(ctx, base, x, y, w, h);
    for (let c = x; c < x + w; c += 5) {
      rect(ctx, mix(base, PAL.cal, 0.22), c, y, 1, h);
      rect(ctx, mix(base, PAL.breu, 0.24), c + 3, y, 1, h);
    }
    rect(ctx, mix(base, PAL.breu, 0.3), x, y + (h >> 1), w, 1);
    for (let i = 0; i < 2; i++) {
      const rx = x + 3 + ((rng() * Math.max(1, w - 14)) | 0);
      const ry = y + 3 + ((rng() * Math.max(1, h - 10)) | 0);
      rect(ctx, '#8d6660', rx, ry, 6, 4);
      rect(ctx, mix('#8d6660', PAL.breu, 0.2), rx, ry + 3, 6, 1);
    }
    for (let i = 0; i < w / 10; i++) {
      const sx = x + 2 + ((rng() * (w - 6)) | 0);
      const sy = y + 2 + ((rng() * Math.max(1, h - 5)) | 0);
      rect(ctx, '#aaa7b6', sx, sy, 2, 1);
      rect(ctx, '#55536e', sx, sy + 1, 3, 1);
    }
  },
  // laje: platibanda, caixa d'água, antena e varal
  laje(ctx, rng, x, y, w, h) {
    const base = ['#6b6c8c', '#726a86', '#5f6c84'][(rng() * 3) | 0];
    rect(ctx, base, x, y, w, h);
    speckle(ctx, rng, x, y, w, h, [mix(base, PAL.breu, 0.2), mix(base, PAL.cal, 0.12)], 0.08);
    rect(ctx, mix(base, PAL.cal, 0.35), x, y, w, 2);
    rect(ctx, mix(base, PAL.cal, 0.25), x, y, 2, h);
    rect(ctx, mix(base, PAL.breu, 0.35), x + 2, y + 2, w - 4, 1);
    rect(ctx, mix(base, PAL.breu, 0.3), x + w - 2, y + 2, 2, h - 2);
    tankSprite ??= rasterize(TANK, DECOR_PAL, PAL.breu, false);
    dishSprite ??= rasterize(DISH, DECOR_PAL, PAL.breu, false);
    if (w >= 24 && h >= 18) {
      const tx = x + 3 + (rng() < 0.5 ? 0 : w - 19);
      rect(ctx, 'rgba(13,15,34,.4)', tx + 4, y + 8, 12, 9);
      ctx.drawImage(tankSprite, tx, y + 3);
    }
    if (w >= 40 && rng() < 0.7) ctx.drawImage(dishSprite, x + (w >> 1) - 4, y + 4);
    if (w >= 34 && h >= 24) {
      const ly = y + h - 8;
      rect(ctx, '#2a2c48', x + 4, ly, w - 8, 1);
      const cloth = ['#b0585e', PAL.cal, '#659372', '#d8b06c', '#7385b8'];
      for (let c = x + 8; c < x + w - 10; c += 8) {
        if (rng() < 0.3) continue;
        const color = cloth[(rng() * cloth.length) | 0];
        rect(ctx, color, c, ly + 1, 5, 4);
        rect(ctx, mix(color, PAL.breu, 0.3), c + 3, ly + 1, 2, 4);
      }
    }
  },
};

const WALLS = ['#a8787c', '#a89264', '#71927e', '#7784ab', '#97799f', '#9c9690'];
const PORTO_WALLS = ['#c58763', '#b4bd9c', '#67a5a1', '#d0b279', '#b7859a', '#91a8bf'];
// Placas das lojas: [cor da letra, cor da chapa]. O texto vem do idioma, na mesma ordem.
const SIGNS = [
  [PAL.cal, '#8e3f48'], ['#2b2f52', '#d8b06c'], [PAL.cal, '#a04049'], ['#2b2f52', PAL.cal],
  [PAL.cal, '#3f5a8c'], ['#2b2f52', '#c9a15c'], [PAL.cal, '#4d7560'], [PAL.cal, '#6b4a78'],
  [PAL.cal, '#3d6f7c'], ['#2b2f52', '#b9879a'], ['#2b2f52', '#a8c4c8'], [PAL.cal, '#8d4a72'],
];

function graffiti(ctx, rng, x, y, w) {
  const color = [PAL.cal, '#1a1c30', '#8fb5a0', '#c98f57'][(rng() * 4) | 0];
  let px = x;
  let py = y + 3;
  for (let i = 0; i < w; i++) {
    px += rng() < 0.75 ? 1 : 0;
    py = Math.max(y, Math.min(y + 6, py + (((rng() * 5) | 0) - 2)));
    rect(ctx, color, px, py, 1, 2);
    if (rng() < 0.2) rect(ctx, color, px - 1, py - 2, 3, 1);
  }
}

// Farol de pedra com cobertura vermelha e lanterna. Todo o desenho ocupa
// a área sólida do próprio prédio; a iluminação acompanha o quarteirão.
function paintLighthouse(ctx, o, windows, sector) {
  const { x, y, w, h } = o;
  const cx = x + (w >> 1), base = y + h;
  // embasamento e degraus, torre principal e cornijas
  rect(ctx, '#6e746f', x, y, w, h);
  rect(ctx, '#a49e8c', x + 1, y + 1, w - 2, h - 2);
  rect(ctx, '#d5c3a1', x + 2, base - 5, w - 4, 3);
  rect(ctx, '#8a816e', x + 2, base - 2, w - 4, 1);
  rect(ctx, '#695b59', cx - 7, y + 11, 14, h - 14);
  rect(ctx, '#fff3d2', cx - 6, y + 10, 11, h - 13);
  rect(ctx, '#f2ddba', cx - 6, y + 10, 2, h - 13);
  rect(ctx, '#b94339', cx - 6, y + 15, 11, 4);
  rect(ctx, '#b94339', cx - 6, y + 24, 11, 4);
  rect(ctx, '#333f45', cx - 2, base - 11, 4, 6);
  // balcão da lanterna
  rect(ctx, '#5a625e', cx - 10, y + 8, 20, 4);
  rect(ctx, '#bfb8a2', cx - 10, y + 8, 20, 1);
  rect(ctx, '#47565d', cx - 6, y + 3, 12, 5);
  rect(ctx, '#263843', cx - 5, y + 4, 10, 4);
  windows.push({ x: cx - 5, y: y + 4, w: 10, h: 4, sector });
  for (const dx of [-3, 2]) rect(ctx, '#c2b6a2', cx + dx, y + 4, 1, 4);
  rect(ctx, '#6f3838', cx - 8, y + 2, 16, 2);
  rect(ctx, '#cd7563', cx - 6, y, 12, 2);
}

// Arquitetura costeira original. A forma das coberturas e as fachadas mudam de
// fato, não apenas a cor de um prédio da Feira. Tudo dentro do mesmo obstáculo.
function paintCoastalBuilding(ctx, rng, o, sign, windows, sector, porto) {
  const { x, y, w, h } = o;
  const wall = (porto
    ? ['#e79579', '#8cc1a7', '#6eb6c0', '#f1cb87', '#e7aab6']
    : ['#e4e6d6', '#dbe9e7', '#c0d5db', '#e9e2cc', '#b7c6cb'])[(rng() * 5) | 0];
  const facade = Math.min(h - 8, Math.max(14, Math.round(h * 0.43)));
  const fy = y + h - facade;
  const roof = porto ? ['#bc6d51', '#a85e49', '#d09465'][(rng() * 3) | 0]
    : ['#bac9c6','#a9bfbf','#d5d6c5'][(o.x+o.y)/6%3];
  const trim = porto ? '#f5e0b1' : '#f2f4e7';
  const shade = porto ? '#956752' : '#81969b';
  rect(ctx, shade, x, y, w, h);
  rect(ctx, roof, x + 2, y + 2, w - 4, fy - y - 3);
  if (porto) {
    // Telha curva, cumeeira elevada e beiral de estuque.
    for (let yy = y + 3; yy < fy - 2; yy += 4) {
      rect(ctx, mix(roof, PAL.breu, 0.22), x + 2, yy, w - 4, 1);
      for (let xx = x + 3; xx < x + w - 3; xx += 5)
        rect(ctx, mix(roof, PAL.cal, 0.24), xx, yy + 1, 1, 2);
    }
    rect(ctx, '#e3b78a', x + 1, y + ((fy-y) >> 1), w - 2, 2);
    // Telhados coloniais com canos/reparos e pequenas claraboias.
    if(fy-y>=18&&w>=32){
      const vx=x+6+((o.x+o.y)%13);
      rect(ctx,'#725d4d',vx,y+5,8,6);
      rect(ctx,'#d4ab83',vx,y+4,8,2);
      rect(ctx,'#985b50',vx+2,y+6,4,3);
      rect(ctx,'#e6bd94',x+w-8,fy-7,5,3);
      rect(ctx,'#8e6755',x+w-7,fy-6,3,2);
    }
  } else {
    // Lajes claras, caixas técnicas e terraço ajardinado.
    rect(ctx, trim, x + 1, y + 1, w - 2, 2);
    rect(ctx, trim, x + 1, y + 2, 2, fy - y - 2);
    rect(ctx, '#82999f', x + w - 4, y + 3, 2, fy - y - 4);
    if (w > 30 && fy - y > 15) {
      rect(ctx, '#91b69f', x + 7, y + 6, w - 14, 7);
      rect(ctx, '#678b79', x + 8, y + 7, w - 16, 2);
      rect(ctx, '#e1e7d5', x + w - 14, fy - 9, 8, 5);
      rect(ctx, '#829ba3', x + w - 13, fy - 8, 6, 1);
      // Terraços e placas de sombra em edifícios variados (só no telhado).
      if((o.x+o.y)%18===0){
        rect(ctx,'#637f92',x+7,y+6,12,7);
        for(let dx=1;dx<12;dx+=3)rect(ctx,'#aec4c9',x+7+dx,y+7,1,5);
      }else if(w>=44){
        rect(ctx,'#c6c6a5',x+8,y+7,12,3);
        rect(ctx,'#687c76',x+9,y+8,3,1);
      }
    }
  }
  rect(ctx, wall, x + 1, fy, w - 2, facade);
  rect(ctx, trim, x, fy - 1, w, 2);
  rect(ctx, trim, x + 1, fy + 1, 2, facade - 2);
  rect(ctx, shade, x + w - 2, fy + 1, 2, facade - 1);
  rect(ctx, shade, x, y+h-1, w, 1);
  for (let xx = x + 6; xx + 7 < x + w - 2; xx += 12) {
    const yy = fy + (porto ? 4 : 3);
    // Arcos das galerias no Porto; janelas panorâmicas e marquises no Rio.
    rect(ctx, trim, xx - 1, yy - 1, 10, 8);
    rect(ctx, '#3d6064', xx, yy, 8, 6);
    if (porto) {
      rect(ctx, wall, xx, yy, 1, 1);
      rect(ctx, wall, xx + 7, yy, 1, 1);
      rect(ctx, '#5f8071', xx + 3, yy, 1, 6);
      rect(ctx, '#745b53', xx - 1, yy+7, 10, 1);
    } else {
      rect(ctx, '#78a3af', xx, yy, 7, 2);
      rect(ctx, trim, xx + 3, yy, 1, 6);
      rect(ctx, trim, xx - 2, yy+6, 12, 2);
    }
    // Folhas de veneziana e sombras coloridas entre janelas.
    if(porto){
      rect(ctx, mix(wall,PAL.breu,.24),xx-2,yy+1,1,4);
      rect(ctx, mix(wall,PAL.cal,.32),xx+8,yy+1,1,4);
    }
    if (rng() < 0.20) windows.push({ x:xx+1, y:yy+1, w:6, h:4, sector });
  }
  if (facade > 15) {
    const door = x + (w >> 1) - 3;
    rect(ctx, shade, door - 1, y+h-7, 8, 7);
    rect(ctx, '#4b6160', door, y+h-6, 6, 5);
    rect(ctx, '#dfb960', door+4, y+h-3, 1, 1);
  }
  // Placas pequenas, de uso local, preservam a escala dos moradores.
  if (sign && w >= 34 && fy-y >= 12) {
    const [text] = sign, tw=measure(text), sx=x+((w-tw-4)>>1);
    rect(ctx, porto ? '#785345' : '#57767d', sx, fy-12, tw+4, 11);
    drawText(ctx,text,sx+2,fy-11,PAL.cal);
  }
}

function paintBuilding(ctx, rng, o, sign, windows, sectorIndex, theme) {
  const porto = theme === 'porto';
  if (porto || theme === 'rio') return paintCoastalBuilding(ctx, rng, o, sign, windows, sectorIndex, porto);

  const facade = Math.max(11, Math.min(15, Math.round(o.h * 0.32)));
  const roofH = o.h - facade;
  const kinds = Object.keys(ROOFS);
  ROOFS[kinds[(rng() * kinds.length) | 0]](ctx, rng, o.x, o.y, o.w, roofH);
  rect(ctx, 'rgba(13,15,34,.55)', o.x, o.y, o.w, 1);
  rect(ctx, 'rgba(13,15,34,.35)', o.x + o.w - 1, o.y, 1, roofH);
  rect(ctx, 'rgba(236,230,207,.22)', o.x, o.y + 1, 1, roofH - 1);

  const fy = o.y + roofH;
  const walls = porto ? PORTO_WALLS : WALLS;
  const wall = walls[(rng() * walls.length) | 0];
  rect(ctx, wall, o.x, fy, o.w, facade);
  rect(ctx, mix(wall, PAL.breu, 0.5), o.x, fy, o.w, 2); // sombra do beiral
  rect(ctx, mix(wall, PAL.cal, 0.18), o.x, fy + 2, 1, facade - 4);
  rect(ctx, mix(wall, PAL.breu, 0.3), o.x + o.w - 2, fy + 2, 2, facade - 2);
  rect(ctx, mix(wall, PAL.breu, 0.35), o.x, fy + facade - 2, o.w, 2);
  speckle(ctx, rng, o.x, fy + 3, o.w, facade - 5, [mix(wall, PAL.breu, 0.18)], 0.05);

  const floor = o.y + o.h;
  const doorH = facade - 4;
  const doorX = o.x + 3 + ((rng() * Math.max(1, o.w - 14)) | 0);
  const shop = sign && rng() < 0.6;
  if (shop) {
    const dw = Math.min(16, o.w - 8);
    const sx = Math.min(doorX, o.x + o.w - dw - 3);
    rect(ctx, '#2a2c48', sx - 1, floor - doorH - 1, dw + 2, doorH + 1);
    for (let y = floor - doorH; y < floor; y += 2) {
      rect(ctx, '#8b8fa8', sx, y, dw, 1);
      rect(ctx, '#55597a', sx, y + 1, dw, 1);
    }
  } else {
    rect(ctx, mix(wall, PAL.cal, 0.3), doorX - 1, floor - doorH - 1, 8, doorH + 1);
    rect(ctx, '#3a2f48', doorX, floor - doorH, 6, doorH);
    rect(ctx, '#564664', doorX, floor - doorH, 2, doorH);
    rect(ctx, '#d8b06c', doorX + 4, floor - (doorH >> 1), 1, 1);
  }

  // Fita lacrando algumas entradas. Só tinta na fachada, nunca atravessa uma rua jogável.
  if ((o.x + o.y + sectorIndex) % 3 !== 1) {
    const width = shop ? Math.min(16, o.w - 8) : 6;
    const x = shop ? Math.min(doorX, o.x + o.w - width - 3) : doorX;
    for (let i = 0; i < width; i++) {
      const y = floor - (doorH >> 1) - Math.floor(3 * i / width);
      rect(ctx, '#362f2a', x + i, y, 1, 3);
      rect(ctx, i % 5 < 3 ? '#d1ab65' : '#574e3c', x + i, y, 1, 2);
    }
  }

  for (let x = o.x + 5; x + 7 <= o.x + o.w - 3; x += 12) {
    if (x + 7 > doorX - 3 && x < doorX + (shop ? 19 : 9)) continue;
    const wy = fy + 4;
    const wh = Math.min(6, facade - 7);
    rect(ctx, mix(wall, PAL.cal, 0.35), x - 1, wy - 1, 9, wh + 2);
    rect(ctx, '#2b2f55', x, wy, 7, wh);
    rect(ctx, '#474d7c', x, wy, 3, 1);
    rect(ctx, mix(wall, PAL.cal, 0.35), x + 3, wy, 1, wh);
    rect(ctx, mix(wall, PAL.breu, 0.45), x - 1, wy + wh + 1, 9, 1);
    const litWindow = rng() < 0.6;
    // Barricade on a shuttered window only: an electrical outage still reads correctly.
    if (litWindow) windows.push({ x, y: wy, w: 7, h: wh, sector: sectorIndex });
    else if (((o.x + x + sectorIndex) & 3) !== 0) {
      for (let i = 0; i < 7; i++) {
        rect(ctx, '#513f39', x + i, wy + 1 + (i >> 1), 1, 2);
        rect(ctx, '#aa8563', x + i, wy + 1 + (i >> 1), 1, 1);
      }
      rect(ctx, '#c8b396', x + 1, wy + 1, 1, 1);
      rect(ctx, '#cab99c', x + 5, wy + 3, 1, 1);
    }
  }
  if (porto && o.w >= 30) {
    // Friso de estuque e grades de varanda pintadas na fachada.
    rect(ctx, mix(wall, PAL.cal, 0.58), o.x + 1, fy + 2, o.w - 2, 1);
    for (let x = o.x + 5; x + 5 < o.x + o.w - 3; x += 12) {
      if (x + 7 > doorX - 3 && x < doorX + (shop ? 19 : 9)) continue;
      const y = floor - 4;
      rect(ctx, '#383e3e', x - 1, y, 9, 1);
      for (let dx = 0; dx < 8; dx += 2) rect(ctx, '#545c57', x + dx, y - 2, 1, 2);
      rect(ctx, mix(wall, PAL.cal, 0.42), x - 1, y - 3, 9, 1);
    }
  }
  if (!shop && o.w > 30 && rng() < 0.45) graffiti(ctx, rng, o.x + o.w - 22, floor - 9, 16);

  // placa pintada sobre a marquise
  if (sign) {
    const [text, ink, paint] = sign;
    const tw = measure(text);
    const accent = /[ÁÀÂÃÉÊÍÓÔÕÚÜ]/.test(text);
    const bw = tw + 6;
    const bh = accent ? 15 : 12;
    const bx = o.x + ((o.w - bw) >> 1);
    const by = fy - bh + 3;
    rect(ctx, 'rgba(13,15,34,.45)', bx + 2, by + 2, bw, bh);
    rect(ctx, PAL.breu, bx - 1, by - 1, bw + 2, bh + 2);
    rect(ctx, paint, bx, by, bw, bh);
    rect(ctx, mix(paint, PAL.cal, 0.3), bx, by, bw, 1);
    rect(ctx, mix(paint, PAL.breu, 0.3), bx, by + bh - 1, bw, 1);
    drawText(ctx, text, bx + 3, by + (accent ? 4 : 1), ink);
  }
}

function paintWall(ctx, rng, o) {
  const flat = o.w >= o.h;
  const base = '#8c7d86';
  if (flat) {
    const cap = Math.max(2, Math.round(o.h * 0.4));
    rect(ctx, mix(base, PAL.cal, 0.3), o.x, o.y, o.w, cap);
    rect(ctx, mix(base, PAL.breu, 0.12), o.x, o.y + cap, o.w, o.h - cap);
    for (let y = o.y + cap + 2; y < o.y + o.h; y += 3) rect(ctx, mix(base, PAL.breu, 0.35), o.x, y, o.w, 1);
    rect(ctx, mix(base, PAL.breu, 0.5), o.x, o.y + o.h - 1, o.w, 1);
    if (o.w > 30) graffiti(ctx, rng, o.x + 4, o.y + cap - 1, o.w - 14);
  } else {
    rect(ctx, mix(base, PAL.cal, 0.3), o.x, o.y, o.w, o.h - 4);
    rect(ctx, mix(base, PAL.breu, 0.2), o.x + o.w - 2, o.y, 2, o.h - 4);
    for (let y = o.y + 6; y < o.y + o.h - 4; y += 8) rect(ctx, mix(base, PAL.breu, 0.15), o.x, y, o.w, 1);
    rect(ctx, mix(base, PAL.breu, 0.35), o.x, o.y + o.h - 4, o.w, 4);
  }
}

function paintCar(ctx, rng, o) {
  const color = ['#6f86ad', '#c0a05c', '#b3aeb6', '#a4545c', '#5f9079'][(rng() * 5) | 0];
  const horizontal = o.w >= o.h;
  const front = rng() < 0.5;
  const c = makeCanvas(Math.max(o.w, o.h), Math.min(o.w, o.h));
  const g = c.getContext('2d');
  const L = c.width;
  const W = c.height;
  for (const x of [3, L - 8]) {
    rect(g, '#171a2e', x, 0, 5, W);
  }
  rect(g, PAL.breu, 0, 2, L, W - 4);
  rect(g, PAL.breu, 2, 1, L - 4, W - 2);
  rect(g, color, 1, 2, L - 2, W - 4);
  rect(g, color, 3, 1, L - 6, W - 2);
  rect(g, mix(color, PAL.cal, 0.3), 3, 2, L - 6, 1);
  rect(g, mix(color, PAL.breu, 0.3), 3, W - 3, L - 6, 1);
  const cab = Math.round(L * 0.3);
  const end = Math.round(L * 0.72);
  rect(g, PAL.breu, cab, 2, end - cab, W - 4);
  rect(g, '#7f93b8', cab + 1, 3, 3, W - 6);
  rect(g, '#4a5580', end - 4, 3, 3, W - 6);
  rect(g, mix(color, PAL.cal, 0.12), cab + 4, 3, end - cab - 8, W - 6);
  rect(g, mix(color, PAL.cal, 0.4), cab + 5, 3, end - cab - 10, 1);
  rect(g, PAL.cal, 1, 3, 1, 2);
  rect(g, PAL.cal, 1, W - 5, 1, 2);
  rect(g, PAL.sirene, L - 2, 3, 1, 2);
  rect(g, PAL.sirene, L - 2, W - 5, 1, 2);
  speckle(g, rng, 3, 2, L - 6, W - 4, ['#8d6660'], 0.03); // ferrugem

  ctx.save();
  ctx.translate(o.x + o.w / 2, o.y + o.h / 2);
  if (!horizontal) ctx.rotate(Math.PI / 2);
  if (!front) ctx.scale(-1, 1);
  ctx.drawImage(c, -L / 2, -W / 2);
  ctx.restore();
}

function paintStall(ctx, rng, o) {
  const stripe = ['#c25a60', '#5f9079', '#5a78b0', '#c49a50'][(rng() * 4) | 0];
  const awning = Math.round(o.h * 0.6);
  // balcão com caixotes
  rect(ctx, PAL.breu, o.x, o.y + awning - 1, o.w, o.h - awning + 1);
  rect(ctx, '#8d6650', o.x + 1, o.y + awning, o.w - 2, o.h - awning - 1);
  rect(ctx, '#5e4340', o.x + 1, o.y + o.h - 2, o.w - 2, 1);
  const fruit = ['#e08a3c', '#c9474f', '#7fae5a', '#d9c25a', '#8d5a9a'];
  for (let x = o.x + 2; x < o.x + o.w - 4; x += 5) {
    const color = fruit[(rng() * fruit.length) | 0];
    rect(ctx, color, x, o.y + awning + 1, 3, 2);
    rect(ctx, mix(color, PAL.cal, 0.35), x, o.y + awning + 1, 1, 1);
  }
  // lona listrada com barra em bico
  for (let x = 0; x < o.w; x++) {
    const color = Math.floor(x / 3) % 2 ? stripe : '#d5cfc0';
    rect(ctx, color, o.x + x, o.y - 2, 1, awning + 1);
    rect(ctx, mix(color, PAL.cal, 0.3), o.x + x, o.y - 2, 1, 2);
    rect(ctx, mix(color, PAL.breu, 0.3), o.x + x, o.y + awning - 3, 1, 2);
    if (x % 3 !== 2) rect(ctx, mix(color, PAL.breu, 0.3), o.x + x, o.y + awning - 1, 1, 1);
  }
  rect(ctx, PAL.breu, o.x, o.y - 3, o.w, 1);
}

const OUTSIDE_GAP = 8;

// Telhados além do tabuleiro, separados pelas ruas que continuam para fora.
function paintWater(ctx, x0, y0, w, h) {
  rect(ctx, '#559ba4', x0, y0, w, h);
  for (let y = y0 + 3; y < y0 + h - 1; y += 7) {
    for (let x = x0 + ((y * 7) % 31); x < x0 + w - 11; x += 23) {
      rect(ctx, '#8fc1c2', x, y, 7, 1);
      rect(ctx, '#46838e', x + 4, y + 2, 7, 1);
    }
  }
}

function paintOutskirts(ctx, rng, level, plan) {
  const inBoard = (r) => r.x < level.w + OUTSIDE_GAP && r.x + r.w > -OUTSIDE_GAP && r.y < level.h + OUTSIDE_GAP && r.y + r.h > -OUTSIDE_GAP;
  const inStreet = (r) => plan.vertical.some((v) => r.x < v.to + 2 && r.x + r.w > v.from - 2)
    || plan.horizontal.some((h) => r.y < h.to + 2 && r.y + r.h > h.from - 2);
  const kinds = Object.values(ROOFS);
  const porto = level.theme === 'porto';
  for (let y = -BLEED_Y; y < level.h + BLEED_Y; y += 44) {
    for (let x = -BLEED_X; x < level.w + BLEED_X; x += 52) {
      const r = { x: x + 3 + ((rng() * 5) | 0), y: y + 3 + ((rng() * 4) | 0), w: 34 + ((rng() * 12) | 0), h: 28 + ((rng() * 8) | 0) };
      if (inBoard(r) || inStreet(r) || (porto && r.y + r.h > level.h + OUTSIDE_GAP)) continue;
      rect(ctx, 'rgba(13,15,34,.4)', r.x + 4, r.y + 4, r.w, r.h);
      kinds[(rng() * kinds.length) | 0](ctx, rng, r.x, r.y, r.w, r.h - 9);
      const wall = WALLS[(rng() * WALLS.length) | 0];
      rect(ctx, mix(wall, PAL.breu, 0.25), r.x, r.y + r.h - 9, r.w, 9);
      rect(ctx, mix(wall, PAL.breu, 0.55), r.x, r.y + r.h - 9, r.w, 2);
      for (let wx = r.x + 5; wx < r.x + r.w - 8; wx += 12) rect(ctx, '#2b2f55', wx, r.y + r.h - 6, 6, 4);
    }
  }
  if (porto) {
    // O malecón fica fora da área de colisão. A água nunca é chão jogável.
    const x0 = -BLEED_X, w = level.w + BLEED_X * 2, edge = level.h + 7;
    paintWater(ctx, x0, edge, w, BLEED_Y);
    rect(ctx, '#817e72', x0, level.h + 2, w, 5);
    rect(ctx, '#c5baa0', x0, level.h + 2, w, 1);
    rect(ctx, '#4b5354', x0, level.h + 6, w, 1);
  }
  // muro baixo que marca o limite do tabuleiro
  const wall = '#3a3c5c';
  rect(ctx, wall, -3, -3, level.w + 6, 2);
  rect(ctx, wall, -3, level.h + 1, level.w + 6, 2);
  rect(ctx, wall, -3, -3, 2, level.h + 6);
  rect(ctx, wall, level.w + 1, -3, 2, level.h + 6);
}

const POST = [
  '....kkkk.', '...kyyyyk', 'gggkYYYYk', 'gk..kkkk.', 'gk.......', 'gk.......', 'gk.......', 'gk.......',
  'gk.......', 'gk.......', 'gk.......', 'gk.......', 'gk.......', 'gk.......', 'gk.......', 'gk.......',
  'gk.......', 'Gk.......', 'GGk......',
];
const ORELHAO = [
  '...ooo...', '.ooOOOoo.', 'oOOOOOOOd', 'oOkkkkkOd', 'oOkkkkkOd', 'oOkpkkkOd', 'oOkppkkOd',
  'oOkkpkkOd', 'oOkkkkkod', '.ookkkod.', '...ggg...', '....g....', '....g....', '....g....', '...ggg...',
];
const BREAKER = [
  'kkkkkkkkk', 'kGGGGGGGk', 'kGgggggGk', 'kGgggggGk', 'kGgggggGk', 'kGgggggGk', 'kGgggggGk', 'kGgggggGk',
  'kGgggggGk', 'kkkkkkkkk', '...kk....', '...kk....',
];
const MANHOLE = ['.kkkk.', 'kgGgGk', 'kGgGgk', 'kgGgGk', 'kGgGgk', '.kkkk.'];

const STREET_PAL = {
  k: '#171a2e', g: '#8b90ac', G: '#5c6182', y: '#8a7a70', Y: '#a5947c',
  o: '#a85f34', O: '#d8813f', d: '#7c4128', p: '#cfd2e0',
};

// Dígitos 3x5 para o número pintado no quadro.
const DIGITS = ['111101101101111', '010110010010111', '111001111100111', '111001111001111', '101101111001001',
  '111100111001111', '111100111101111', '111001001001001', '111101111101111', '111101111001111'];

export function drawMiniNumber(ctx, n, x, y, color) {
  ctx.fillStyle = color;
  [...String(n)].forEach((ch, i) => {
    const bits = DIGITS[+ch];
    for (let p = 0; p < 15; p++) if (bits[p] === '1') ctx.fillRect(x + i * 4 + (p % 3), y + ((p / 3) | 0), 1, 1);
  });
}

function clearOfObstacles(level, x, y, pad) {
  return !level.obstacles.some((o) => x > o.x - pad && x < o.x + o.w + pad && y > o.y - pad && y < o.y + o.h + pad);
}

function makePuddles(rng, level) {
  const puddles = [];
  for (const lamp of level.lamps) {
    if (puddles.length >= 12) break;
    if (rng() < 0.45) continue;
    const cx = Math.round(lamp.x + (rng() * 34 - 17));
    const cy = Math.round(lamp.y + 6 + rng() * 14);
    if (cx < 8 || cx > level.w - 8 || cy > level.h - 4 || !clearOfObstacles(level, cx, cy, 5)) continue;
    const rx = 5 + ((rng() * 6) | 0);
    const ry = 2 + ((rng() * 3) | 0);
    const rows = [];
    for (let dy = -ry; dy <= ry; dy++) {
      const half = Math.round(rx * Math.sqrt(Math.max(0, 1 - (dy * dy) / ((ry + 0.5) * (ry + 0.5)))) + (rng() * 3 - 1.5));
      if (half > 0) rows.push({ x: cx - half + ((rng() * 3) | 0) - 1, y: cy + dy, w: half * 2 });
    }
    puddles.push({ x: cx, y: cy, rows, sector: lamp.sector });
  }
  return puddles;
}

function paintClutter(ctx, rng, level) {
  // lixo e mato encostados no pé das fachadas, em montinhos
  for (const o of level.obstacles) {
    if (o.kind !== 'predio' || rng() < 0.35) continue;
    const x = o.x + 2 + ((rng() * (o.w - 14)) | 0);
    const y = o.y + o.h;
    if (rng() < 0.5) {
      rect(ctx, '#22263f', x, y, 5, 4);
      rect(ctx, '#3c4268', x + 1, y - 1, 3, 2);
      rect(ctx, '#22263f', x + 5, y + 1, 4, 3);
      rect(ctx, '#565d8a', x + 1, y, 1, 2);
      rect(ctx, PAL.cal, x + 10, y + 3, 2, 1);
      rect(ctx, '#d8b06c', x + 12, y + 2, 1, 1);
    } else {
      for (let i = 0; i < 9; i++) {
        const gx = x + ((rng() * 9) | 0);
        rect(ctx, i % 3 ? '#5f8470' : '#76a084', gx, y + ((rng() * 2) | 0), 1, 2);
      }
    }
  }
}

function paintWires(ctx, rng, level) {
  const heads = level.lamps.map((l) => ({ x: Math.round(l.x) + 3, y: Math.round(l.y) - 17 }));
  const done = new Set();
  const span = (a, b, sag) => {
    const steps = Math.ceil(Math.hypot(b.x - a.x, b.y - a.y));
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      rect(ctx, 'rgba(10,11,24,.7)', Math.round(a.x + (b.x - a.x) * t), Math.round(a.y + (b.y - a.y) * t + Math.sin(t * Math.PI) * sag), 1, 1);
    }
  };
  heads.forEach((a, i) => {
    const near = heads.map((b, j) => ({ j, d: Math.hypot(b.x - a.x, b.y - a.y) }))
      .filter((n) => n.j !== i && n.d < 130)
      .sort((m, n) => m.d - n.d)
      .slice(0, 1 + (i % 2));
    for (const { j } of near) {
      const key = i < j ? `${i}-${j}` : `${j}-${i}`;
      if (done.has(key)) continue;
      done.add(key);
      span(a, heads[j], 4 + rng() * 5);
    }
  });
}

/** O mesmo poste da rua, para as ilustrações das telas. */
export const lampPost = () => rasterize(POST, STREET_PAL, null, false);

/**
 * @param {import('../contrato.js').LevelDef} level
 */
export function buildCity(level) {
  const rng = decorRandom(level.seed * 31 + 7);
  const plan = streetPlan(level);
  const W = level.w + BLEED_X * 2;
  const H = level.h + BLEED_Y * 2;
  const base = makeCanvas(W, H);
  const front = makeCanvas(W, H);
  const ctx = base.getContext('2d');
  ctx.translate(BLEED_X, BLEED_Y);
  const fctx = front.getContext('2d');
  fctx.translate(BLEED_X, BLEED_Y);
  const windows = [];

  const europe = hasEuropeTheme(level.theme);
  if (europe) paintEuropeGround(ctx, level, plan, BLEED_X, BLEED_Y);
  else {
    paintStreets(ctx, rng, level, plan);
    paintBlocks(ctx, rng, plan, level.theme);
  }
  if (level.theme === 'porto') {
    // Rosácea em pedra reforça o farol como marco no centro da área jogável.
    paintPortoStone(ctx, { x: 60, y: 60, w: 114, h: 60 });
    for (let dy=-30;dy<=30;dy++) {
      const dx=Math.round(Math.sqrt(30*30-dy*dy));
      const inner=Math.round(Math.sqrt(Math.max(0,26*26-dy*dy)));
      rect(ctx,'#d3ae77',120-dx,90+dy,Math.max(0,dx-inner),1);
      rect(ctx,'#d3ae77',120+inner,90+dy,Math.max(0,dx-inner),1);
    }
    // Cais: tábuas e faixa de pedra antes da água, chão continua livre.
    rect(ctx,'#b59972',0,240,level.w,18);
    for(let x=0;x<level.w;x+=8) rect(ctx,'#9a805f',x,240,1,18);
    rect(ctx,'#d1b48b',0,240,level.w,2);
  }

  const manhole = rasterize(MANHOLE, STREET_PAL, null, false);
  for (const v of plan.vertical) {
    for (let y = 40; y < level.h; y += 96) ctx.drawImage(manhole, v.at + 3, y + ((rng() * 20) | 0));
  }

  const puddles = makePuddles(rng, level);
  for (const p of puddles) {
    for (const r of p.rows) rect(ctx, '#6a70a0', r.x - 1, r.y, r.w + 2, 1);
    for (const r of p.rows) rect(ctx, '#333862', r.x, r.y, r.w, 1);
    rect(ctx, '#8e96c4', p.x - 3, p.y - 1, 4, 1);
  }

  // sombras projetadas e de contato, antes dos volumes
  for (const o of level.obstacles) {
    if (o.art === 'sena') continue;
    const tall = o.kind === 'predio' ? 7 : o.kind === 'muro' ? 3 : 2;
    rect(ctx, 'rgba(13,15,34,.34)', o.x + tall, o.y + tall, o.w, o.h);
    rect(ctx, 'rgba(13,15,34,.5)', o.x - 1, o.y + o.h, o.w + 2, 2);
    rect(ctx, 'rgba(13,15,34,.3)', o.x + o.w, o.y + 1, 2, o.h);
  }
  paintClutter(ctx, rng, level);
  if (!europe) paintOutskirts(ctx, rng, level, plan);
  if (level.theme === 'rio') paintRioBackdrop(ctx, level, BLEED_X, BLEED_Y);
  paintMapDetails(ctx,level);

  const labels = europe ? europeLabels(level.theme) : t('signs');
  const signs = SIGNS.map(([ink, paint], i) => [labels[i], ink, paint]).map((s) => ({ s, key: rng() })).sort((a, b) => a.key - b.key).map((e) => e.s);
  const ordered = [...level.obstacles].sort((a, b) => a.y - b.y);
  let shopCount = 0;
  for (const o of ordered) {
    if (o.kind === 'predio') {
      const sector = level.sectors.findIndex((s) => o.x + o.w / 2 >= s.x && o.x + o.w / 2 < s.x + s.w && o.y + o.h / 2 >= s.y && o.y + o.h / 2 < s.y + s.h);
      let sign = null;
      if (shopCount++ % 2 === 0) {
        const fit = signs.findIndex((s) => measure(s[0]) + 8 <= o.w);
        if (fit >= 0) [sign] = signs.splice(fit, 1);
      }
      if (o.art === 'farol') paintLighthouse(ctx, o, windows, sector);
      else if (europe) {
        if (!paintEuropeLandmark(ctx,o)) paintEuropeBuilding(ctx,rng,o,sign,windows,sector,level.theme);
      }
      else paintBuilding(ctx, rng, o, sign, windows, sector, level.theme);
      if (shopCount % 4 === 2) paintRoof(ctx, level, o);
    } else if (europe && paintEuropeWaterObstacle(ctx,o)) { /* água já desenhada no eixo do rio */ }
    else if (o.art === 'morro') paintRioRock(ctx, o);
    else if (o.art === 'praia') { /* água já pintada na camada da orla */ }
    else if (o.art === 'mar') {
      // Orla visível no próprio mapa mesmo em telas sem sobra vertical.
      paintWater(ctx, o.x, o.y, o.w, o.h);
      rect(ctx, '#a49e8c', o.x, o.y, o.w, 2);
      rect(ctx, '#606761', o.x, o.y + 2, o.w, 1);
      // Botes atracados desenhados apenas no trecho sólido de água.
      if(o.h>=9)for(let x=o.x+17;x+16<o.x+o.w;x+=76){
        const y=o.y+4;
        rect(ctx,'#438993',x+1,y+4,14,1);
        rect(ctx,'#e5d5ac',x+1,y,12,4);
        rect(ctx,'#546c6d',x+3,y+1,7,2);
        rect(ctx,'#b66b54',x+11,y+1,2,2);
      }
    } else if (o.kind === 'muro') paintWall(ctx, rng, o);
    else if (o.kind === 'carro') paintCar(ctx, rng, o);
    else paintStall(ctx, rng, o);
  }

  if (!level.theme) paintWires(fctx, rng, level);

  const post = rasterize(POST, STREET_PAL, null, false);
  const orelhao = rasterize(ORELHAO, STREET_PAL, PAL.breu, false);
  const props = level.lamps.map((l) => ({ x: Math.round(l.x), y: Math.round(l.y), img: post, ox: -2, oy: -(post.height - 2), lamp: true, sector: l.sector }));

  // dois orelhões encostados em paredes laterais
  const walls = level.obstacles.filter((o) => o.kind === 'predio');
  for (const o of [walls[2], walls[walls.length - 6]].filter(Boolean)) {
    const x = o.x + o.w + 1;
    const y = o.y + o.h - 2;
    if (clearOfObstacles(level, x + 5, y, 1)) props.push({ x, y, img: orelhao, ox: 0, oy: -orelhao.height + 2 });
  }

  const box = rasterize(BREAKER, STREET_PAL, null, false);
  const breakers = level.sectors.map((s, i) => ({
    x: Math.round(s.breaker.x), y: Math.round(s.breaker.y), img: box, ox: -5, oy: -box.height, sector: i,
  }));

  return { level, plan, base, front, windows, puddles, props, breakers };
}
