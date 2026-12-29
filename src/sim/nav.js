// Caminhos e movimento. Invariante que evita ator preso: obstáculos alinhados a CELL e
// RADIUS < CELL/2 fazem de toda posição livre um ponto ligado ao centro da própria célula.
import { CELL } from './config.js';
import { blocked, walkClear } from './geometry.js';

/** Derivado só dos obstáculos; não faz parte do estado da partida. */
const grids = new WeakMap();

const STEPS = [
  [1, 0], [-1, 0], [0, 1], [0, -1],
  [1, 1], [-1, 1], [1, -1], [-1, -1],
];

export function navGrid(level) {
  let grid = grids.get(level);
  if (grid) return grid;
  const cols = Math.floor(level.w / CELL);
  const rows = Math.floor(level.h / CELL);
  const solid = new Uint8Array(cols * rows);
  for (let cy = 0; cy < rows; cy++) {
    for (let cx = 0; cx < cols; cx++) {
      if (blocked(level, (cx + 0.5) * CELL, (cy + 0.5) * CELL)) solid[cy * cols + cx] = 1;
    }
  }
  grid = { cols, rows, solid, parent: new Int32Array(cols * rows), queue: new Int32Array(cols * rows) };
  grids.set(level, grid);
  return grid;
}

function cellOf(grid, x, y) {
  const cx = Math.min(grid.cols - 1, Math.max(0, Math.floor(x / CELL)));
  const cy = Math.min(grid.rows - 1, Math.max(0, Math.floor(y / CELL)));
  return cy * grid.cols + cx;
}

/**
 * Busca em largura do destino até a origem, depois encurta o caminho em trechos retos.
 * @returns {number[]|null} pontos [x,y,x,y,...] ou null se não há caminho
 */
export function findPath(level, ax, ay, bx, by) {
  const grid = navGrid(level);
  const { cols, rows, solid, parent, queue } = grid;
  const start = cellOf(grid, ax, ay);
  const goal = cellOf(grid, bx, by);
  if (solid[start] || solid[goal]) return null;

  parent.fill(-1);
  parent[goal] = goal;
  queue[0] = goal;
  let head = 0;
  let tail = 1;
  while (head < tail && parent[start] === -1) {
    const cell = queue[head++];
    const cx = cell % cols;
    const cy = (cell - cx) / cols;
    for (const [dx, dy] of STEPS) {
      const nx = cx + dx;
      const ny = cy + dy;
      if (nx < 0 || ny < 0 || nx >= cols || ny >= rows) continue;
      const next = ny * cols + nx;
      if (solid[next] || parent[next] !== -1) continue;
      // diagonal não corta quina
      if (dx && dy && (solid[cy * cols + nx] || solid[ny * cols + cx])) continue;
      parent[next] = cell;
      queue[tail++] = next;
    }
  }
  if (parent[start] === -1) return null;

  const points = [];
  for (let cell = start; ; cell = parent[cell]) {
    const cx = cell % cols;
    points.push((cx + 0.5) * CELL, ((cell - cx) / cols + 0.5) * CELL);
    if (cell === goal) break;
  }
  points.push(bx, by);

  const path = [];
  let x = ax;
  let y = ay;
  for (let i = 0; i < points.length; i += 2) {
    let j = i;
    while (j + 2 < points.length && walkClear(level, x, y, points[j + 2], points[j + 3])) j += 2;
    x = points[j];
    y = points[j + 1];
    path.push(x, y);
    i = j;
  }
  return path;
}

/**
 * Anda até `dist` na direção do ponto, deslizando na parede (um eixo por vez).
 * `dist` precisa ser menor que a espessura de um obstáculo (nada atravessa parede).
 * @returns {boolean} chegou
 */
export function stepToward(level, actor, tx, ty, dist) {
  const dx = tx - actor.x;
  const dy = ty - actor.y;
  const d = Math.hypot(dx, dy);
  if (d < 1e-6) return true;
  const k = d <= dist ? 1 : dist / d;
  let moved = false;
  if (dx !== 0 && !blocked(level, actor.x + dx * k, actor.y)) {
    actor.x += dx * k;
    moved = true;
  }
  if (dy !== 0 && !blocked(level, actor.x, actor.y + dy * k)) {
    actor.y += dy * k;
    moved = true;
  }
  actor.dirX = dx / d;
  actor.dirY = dy / d;
  actor.moving = moved;
  return Math.abs(tx - actor.x) < 0.01 && Math.abs(ty - actor.y) < 0.01;
}

/** Segue actor.path. Caminho esgotado ou travado fica vazio. @returns {boolean} acabou */
export function followPath(level, actor, dist) {
  const path = actor.path;
  if (!path.length) return true;
  if (stepToward(level, actor, path[0], path[1], dist)) path.splice(0, 2);
  else if (!actor.moving) path.length = 0;
  return path.length === 0;
}

/** Planeja até (x,y). @returns {boolean} há caminho */
export function goTo(level, actor, x, y) {
  actor.path = findPath(level, actor.x, actor.y, x, y) ?? [];
  return actor.path.length > 0;
}
