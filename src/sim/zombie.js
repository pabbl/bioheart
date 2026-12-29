// Infectado: se desgasta, caça o civil mais próximo e morde no contato.
import { RULES, TICK_RATE, ZOMBIE, seconds } from './config.js';
import { blocked, canSee, walkClear } from './geometry.js';
import { followPath, goTo, stepToward } from './nav.js';
import { canBeInfected, infect, kill } from './infection.js';
import { between } from './rng.js';

export function updateZombie(state, zombie, civils, events) {
  const kind = ZOMBIE[zombie.type];
  const longevity = state.evolved.vida ? 1.3 : 1;
  zombie.life -= RULES.fatigue / (seconds(kind.life) * state.lifeMul * longevity);
  if (zombie.life <= 0) {
    kill(state, zombie, events);
    return;
  }
  zombie.moving = false;

  let target = state.lure;
  if (!target) target = huntTarget(state, zombie, civils);
  const speed = (kind.speed * (state.speedMul ?? 1) * (state.frenzyTicks > 0 ? 1.5 : 1) * (state.evolved.velocidade ? 1.25 : 1)) / TICK_RATE;
  if (target) chase(state, zombie, target, speed);
  else wander(state, zombie, speed * RULES.prowl);

  const contact = RULES.contact + (state.biteBonus ?? 0) + (state.evolved.mordida ? 3 : 0);
  for (const civil of civils) {
    if (!canBeInfected(civil) || Math.hypot(civil.x - zombie.x, civil.y - zombie.y) > contact) continue;
    if (canSee(state.level, zombie.x, zombie.y, civil.x, civil.y)) bite(state, zombie, civil);
  }

  if (kind.spit) spit(state, zombie, civils, kind.spit);
  if (kind.scream) scream(state, zombie, civils, kind, events);
}

function huntTarget(state, zombie, civils) {
  let target = civils.find((c) => c.id === zombie.target && canBeInfected(c));
  if (!target || (state.tick + zombie.id) % 10 === 0) target = chooseTarget(state, zombie, civils);
  zombie.target = target ? target.id : -1;

  return target;
}

function bite(state, zombie, civil) {
  if (civil.type === 'seguranca') {
    if (civil.firstBite === undefined) {
      civil.firstBite = zombie.id;
      civil.nextBite = state.tick + seconds(civil.bossId === 'fiscal-fantasma' ? 1.8 : 1);
      return;
    }
    if (civil.firstBite === zombie.id && state.tick < civil.nextBite) return;
  }
  infect(civil, undefined, state);
}

function spit(state, zombie, civils, reach) {
  if (zombie.cd > 0) {
    zombie.cd--;
    return;
  }
  const target = civils.find((civil) => canBeInfected(civil)
    && Math.hypot(civil.x - zombie.x, civil.y - zombie.y) <= reach
    && canSee(state.level, zombie.x, zombie.y, civil.x, civil.y));
  if (!target) return;
  infect(target, undefined, state);
  zombie.cd = seconds(2);
}

function chooseTarget(state, zombie, civils) {
  let best = null;
  let bestScore = Infinity;
  for (const civil of civils) {
    if (!canBeInfected(civil)) continue;
    const d = Math.hypot(civil.x - zombie.x, civil.y - zombie.y);
    if (d >= bestScore) continue;
    const score = canSee(state.level, zombie.x, zombie.y, civil.x, civil.y) ? d : d + 50;
    if (score < bestScore) {
      best = civil;
      bestScore = score;
    }
  }
  return best;
}

function chase(state, zombie, target, speed) {
  const { level } = state;
  // A mutação e os níveis permanentes alcançam o mesmo teto, sem se somar.
  const sense = RULES.sense + Math.max(state.senseBonus ?? 0, state.evolved.olfato ? 12 : 0);
  const near = Math.hypot(target.x - zombie.x, target.y - zombie.y) <= sense;
  zombie.mode = near ? 'hunt' : 'wander';
  const dist = near ? speed : speed * RULES.prowl;
  if (walkClear(level, zombie.x, zombie.y, target.x, target.y)) {
    zombie.path.length = 0;
    stepToward(level, zombie, target.x, target.y, dist);
    return;
  }
  if (!zombie.path.length || (state.tick + zombie.id) % 30 === 0) goTo(level, zombie, target.x, target.y);
  followPath(level, zombie, dist);
}

/** Sem civil livre por perto: arrasta os pés sem rumo. */
function wander(state, zombie, speed) {
  zombie.mode = 'wander';
  if (!zombie.path.length) {
    const x = zombie.x + between(state, -40, 40);
    const y = zombie.y + between(state, -40, 40);
    if (!blocked(state.level, x, y)) goTo(state.level, zombie, x, y);
  }
  followPath(state.level, zombie, speed);
}

function scream(state, zombie, civils, kind, events) {
  if (zombie.cd > 0) {
    zombie.cd--;
    return;
  }
  const heard = civils.filter(
    (c) => canBeInfected(c) && c.mode !== 'stunned' && Math.hypot(c.x - zombie.x, c.y - zombie.y) <= kind.scream,
  );
  if (!heard.length) return;
  zombie.cd = seconds(kind.screamEvery);
  events.push({ type: 'scream', actorId: zombie.id, x: zombie.x, y: zombie.y });
  for (const civil of heard) {
    civil.mode = 'stunned';
    civil.t = seconds(kind.stun);
    civil.moving = false;
    civil.path.length = 0;
  }
}

/** Afasta infectados empilhados para a horda continuar legível. */
export function separate(level, zombies) {
  for (let i = 0; i < zombies.length; i++) {
    for (let j = i + 1; j < zombies.length; j++) {
      const a = zombies[i];
      const b = zombies[j];
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const d = Math.hypot(dx, dy);
      if (d >= 4) continue;
      const px = d > 0 ? (dx / d) * 0.15 : 0.15;
      const py = d > 0 ? (dy / d) * 0.15 : 0;
      nudge(level, a, -px, -py);
      nudge(level, b, px, py);
    }
  }
}

function nudge(level, actor, dx, dy) {
  if (!blocked(level, actor.x + dx, actor.y + dy)) {
    actor.x += dx;
    actor.y += dy;
  }
}
