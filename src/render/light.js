// Iluminação em resolução de mundo, multiplicada sobre a cena. Halos em degraus com pontilhado.
import { makeCanvas } from './palette.js';
import { BLEED_X, BLEED_Y } from './city.js';
import { GUARD } from '../sim/config.js';

const OUTSIDE = [70, 66, 112];
export const DARK = [28, 38, 98];
export const LIT = [176, 148, 150];
export const WARM = [255, 222, 154];
const HALO_R = 50;
/** Tom de sódio somado depois da multiplicação, no miolo dos halos. */
const TINT = [46, 24, 0];
// Paletas óticas (não alteram o alcance da visão na simulação). A Feira segue
// noturna; Porto é fim de tarde dourado e Rio tem o branco azulado de dia.
const DAY = {
  porto: { lit:[249,222,186], warm:[255,241,211], outside:[218,191,158], spill:[24,18,10], tint:[10,6,2] },
  rio: { lit:[228,242,249], warm:[253,248,227], outside:[211,231,240], spill:[15,15,12], tint:[3,5,4] },
  paris: { lit:[231,234,238], warm:[246,242,222], outside:[212,220,230], spill:[14,12,9], tint:[3,3,4] },
  berlim: { lit:[213,211,201], warm:[248,229,195], outside:[182,195,198], spill:[18,14,8], tint:[8,5,1] },
};
const LEVELS = 4;
const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];

const css = (c) => `rgb(${c[0]},${c[1]},${c[2]})`;

function halo(lamps, x, y) {
  let v = 0;
  for (const lamp of lamps) {
    const dx = x - lamp.x;
    const dy = (y - lamp.y - 2) * 1.25;
    const d = Math.sqrt(dx * dx + dy * dy) / HALO_R;
    if (d < 1) v += (1 - d) ** 1.1;
  }
  return Math.min(1, v);
}

// Degraus firmes, com pontilhado só na passagem de um para o outro.
export function quantize(v, x, y) {
  const scaled = v * LEVELS;
  let step = Math.floor(scaled);
  const rest = scaled - step;
  if (rest > 0.55 && (rest - 0.55) / 0.45 > (BAYER[(x & 3) + (y & 3) * 4] + 0.5) / 16) step++;
  return Math.min(LEVELS, step) / LEVELS;
}

function paintPixels(w, h, colorAt) {
  const canvas = makeCanvas(w, h);
  const ctx = canvas.getContext('2d');
  const image = ctx.createImageData(canvas.width, canvas.height);
  for (let y = 0; y < canvas.height; y++) {
    for (let x = 0; x < canvas.width; x++) {
      const color = colorAt(x, y);
      if (!color) continue;
      const i = (y * canvas.width + x) * 4;
      image.data[i] = color[0];
      image.data[i + 1] = color[1];
      image.data[i + 2] = color[2];
      image.data[i + 3] = 255;
    }
  }
  ctx.putImageData(image, 0, 0);
  return canvas;
}

function buildSector(level, windows, index, day) {
  const s = level.sectors[index];
  const ambient = day?.lit ?? LIT, warm = day?.warm ?? WARM;
  const spillScale = day?.spill ?? [96,66,20], tintScale = day?.tint ?? TINT;
  const lamps = level.lamps.filter((l) => l.sector === index);
  const spillGlass = windows.filter((w) => w.sector === index);
  const warmth = (wx, wy) => {
    let v = halo(lamps, wx, wy);
    for (const w of spillGlass) {
      // luz da janela escorrendo para a calçada
      const dy = wy - (w.y + w.h);
      if (dy >= 0 && dy < 12 && wx >= w.x - 1 - dy / 3 && wx < w.x + w.w + 1 + dy / 3) v = Math.max(v, 0.55 - dy / 30);
    }
    return v;
  };
  const lit = paintPixels(s.w, s.h, (x, y) => {
    const q = quantize(warmth(s.x + x, s.y + y), x, y);
    return ambient.map((c, k) => Math.round(c + (warm[k] - c) * q));
  });
  const box = { x: s.x - HALO_R, y: s.y - HALO_R, w: s.w + HALO_R * 2, h: s.h + HALO_R * 2 };
  const spill = paintPixels(box.w, box.h, (x, y) => {
    const wx = box.x + x;
    const wy = box.y + y;
    if (wx >= s.x && wx < s.x + s.w && wy >= s.y && wy < s.y + s.h) return null;
    const q = quantize(halo(lamps, wx, wy), x, y);
    return q > 0 ? spillScale.map(c => Math.round(c * q)) : null;
  });
  const tint = paintPixels(s.w, s.h, (x, y) => {
    const q = quantize(halo(lamps, s.x + x, s.y + y), x, y);
    return q > 0 ? tintScale.map((c) => Math.round(c * q)) : null;
  });
  return { rect: s, lit, spill, box, tint };
}

