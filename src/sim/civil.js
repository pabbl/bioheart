// Civil: wander -> alert -> flee -> wander; stunned (grito) e incubating (mordida) interrompem.
import { CIVIL, RULES, TICK_RATE, seconds } from './config.js';
import { blocked, canSee, walkClear } from './geometry.js';
import { followPath, goTo, stepToward } from './nav.js';
import { convert, isDark, kindOf } from './infection.js';
import { between, rand } from './rng.js';

const TURNS = [0, 0.7, -0.7, 1.5, -1.5, 2.4, -2.4];

export function updateCivil(state, civil, zombies, events, callers = []) {
  if (civil.mode === 'incubating') {
    if (--civil.t <= 0) convert(state, civil, events);
    return;
  }
  civil.moving = false;
  if (civil.cd > 0) civil.cd--;
  if (civil.mode === 'stunned') {
    if (--civil.t <= 0) calm(civil);
    return;
  }

  if ((state.tick + civil.id) % 6 === 0) {
    const threat = nearestThreat(state, civil, zombies);
    if (threat) alarm(state, civil, threat.x, threat.y, events);
  }

  const kind = CIVIL[civil.type];
  if (kind.heal && civil.cd === 0) heal(state, civil, kind.heal + (civil.bossId === 'sentinela' ? 4 : 0), events);
  if (civil.mode === 'wander' && followCaller(state, civil, callers, kind.walk)) return;
  MODES[civil.mode](state, civil, kind);
}

function heal(state, nurse, reach, events) {
  const patient = state.actors.find((a) => a.role === 'civil' && a.mode === 'incubating'
    && Math.hypot(a.x - nurse.x, a.y - nurse.y) <= reach
    && canSee(state.level, nurse.x, nurse.y, a.x, a.y));
  if (!patient) return;
  calm(patient);
  delete patient.tip;
  delete patient.specialCandidate; // cura cancela a dose; uma futura dose válida ainda pode recrutar
  nurse.cd = seconds(7);
  const { id: actorId, name, x, y } = patient;
  events.push({ type: 'cured', actorId, name, x, y, headline: `${name} recebeu atendimento` });
}

function followCaller(state, civil, callers, speed) {
  const refresh = (state.tick + civil.id) % 12 === 0;
  if (refresh) {
    let best = null;
    let nearest = Infinity;
    for (const caller of callers) {
      if (caller === civil || (caller.role === 'civil' && caller.mode !== 'wander')) continue;
      const distance = Math.hypot(caller.x - civil.x, caller.y - civil.y);
      const reach = (CIVIL[caller.type] ?? kindOf(caller)).draw
        + (caller.role === 'civil' && caller.bossId === 'maestro' ? 8 : 0);
      if (distance <= reach && distance < nearest && canSee(state.level, civil.x, civil.y, caller.x, caller.y)) {
        best = caller;
        nearest = distance;
      }
    }
    if (civil.caller !== best?.id) civil.path.length = 0;
    if (best) civil.caller = best.id;
    else delete civil.caller;
  }

  const caller = callers.find((actor) => actor.id === civil.caller);
  if (!caller || (caller.role === 'civil' && caller.mode !== 'wander')) return false;
  if (caller.role === 'civil' && (state.tick + civil.id * 13) % seconds(4) >= seconds(2)) {
    return false;
  }
  if (Math.hypot(caller.x - civil.x, caller.y - civil.y) <= 5) {
    if (caller.role === 'zombie') return true;
    return false;
  }
  if (walkClear(state.level, civil.x, civil.y, caller.x, caller.y)) {
    civil.path.length = 0;
    stepToward(state.level, civil, caller.x, caller.y, speed / TICK_RATE);
  } else {
    if (refresh && !civil.path.length) goTo(state.level, civil, caller.x, caller.y);
    followPath(state.level, civil, speed / TICK_RATE);
  }
  return true;
}

