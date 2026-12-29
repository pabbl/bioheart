// Fases mínimas para montar cenas com posições exatas.
import { createGame, step, TICK_RATE } from '../src/sim/index.js';

export const em = (type, x, y) => ({ type, count: 1, area: { x, y, w: 0, h: 0 } });

export function fase(extra = {}) {
  return {
    id: 'teste', name: 'Teste', brief: '', seed: 1, w: 240, h: 120,
    obstacles: [],
    sectors: [{ id: 0, name: 'único', x: 0, y: 0, w: 240, h: 120, breaker: { x: 201, y: 105 } }],
    lamps: [],
    civilians: [em('morador', 60, 60)],
    guards: [],
    technicianSpawn: { x: 231, y: 111 },
    doses: 1, cuts: 1, cutSeconds: 10, refundEvery: 100,
    stars: [1, 50, 60],
    ...extra,
  };
}

/** Avança até `segundos`, ou até `ate(eventos, estado)` devolver verdadeiro. Junta os eventos. */
export function correr(state, segundos, ate) {
  const events = [];
  for (let i = 0; i < segundos * TICK_RATE; i++) {
    const now = step(state);
    events.push(...now);
    if (ate?.(now, state)) break;
  }
  return events;
}

/** Infectado já transformado na posição do civil `indice`, pelo caminho normal (dose). */
export function infectar(state, indice = 0) {
  const actor = state.actors[indice];
  step(state, [{ type: 'dose', actorId: actor.id }]);
  correr(state, 3, () => actor.role === 'zombie');
  return actor;
}

export function partida(extra, upgrades, seed) {
  return createGame(fase(extra), upgrades, seed);
}

export const tipos = (events) => events.map((e) => e.type);
