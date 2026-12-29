// Contágio: o que muda o papel de um ator e o que isso rende ao jogador.
import { BITTEN, CIVIL, DEFENDER, RULES, ZOMBIE, seconds } from './config.js';
import { SPECIALS } from './catalogo.js';
import { canSee, sectorAt } from './geometry.js';

export function isDark(state, x, y) {
  const sector = sectorAt(state.level, x, y);
  return sector >= 0 && state.dark[sector] > 0;
}

export const canBeInfected = (actor) => actor.role === 'civil' && actor.mode !== 'incubating';
/** Quem um zumbi pode morder: civis e defensores armados. Dose, cuspe e Rastro só valem para civis. */
export const canBeBitten = (actor) => canBeInfected(actor)
  || (actor.role === 'guard' && actor.mode !== 'incubating' && !actor.dead);

const RECRUIT = Object.fromEntries(SPECIALS.map(({ id, type, kind }) => [id, { ...ZOMBIE[type], ...kind }]));
/** Números de um infectado: os do tipo, ou os do recruta especial. */
export const kindOf = (zombie) => RECRUIT[zombie.specialId] ?? ZOMBIE[zombie.type];

/** Só uma dose especial pode estar em incubação. Cura libera a escolha, sem repor a dose. */
export const specialAvailable = state => !!state.specialId && !state.specialUsed && state.doses > 0
  && !state.actors.some(a => a.role === 'civil' && a.mode === 'incubating' && a.specialCandidate);

export function infect(civil, delay = RULES.incubation, state) {
  civil.mode = 'incubating';
  civil.t = seconds(delay * (state?.evolved.incubacao ? 0.65 : 1));
  civil.moving = false;
  civil.path.length = 0;
}

export const bitesToFall = (state, guard) => Math.max(1, DEFENDER[guard.type].bites - (state.fangs ?? 0));

/** Uma mordida (ou estouro) interrompe a mira; a última derruba o defensor. */
export function biteGuard(state, guard, events) {
  if (state.tick < (guard.nextBite ?? 0)) return;
  guard.nextBite = state.tick + seconds(BITTEN.every);
  guard.bites = (guard.bites ?? 0) + 1;
  const { id: actorId, x, y } = guard;
  events.push({ type: 'guard-bitten', actorId, x, y });
  if (guard.bites >= bitesToFall(state, guard)) {
    infect(guard, BITTEN.incubation, state);
    return;
  }
  guard.t = Math.max(guard.mode === 'reload' ? guard.t : 0, seconds(BITTEN.stagger));
  guard.mode = 'reload';
}

/** O defensor caído levanta blindado. Não conta para a meta de civis. */
export function convertGuard(state, guard, events) {
  const { id: actorId, type: guardType, x, y } = guard;
  Object.assign(guard, { role: 'zombie', type: 'blindado', mode: 'hunt', life: 1, t: 0, cd: 0, target: -1, path: [] });
  state.stats.guards++;
  events.push({ type: 'guard-converted', actorId, guardType, x, y });
  state.drops.push({ id: actorId, x, y, value: BITTEN.value, t: seconds(RULES.dropSeconds) });
  events.push({ type: 'drop', x, y, value: BITTEN.value });
}

export function convert(state, actor, events) {
  const civilType = actor.type;
  actor.role = 'zombie';
  // Apenas a dose especial escolhida explicitamente pode recrutar.
  const special = actor.specialCandidate && !state.specialUsed
    ? SPECIALS.find(s => s.id === state.specialId) : null;
  delete actor.specialCandidate;
  actor.type = special?.type ?? CIVIL[actor.type].becomes;
  if (special) {
    actor.specialId = special.id;
    state.specialUsed = true;
  }
  actor.mode = 'hunt';
  actor.life = 1;
  actor.t = 0;
  actor.cd = seconds(1);
  actor.target = -1;
  state.converted++;
  const { x, y } = actor;
  const { name } = actor;
  events.push({ type: 'converted', actorId: actor.id, name, x, y, headline: `${name} virou infectado`, ...(special ? { specialId: special.id, civilType } : {}) });
  if (actor.bossId) state.stats.boss = true;
  if (actor.bossId) events.push({ type: 'boss-converted', bossId: actor.bossId, actorId: actor.id, x, y, levelId: state.level.id });
  const value = RULES.dropValue + (state.dropBonus ?? 0) + (actor.tip ?? 0);
  state.drops.push({ id: actor.id, x, y, value, t: seconds(RULES.dropSeconds) });
  events.push({ type: 'drop', x, y, value });
  if (!state.level.noBlackout && state.converted % state.level.refundEvery === 0) {
    state.cuts++;
    events.push({ type: 'refund', x, y });
  }
  const stars = state.level.stars.filter((goal) => state.converted >= goal).length;
  if (stars > state.stars) {
    state.stars = stars;
    events.push({ type: 'star', stars, x, y });
  }
}

export const burstRadius = (state, base = RULES.abilityBurst) => base * (state.evolved.explosao ? 1.35 : 1);

export function inBurst(state, source, other, reach) {
  return canBeBitten(other) && Math.hypot(other.x - source.x, other.y - source.y) <= reach
    && canSee(state.level, source.x, source.y, other.x, other.y);
}

/** Morte de um infectado, por podridão ou tiro. O estufado estoura. */
export function kill(state, zombie, events, radius = ZOMBIE[zombie.type].burst) {
  zombie.dead = true;
  zombie.life = 0;
  const { x, y } = zombie;
  events.push({ type: 'died', actorId: zombie.id, name: zombie.name, x, y });
  if (!radius) return;
  const reach = burstRadius(state, radius);
  events.push({ type: 'burst', actorId: zombie.id, x, y });
  for (const other of state.actors) {
    if (!inBurst(state, zombie, other, reach)) continue;
    if (other.role === 'guard') biteGuard(state, other, events);
    else infect(other, undefined, state);
  }
}
