// API da simulação (ver src/contrato.js). Sem DOM, relógio ou Math.random.
import { CIVIL, RULES, TECH, TICK_RATE, UPGRADE_EFFECT, seconds } from './config.js';
import { blocked, canSee, sectorAt } from './geometry.js';
import { canBeInfected, infect, kindOf, specialAvailable } from './infection.js';
import { updateCivil } from './civil.js';
import { separate, updateZombie } from './zombie.js';
import { updateGuard, updateTechnician } from './defenders.js';
import { nameCivilians } from './nomes.js';
import { ABILITIES, SPECIALS } from './catalogo.js';
import { ability, activateTrail, advanceAlert, advanceTimers, collect, collectDueDrops, evolve } from './partida.js';
import { between } from './rng.js';
import { reserveBoss, deployBoss } from './arrivals.js';

export { TICK_RATE, canSee, sectorAt };

/**
 * @param {import('../contrato.js').LevelDef} level  só é lido
 * @param {Partial<import('../contrato.js').Upgrades>} [upgrades]
 * @param {number} [seed]
 * @param {string|null} [equippedSpecialId]  recruta desbloqueado no save, ou nenhum
 * @returns {import('../contrato.js').GameState}
 *
 * Campos além do contrato: cutTicks (duração de um corte), lifeMul (Cepa persistente),
 * nextId, techWait. Nos atores: t, cd, path, target, homeX/Y, fromX/Y, route, wp.
 */
export function createGame(level, upgrades = {}, seed = level.seed, equippedSpecialId = null) {
  const up = { fuse: 0, strain: 0, longdark: 0, dose: 0, rastroDenso: 0, olfato: 0, presa: 0, saque: 0, ...upgrades };
  const rank = value => Number.isInteger(value) ? Math.max(0, Math.min(2, value)) : 0;
  const trailRank = rank(up.rastroDenso), senseRank = rank(up.olfato);
  const state = {
    tick: 0,
    rng: seed >>> 0,
    status: 'playing',
    actors: [],
    dark: level.sectors.map(() => 0),
    doses: level.doses + up.dose,
    cuts: level.noBlackout ? 0 : level.cuts + up.fuse,
    converted: 0,
    specialId: SPECIALS.some(s => s.id === equippedSpecialId) ? equippedSpecialId : null,
    specialUsed: false,
    money: 0,
    drops: [],
    evolved: { ...(trailRank === 2 ? {rastroDenso:true} : {}), ...(senseRank === 2 ? {olfato:true} : {}) },
    cooldown: Object.fromEntries(ABILITIES.map(({ id }) => [id, 0])),
    trail: null,
    lure: null,
    frenzyTicks: 0,
    activeRoutes: 0,
    containmentArrived: false,
    bossArrived: false,
    waitingBoss: null,
    alert: 0,
    alertUnits: 0,
    totalCivilians: 0,
    stars: 0,
    level,
    cutTicks: seconds(level.cutSeconds * (1 + UPGRADE_EFFECT.longdark * up.longdark)),
    lifeMul: 1 + UPGRADE_EFFECT.strain * up.strain,
    biteBonus: level.noBlackout ? UPGRADE_EFFECT.biteRange * up.fuse : 0,
    speedMul: level.noBlackout ? 1 + UPGRADE_EFFECT.hordeSpeed * up.longdark : 1,
    trailBonus: UPGRADE_EFFECT.trailRangeBonus * trailRank,
    senseBonus: UPGRADE_EFFECT.senseRangeBonus * senseRank,
    fangs: rank(up.presa),
    dropBonus: rank(up.saque),
    // o que as missões da fase precisam saber
    stats: { guards: 0, boss: false, abilities: 0, evolutions: 0, doses: 0 },
    nextId: 1,
    techWait: 0,
  };
  for (const group of level.civilians) {
    for (let i = 0; i < group.count; i++) {
      const { x, y } = spawnPoint(state, group.area);
      const civil = addActor(state, 'civil', group.type, x, y, 'wander');
      civil.t = Math.floor(between(state, 0, seconds(2)));
      state.totalCivilians++;
    }
  }
  nameCivilians(state, seed);
  reserveBoss(state);
  deployGuards(state);
  return state;
}

// Uma patrulha no início da Feira; reforços chegam conforme o cordão se mobiliza.
function deployGuards(state, events) {
  const { guards, guardAlerts } = state.level;
  while (state.activeRoutes < guards.length) {
    const route = state.activeRoutes;
    if (state.alert < (guardAlerts?.[route] ?? 0)) break;
    const { path: [{ x, y }], type = 'vigia' } = guards[route];
    const guard = addActor(state, 'guard', type, x, y, 'patrol');
    guard.route = route;
    state.activeRoutes++;
    if (events && route > 0 && state.level.vehicle && !state.containmentArrived) {
      state.containmentArrived = true;
      events.push({ type: 'containment-arrival', actorId: guard.id, route, x, y, levelId: state.level.id, vehicle: state.level.vehicle });
    }
  }
}

function addActor(state, role, type, x, y, mode) {
  const actor = {
    id: state.nextId++, role, type, x, y, dirX: 0, dirY: 1, moving: false, mode, life: 1,
    t: 0, cd: 0, path: [], target: -1, homeX: x, homeY: y, fromX: x, fromY: y, route: -1, wp: 0,
  };
  state.actors.push(actor);
  return actor;
}