const MODES = {
  wander(state, civil, kind) {
    if (civil.path.length) {
      if (followPath(state.level, civil, kind.walk / TICK_RATE)) {
        civil.t = seconds(between(state, 0.3, civil.type === 'entregador' ? 0.8 : 2.5));
      }
    } else if (civil.t > 0) {
      civil.t--;
    } else {
      const x = civil.homeX + between(state, -kind.roam, kind.roam);
      const y = civil.homeY + between(state, -kind.roam, kind.roam);
      if (blocked(state.level, x, y) || !goTo(state.level, civil, x, y)) civil.t = 10;
    }
  },

  alert(state, civil) {
    const dx = civil.fromX - civil.x;
    const dy = civil.fromY - civil.y;
    const d = Math.hypot(dx, dy) || 1;
    civil.dirX = dx / d;
    civil.dirY = dy / d;
    if (--civil.t <= 0) {
      civil.mode = 'flee';
      civil.t = seconds(RULES.flee);
    }
  },

  flee(state, civil, kind) {
    const { level } = state;
    const speed = kind.flee * (civil.bossId === 'magnata' ? 1.15 : 1) / TICK_RATE;
    if (!civil.path.length) planEscape(state, civil, kind.reach);
    if (civil.path.length) followPath(level, civil, speed);
    else stepToward(level, civil, 2 * civil.x - civil.fromX, 2 * civil.y - civil.fromY, speed);
    if (--civil.t <= 0) calm(civil);
  },
};

function calm(civil) {
  civil.mode = 'wander';
  delete civil.caller;
  civil.t = 0;
  civil.path.length = 0;
}

function nearestThreat(state, civil, zombies) {
  const inDark = isDark(state, civil.x, civil.y);
  const sight = state.level.noBlackout ? RULES.streetSight : RULES.sightLit;
  let best = null;
  let bestD = Infinity;
  for (const z of zombies) {
    const d = Math.hypot(z.x - civil.x, z.y - civil.y);
    if (d >= bestD || d > sight) continue;
    if (d > RULES.sightDark && (inDark || isDark(state, z.x, z.y))) continue;
    if (!canSee(state.level, civil.x, civil.y, z.x, z.y)) continue;
    best = z;
    bestD = d;
  }
  return best;
}

function alarm(state, civil, x, y, events) {
  civil.fromX = x;
  civil.fromY = y;
  if (civil.mode === 'flee') {
    civil.t = seconds(RULES.flee);
    return;
  }
  if (civil.mode !== 'wander') return;
  startle(civil, x, y, CIVIL[civil.type].reaction);
  if (civil.type === 'guarda' && civil.cd === 0) whistle(state, civil, events);
}

function startle(civil, x, y, delay) {
  civil.fromX = x;
  civil.fromY = y;
  civil.mode = 'alert';
  civil.t = seconds(delay);
  civil.path.length = 0;
}

/** O guarda-noturno avisa quem está perto, mesmo quem não viu nada. */
function whistle(state, guard, events) {
  guard.cd = seconds(RULES.whistleEvery);
  const radius = RULES.whistleRadius + (guard.bossId === 'capitao-cais' ? 8 : 0);
  events.push({ type: 'whistle', actorId: guard.id, x: guard.x, y: guard.y, ...(guard.bossId === 'capitao-cais' ? { radius } : {}) });
  for (const other of state.actors) {
    if (other === guard || other.role !== 'civil' || other.mode !== 'wander') continue;
    if (Math.hypot(other.x - guard.x, other.y - guard.y) <= radius) {
      startle(other, guard.fromX, guard.fromY, 0.2);
    }
  }
}

function planEscape(state, civil, reach) {
  const { level } = state;
  const away = Math.atan2(civil.y - civil.fromY, civil.x - civil.fromX);
  let best = null;
  let bestScore = -Infinity;
  for (const turn of TURNS) {
    const x = civil.x + Math.cos(away + turn) * reach;
    const y = civil.y + Math.sin(away + turn) * reach;
    if (blocked(level, x, y)) continue;
    const detour = walkClear(level, civil.x, civil.y, x, y) ? 0 : reach * 0.4;
    const score = Math.hypot(x - civil.fromX, y - civil.fromY) - detour + rand(state) * 8;
    if (score > bestScore) {
      best = { x, y };
      bestScore = score;
    }
  }
  if (best) goTo(level, civil, best.x, best.y);
}
