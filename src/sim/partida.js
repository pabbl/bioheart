import { ABILITIES, EVOLUTIONS } from './catalogo.js';
import { RULES, seconds } from './config.js';
import { blocked, canSee } from './geometry.js';
import { canBeInfected, infect, kill } from './infection.js';

const ALERT_MAX = seconds(150) * 20;
const MILESTONES = [
  [25, 'Hospital investiga os primeiros casos'],
  [50, 'Cidade mobiliza a brigada'],
  [75, 'Autoridades preparam o isolamento'],
  [100, 'Cordão sanitário fecha o bairro'],
];

const deny = (events, reason) => events.push({ type: 'denied', reason });

function creditDrop(state, { x, y, value }, events) {
  state.money += value;
  events.push({ type: 'collected', x, y, value });
}

export function collect(state, { dropId }, events) {
  const index = state.drops.findIndex((drop) => drop.id === dropId);
  if (index < 0) return deny(events, 'target');
  const [drop] = state.drops.splice(index, 1);
  creditDrop(state, drop, events);
}

// O clique recolhe imediatamente; sem clique, a nota entra no saldo em um segundo.
// Rodamos depois dos comandos para que o clique no último tick ganhe da automação.
const AUTO_COLLECT = seconds(RULES.dropSeconds - 1);
export function collectDueDrops(state, events) {
  if (!state.drops.length) return;
  state.drops = state.drops.filter(drop => {
    if (--drop.t > AUTO_COLLECT) return true;
    creditDrop(state, drop, events);
    return false;
  });
}

export function evolve(state, { id }, events) {
  const evolution = EVOLUTIONS.find((item) => item.id === id);
  if (!evolution) return deny(events, 'target');
  if (state.evolved[id] || (evolution.requires && !state.evolved[evolution.requires])) return deny(events, 'requires');
  if (state.money < evolution.cost) return deny(events, 'money');
  state.money -= evolution.cost;
  state.evolved[id] = true;
  state.stats.evolutions++;
  events.push({ type: 'evolved', id });
}

// Um rastro só pode nascer em chão livre, ao alcance de um zumbi vivo.
export function validTrail(state, x, y) {
  return Number.isFinite(x) && Number.isFinite(y) && !blocked(state.level, x, y)
    && state.actors.some(a => a.role === 'zombie' && !a.dead && a.life > 0
      && Math.hypot(a.x - x, a.y - y) <= RULES.trailRange
      && canSee(state.level, a.x, a.y, x, y));
}

export const trailRadius = state => RULES.trailRadius + Math.max(state.trailBonus ?? 0, state.evolved?.rastroDenso ? 2 : 0);

export function activateTrail(state, civils, events) {
  const trail = state.trail;
  if (!trail) return;
  const first = civils.find(c => canBeInfected(c)
    && Math.hypot(c.x - trail.x, c.y - trail.y) <= (trail.radius ?? RULES.trailRadius)
    && canSee(state.level, trail.x, trail.y, c.x, c.y));
  if (!first) return;
  state.trail = null;
  infect(first, undefined, state);
  events.push({ type: 'trailHit', actorId: first.id, x: first.x, y: first.y });
}

export function ability(state, { id, x, y, actorId }, events) {
  const entry = ABILITIES.find((item) => item.id === id);
  if (!entry) return deny(events, 'target');
  if (state.cooldown[id] > 0) return deny(events, 'cooldown');
  if (state.money < entry.cost) return deny(events, 'money');

  let zombie;
  if (id === 'isca' && (!Number.isFinite(x) || !Number.isFinite(y) || blocked(state.level, x, y))) {
    return deny(events, 'target');
  }
  if (id === 'rastro' && !validTrail(state, x, y)) return deny(events, 'target');
  if (id === 'estouro') {
    zombie = state.actors.find((actor) => actor.id === actorId && actor.role === 'zombie' && !actor.dead);
    if (!zombie) return deny(events, 'target');
  }

  state.money -= entry.cost;
  state.stats.abilities++;
  state.cooldown[id] = seconds(entry.cooldownSeconds * (state.level.noBlackout && state.evolved.tecnico ? 0.85 : 1));
  if (id === 'isca') {
    state.lure = { x, y, t: seconds(5) };
    for (const actor of state.actors) if (actor.role === 'zombie') actor.path.length = 0;
    events.push({ type: 'ability', id, x, y });
  } else if (id === 'estouro') {
    events.push({ type: 'ability', id, x: zombie.x, y: zombie.y });
    kill(state, zombie, events, RULES.abilityBurst);
  } else if (id === 'rastro') {
    state.trail = { x, y, t: seconds(RULES.trailSeconds), radius: trailRadius(state) };
    events.push({ type: 'ability', id, x, y, radius: state.trail.radius });
  } else if (id === 'pane') {
    state.frenzyTicks = seconds(4);
    events.push({ type: 'ability', id });
  }
}

export function advanceTimers(state) {
  for (const { id } of ABILITIES) {
    if (state.cooldown[id] > 0) state.cooldown[id]--;
  }
  if (state.frenzyTicks > 0) state.frenzyTicks--;
  if (state.trail && --state.trail.t <= 0) state.trail = null;
  if (state.lure && --state.lure.t === 0) {
    state.lure = null;
    for (const actor of state.actors) if (actor.role === 'zombie') actor.path.length = 0;
  }
}

export function advanceAlert(state, conversions, events) {
  const before = state.alert;
  const factor = Math.round((state.evolved.alerta ? 17 : 20) * (state.level.alertRate ?? 1));
  state.alertUnits = Math.min(ALERT_MAX, state.alertUnits + factor * (1 + 45 * conversions));
  state.alert = state.alertUnits / ALERT_MAX;
  for (const [level, headline] of MILESTONES) {
    if (before < level / 100 && state.alert >= level / 100) events.push({ type: 'alert', level, headline });
  }
}
