// Um só jeito de decidir o que um ponto do mundo aciona, para mouse, toque e teclado.
import { sectorAt } from '../sim/index.js';
import { blocked } from '../sim/geometry.js';
import { validTrail } from '../sim/partida.js';
import { specialAvailable } from '../sim/infection.js';

/**
 * @typedef {{kind:'drop',dropId:number,x:number,y:number}|{kind:'civil',actorId:number,x:number,y:number,special?:boolean}
 *   |{kind:'sector',sector:number,x:number,y:number}|{kind:'lure',ok:boolean,x:number,y:number}
 *   |{kind:'trail',ok:boolean,x:number,y:number}|{kind:'burst',actorId:number,x:number,y:number}} Target
 */

const free = (actor) => actor.role === 'civil' && actor.mode !== 'incubating';
const breakerTarget = (level, i) => ({ kind: 'sector', sector: i, x: level.sectors[i].breaker.x, y: level.sectors[i].breaker.y - 6 });
const dropTarget = (d) => ({ kind: 'drop', dropId: d.id, x: d.x, y: d.y - 3 });
const actorTarget = (kind, a) => ({ kind, actorId: a.id, x: a.x, y: a.y - 6 });
const lureTarget = (level, x, y) => ({ kind: 'lure', ok: !blocked(level, x, y), x, y });
const trailTarget = (state, x, y) => ({ kind: 'trail', ok: validTrail(state, x, y), x, y });
const anchor = (target, actor) => ({ ...target, actorId: actor.id });

/** Ator mais perto do ponto (medido no meio do corpo) que passa no filtro. */
export function nearestActor(state, x, y, radius, accept) {
  let best = null;
  let bestD = radius;
  for (const a of state.actors) {
    if (!accept(a)) continue;
    const d = Math.hypot(a.x - x, a.y - 6 - y);
    if (d <= bestD) {
      best = a;
      bestD = d;
    }
  }
  return best;
}

/**
 * Sem habilidade armada: nota no chão, quadro sob o ponto, civil ao alcance (se há dose), chão de
 * um quarteirão aceso. Armada, só o que a habilidade aceita.
 * @returns {Target|null}
 */
export function findTarget(state, x, y, radius, aim = null) {
  if (aim === 'special') {
    if (!specialAvailable(state)) return null;
    const actor = nearestActor(state, x, y, radius, free);
    return actor ? { ...actorTarget('civil', actor), special: true } : null;
  }
  if (aim === 'isca') return lureTarget(state.level, x, y);
  if (aim === 'rastro') return trailTarget(state, x, y);
  if (aim === 'estouro') {
    const zombie = nearestActor(state, x, y, radius * 1.5, (a) => a.role === 'zombie');
    return zombie ? actorTarget('burst', zombie) : null;
  }
  let drop = null;
  let dropD = radius;
  for (const d of state.drops) {
    const dist = Math.hypot(d.x - x, d.y - 3 - y);
    if (dist <= dropD) {
      drop = d;
      dropD = dist;
    }
  }
  if (drop) return dropTarget(drop);
  const { sectors } = state.level;
  const box = sectors.findIndex((s) => Math.abs(x - s.breaker.x) <= 7 && y >= s.breaker.y - 14 && y <= s.breaker.y + 3);
  if (!state.level.noBlackout && box >= 0 && !state.dark[box]) return breakerTarget(state.level, box);
  if (state.doses > 0) {
    const civil = nearestActor(state, x, y, radius, free);
    if (civil) return actorTarget('civil', civil);
  }
  const sector = sectorAt(state.level, x, y);
  return !state.level.noBlackout && sector >= 0 && !state.dark[sector] ? { kind: 'sector', sector, x, y } : null;
}

export function commandFor(target) {
  switch (target?.kind) {
    case 'drop': return { type: 'collect', dropId: target.dropId };
    case 'civil': return { type: 'dose', actorId: target.actorId, ...(target.special ? { special: true } : {}) };
    case 'sector': return { type: 'cut', sector: target.sector };
    case 'lure': return target.ok ? { type: 'ability', id: 'isca', x: target.x, y: target.y } : null;
    case 'burst': return { type: 'ability', id: 'estouro', actorId: target.actorId };
    case 'trail': return target.ok ? { type: 'ability', id: 'rastro', x: target.x, y: target.y } : null;
    default: return null;
  }
}

const reading = (a, b) => Math.floor(a.y / 24) - Math.floor(b.y / 24) || a.x - b.x;

/** Alvos que o Tab percorre, em ordem de leitura: notas, civis (se há dose) e quadros acesos. */
export function listTargets(state, aim = null) {
  if (aim === 'special') return specialAvailable(state) ? state.actors.filter(free).sort(reading)
    .map(actor => ({ ...actorTarget('civil', actor), special: true })) : [];
  if (aim === 'estouro') {
    return state.actors.filter((a) => a.role === 'zombie').sort(reading).map((a) => actorTarget('burst', a));
  }
  if (aim === 'isca') {
    if (state.level.noBlackout) return state.actors.filter(free).sort(reading)
      .map(a => anchor(lureTarget(state.level, a.x, a.y), a)).filter(target => target.ok);
    return state.level.sectors.map((_, i) => breakerTarget(state.level, i))
      .map(({ x, y }) => lureTarget(state.level, x, y + 12)).filter((target) => target.ok);
  }
  if (aim === 'rastro') return state.actors.filter(a => a.role === 'zombie' && !a.dead).sort(reading)
    .map(a => anchor(trailTarget(state, a.x, a.y), a)).filter(target => target.ok);
  const drops = [...state.drops].sort(reading).map(dropTarget);
  const civils = state.doses > 0 ? state.actors.filter(free).sort(reading).map((a) => actorTarget('civil', a)) : [];
  const boxes = state.level.noBlackout ? [] : state.level.sectors.map((_, i) => i).filter((i) => !state.dark[i]).map((i) => breakerTarget(state.level, i));
  return [...drops, ...civils, ...boxes];
}

export const sameTarget = (a, b) => !!a && !!b && a.kind === b.kind && a.actorId === b.actorId
  && a.sector === b.sector && a.dropId === b.dropId && !!a.special === !!b.special
  && (a.actorId !== undefined || !['lure', 'trail'].includes(a.kind) || (a.x === b.x && a.y === b.y));

/** Atualiza a posição de um alvo que se mexe; some se deixou de valer. */
export function refreshTarget(state, target) {
  if (!target) return null;
  if (target.kind === 'sector') return state.level.noBlackout || state.dark[target.sector] ? null : target;
  if (target.kind === 'lure' || target.kind === 'trail') {
    // Mira pelo mouse permanece no chão; Tab acompanha o ator escolhido até confirmar.
    if (target.actorId === undefined) return target.kind === 'lure' ? target : trailTarget(state, target.x, target.y);
    const actor = state.actors.find(a => a.id === target.actorId && !a.dead);
    if (!actor || !(target.kind === 'lure' ? free(actor) : actor.role === 'zombie')) return null;
    return anchor(target.kind === 'lure' ? lureTarget(state.level, actor.x, actor.y) : trailTarget(state, actor.x, actor.y), actor);
  }
  if (target.kind === 'drop') return state.drops.some((d) => d.id === target.dropId) ? target : null;
  const actor = state.actors.find((a) => a.id === target.actorId);
  const valid = actor && (target.kind === 'burst' ? actor.role === 'zombie' : free(actor) && state.doses > 0 && (!target.special || specialAvailable(state)));
  return valid ? { ...target, x: actor.x, y: actor.y - 6 } : null;
}