function spawnPoint(state, area) {
  for (let attempt = 0; attempt < 200; attempt++) {
    const x = between(state, area.x, area.x + area.w);
    const y = between(state, area.y, area.y + area.h);
    if (!blocked(state.level, x, y)) return { x, y };
  }
  throw new Error(`Fase ${state.level.id}: área de civis sem espaço livre`);
}

/**
 * Avança 1 tick (1/60 s). Partida encerrada não anda.
 * @param {import('../contrato.js').GameState} state
 * @param {import('../contrato.js').Command[]} [commands]
 * @returns {import('../contrato.js').GameEvent[]}
 */
export function step(state, commands = []) {
  const events = [];
  if (state.status !== 'playing') return events;

  const { converted } = state;
  const { guards: turned } = state.stats;
  advanceTimers(state);
  restorePower(state, events);
  for (const command of commands) {
    apply(state, command, events);
    if (state.status !== 'playing') return events;
  }
  collectDueDrops(state, events);
  callTechnician(state);

  const civils = state.actors.filter((a) => a.role === 'civil');
  const infected = state.actors.filter((a) => a.role === 'zombie' && !a.dead);
  const callers = [
    ...infected.filter((actor) => kindOf(actor).draw),
    ...civils.filter((actor) => CIVIL[actor.type].draw),
  ];
  for (const civil of civils) updateCivil(state, civil, infected, events, callers);
  activateTrail(state, civils, events);

  const zombies = state.actors.filter((a) => a.role === 'zombie' && !a.dead);
  const prey = [...civils, ...state.actors.filter((a) => a.role === 'guard')];
  for (const zombie of zombies) if (!zombie.dead) updateZombie(state, zombie, prey, events);
  separate(state.level, zombies);

  for (const actor of state.actors) {
    if (actor.role === 'guard') updateGuard(state, actor, zombies, events);
    else if (actor.role === 'technician') updateTechnician(state, actor, events);
  }

  state.actors = state.actors.filter((a) => !a.dead);
  state.tick++;
  advanceAlert(state, state.converted - converted + state.stats.guards - turned, events);
  deployGuards(state, events);
  deployBoss(state, events);
  judge(state, events);
  return events;
}

function restorePower(state, events) {
  state.dark.forEach((left, sector) => {
    if (left === 0) return;
    state.dark[sector] = left - 1;
    if (left === 1) {
      const { x, y } = state.level.sectors[sector].breaker;
      events.push({ type: 'restored', sector, x, y });
    }
  });
}

const COMMANDS = {
  collect,
  evolve,
  ability,
  dose(state, { actorId, special = false }, events) {
    const actor = state.actors.find((a) => a.id === actorId);
    if (state.doses <= 0 || !actor || !canBeInfected(actor) || typeof special !== 'boolean' || (special && !specialAvailable(state))) {
      events.push({ type: 'denied', reason: 'target', actorId });
      return;
    }
    state.doses--;
    state.stats.doses++;
    if (special) actor.specialCandidate = true;
    infect(actor, RULES.doseIncubation, state);
    events.push({ type: 'dosed', actorId, x: actor.x, y: actor.y, ...(special ? { special: true } : {}) });
  },

  cut(state, { sector }, events) {
    if (state.level.noBlackout || state.cuts <= 0 || !Number.isInteger(sector) || state.dark[sector] !== 0) {
      events.push({ type: 'denied', reason: 'target', sector });
      return;
    }
    state.cuts--;
    state.dark[sector] = Math.round(state.cutTicks * (state.evolved.apagao ? 1.4 : 1));
    const { x, y } = state.level.sectors[sector].breaker;
    events.push({ type: 'cut', sector, x, y });
  },

  /** Desistir das doses que sobraram, com a meta batida e a cadeia morta. */
  finish(state, _command, events) {
    if (state.stars === 0 || spreading(state)) {
      events.push({ type: 'denied', reason: 'requires' });
      return;
    }
    end(state, events);
  },
};

const spreading = (state) => state.actors.some((a) => a.role === 'zombie' || a.mode === 'incubating');

function end(state, events) {
  // nota que ficou no chão não se perde com o fim da partida
  for (const { value } of state.drops) state.money += value;
  state.drops = [];
  state.status = state.stars > 0 ? 'won' : 'lost';
  events.push({ type: state.status, stars: state.stars });
}

function apply(state, command, events) {
  if (typeof command?.type === 'string' && Object.hasOwn(COMMANDS, command.type)) {
    COMMANDS[command.type](state, command, events);
  } else {
    events.push({ type: 'denied', reason: 'target' });
  }
}

/** O técnico sai da base algum tempo depois de um quadro cair. */
function callTechnician(state) {
  if (!state.dark.some((left) => left > 0) || state.actors.some((a) => a.role === 'technician')) {
    state.techWait = 0;
    return;
  }
  if (++state.techWait < seconds(TECH.delay)) return;
  state.techWait = 0;
  const { x, y } = state.level.technicianSpawn;
  addActor(state, 'technician', 'tecnico', x, y, 'walk');
}

/** A partida acaba quando nada mais pode acontecer. */
function judge(state, events) {
  if (state.alert >= 1) {
    end(state, events);
    return;
  }
  // defensor mordido ainda vai levantar: a missão e o dinheiro dele contam
  if (state.actors.some((a) => a.role === 'guard' && a.mode === 'incubating')) return;
  const civilLeft = state.actors.some((a) => a.role === 'civil');
  if (civilLeft) {
    if (spreading(state)) return;
    if (state.doses > 0 && state.stars < 3) return;
  }
  end(state, events);
}