/** Distância até o primeiro prédio ou muro na direção (dx,dy), limitada a range. */
function raycast(level, x, y, dx, dy, range) {
  let best = range;
  for (const o of level.obstacles) {
    if (o.kind !== 'predio' && o.kind !== 'muro') continue;
    let near = 0;
    let far = best;
    for (const [from, dir, lo, hi] of [[x, dx, o.x, o.x + o.w], [y, dy, o.y, o.y + o.h]]) {
      if (Math.abs(dir) < 1e-6) {
        if (from <= lo || from >= hi) far = -1;
        continue;
      }
      const a = (lo - from) / dir;
      const b = (hi - from) / dir;
      near = Math.max(near, Math.min(a, b));
      far = Math.min(far, Math.max(a, b));
    }
    if (near < far) best = Math.min(best, near);
  }
  return best;
}

// Preenchimento por linhas inteiras: borda dura, sem serrilhado suavizado.
function fillPixels(ctx, points) {
  const ys = points.map((p) => p[1]);
  for (let y = Math.floor(Math.min(...ys)); y <= Math.ceil(Math.max(...ys)); y++) {
    const cuts = [];
    for (let i = 0; i < points.length; i++) {
      const [ax, ay] = points[i];
      const [bx, by] = points[(i + 1) % points.length];
      if ((ay <= y + 0.5) !== (by <= y + 0.5)) cuts.push(ax + ((y + 0.5 - ay) / (by - ay)) * (bx - ax));
    }
    cuts.sort((a, b) => a - b);
    for (let i = 0; i + 1 < cuts.length; i += 2) {
      const from = Math.round(cuts[i]);
      ctx.fillRect(from, y, Math.round(cuts[i + 1]) - from, 1);
    }
  }
}

function cone(ctx, level, guard, gx, gy, camX, camY, range, color) {
  const half = Math.acos(GUARD.cone);
  const center = Math.atan2(guard.dirY, guard.dirX);
  const points = [[gx - camX, gy - camY - 3]];
  for (let i = 0; i <= 20; i++) {
    const a = center - half + (i / 20) * half * 2;
    const t = raycast(level, gx, gy, Math.cos(a), Math.sin(a), range);
    points.push([gx - camX + Math.cos(a) * t, gy - camY - 3 + Math.sin(a) * t]);
  }
  ctx.fillStyle = color;
  fillPixels(ctx, points);
}

export function buildLight(city) {
  const { level, windows } = city;
  const day = DAY[level.theme];
  const outside = day?.outside ?? OUTSIDE;
  const W = level.w + BLEED_X * 2;
  const H = level.h + BLEED_Y * 2;
  const night = paintPixels(W, H, (x, y) => {
    const wx = x - BLEED_X;
    const wy = y - BLEED_Y;
    const out = Math.max(-wx, wx - level.w + 1, -wy, wy - level.h + 1);
    if (out <= 0) return DARK;
    if (out < 8 && out / 8 < (BAYER[(x & 3) + (y & 3) * 4] + 0.5) / 16) return DARK;
    return outside;
  });
  const sectors = level.sectors.map((_, i) => buildSector(level, windows, i, day));

  return {
    /**
     * @param {number[]} lit 1 ou 0 por quarteirão (já com o pisca do apagão)
     * @param {{actor:any,x:number,y:number,dark:boolean}[]} guards
     */
    compose(ctx, camX, camY, lit, guards) {
      const { width, height } = ctx.canvas;
      ctx.globalCompositeOperation = 'source-over';
      ctx.fillStyle = css(outside);
      ctx.fillRect(0, 0, width, height);
      ctx.drawImage(night, -camX - BLEED_X, -camY - BLEED_Y);
      sectors.forEach((s, i) => {
        if (lit[i]) ctx.drawImage(s.lit, s.rect.x - camX, s.rect.y - camY);
      });
      ctx.globalCompositeOperation = 'lighter';
      sectors.forEach((s, i) => {
        if (lit[i]) ctx.drawImage(s.spill, s.box.x - camX, s.box.y - camY);
      });
      for (const g of guards) {
        const range = GUARD.rangeDark;
        cone(ctx, level, g.actor, g.x, g.y, camX, camY, range + 6, g.dark ? 'rgb(70,70,48)' : 'rgb(22,22,16)');
        cone(ctx, level, g.actor, g.x, g.y, camX, camY, range * 0.72, g.dark ? 'rgb(96,90,60)' : 'rgb(20,18,12)');
      }
      ctx.globalCompositeOperation = 'source-over';
    },
    /** Luz de sódio somada à cena já escurecida. */
    tint(ctx, camX, camY, lit) {
      ctx.globalCompositeOperation = 'lighter';
      sectors.forEach((s, i) => {
        if (lit[i]) ctx.drawImage(s.tint, s.rect.x - camX, s.rect.y - camY);
      });
      ctx.globalCompositeOperation = 'source-over';
    },
  };
}
