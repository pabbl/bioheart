// Geometria pura sobre os retângulos da fase.
import { RADIUS } from './config.js';

const BLOCKS_SIGHT = new Set(['predio', 'muro']);

/** O segmento atravessa o interior do retângulo? Encostar na borda não conta. */
function crosses(ax, ay, bx, by, x0, y0, x1, y1) {
  let near = 0;
  let far = 1;
  const dx = bx - ax;
  const dy = by - ay;
  if (dx === 0) {
    if (ax <= x0 || ax >= x1) return false;
  } else {
    const a = (x0 - ax) / dx;
    const b = (x1 - ax) / dx;
    near = Math.max(near, Math.min(a, b));
    far = Math.min(far, Math.max(a, b));
  }
  if (dy === 0) {
    if (ay <= y0 || ay >= y1) return false;
  } else {
    const a = (y0 - ay) / dy;
    const b = (y1 - ay) / dy;
    near = Math.max(near, Math.min(a, b));
    far = Math.min(far, Math.max(a, b));
  }
  return near < far;
}

/** Linha de visão: só prédios e muros tapam. */
export function canSee(level, ax, ay, bx, by) {
  for (const o of level.obstacles) {
    if (BLOCKS_SIGHT.has(o.kind) && crosses(ax, ay, bx, by, o.x, o.y, o.x + o.w, o.y + o.h)) return false;
  }
  return true;
}

/** Um ator centrado em (x,y) invade obstáculo ou sai do mundo? */
export function blocked(level, x, y) {
  if (x < RADIUS || y < RADIUS || x > level.w - RADIUS || y > level.h - RADIUS) return true;
  for (const o of level.obstacles) {
    if (x + RADIUS > o.x && x - RADIUS < o.x + o.w && y + RADIUS > o.y && y - RADIUS < o.y + o.h) return true;
  }
  return false;
}

/** Um ator consegue ir de a até b em linha reta? As pontas precisam estar livres. */
export function walkClear(level, ax, ay, bx, by) {
  for (const o of level.obstacles) {
    if (crosses(ax, ay, bx, by, o.x - RADIUS, o.y - RADIUS, o.x + o.w + RADIUS, o.y + o.h + RADIUS)) return false;
  }
  return true;
}

/** Índice do quarteirão que contém o ponto, -1 se nenhum. */
export function sectorAt(level, x, y) {
  return level.sectors.findIndex((s) => x >= s.x && x < s.x + s.w && y >= s.y && y < s.y + s.h);
}
