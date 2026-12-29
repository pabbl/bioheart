// Jogadores automáticos. Só enxergam o estado (o que um jogador vê) e só agem por comandos.
import { ABILITIES, EVOLUTIONS } from '../src/sim/catalogo.js';
import { canSee, createGame, sectorAt, step, TICK_RATE } from '../src/sim/index.js';

const free = (state) => state.actors.filter((a) => a.role === 'civil' && a.mode !== 'incubating');
const infected = (state) => state.actors.filter((a) => a.role === 'zombie' || a.mode === 'incubating');
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

/** O civil com mais gente em volta, longe de vigia. */
function bestTarget(state) {
  const civils = free(state);
  const guards = state.actors.filter((a) => a.role === 'guard');
  let best = null;
  let bestScore = -Infinity;
  for (const c of civils) {
    const around = civils.filter((o) => o !== c && dist(o, c) < 36 && canSee(state.level, c.x, c.y, o.x, o.y)).length;
    const exposed = guards.some((g) => dist(g, c) < 70 && canSee(state.level, g.x, g.y, c.x, c.y));
    const nurse = civils.some((o) => o !== c && o.type === 'enfermeiro' && o.cd === 0
      && dist(o, c) <= 16 && canSee(state.level, c.x, c.y, o.x, o.y));
    const score = around - (exposed ? 3 : 0) - (nurse ? 6 : 0)
      + (c.type === 'enfermeiro' || c.type === 'pregador' ? 1 : 0);
    if (score > bestScore) {
      best = c;
      bestScore = score;
    }
  }
  return best;
}

/** O melhor quarteirão aceso para cortar agora, com nota infectados x presas. */
function bestCut(state) {
  const { sectors } = state.level;
  const count = sectors.map(() => ({ sick: 0, prey: 0 }));
  // rua fora de quarteirão (-1) não conta
  for (const a of infected(state)) {
    const where = count[sectorAt(state.level, a.x, a.y)];
    if (where) where.sick++;
  }
  for (const a of free(state)) {
    const where = count[sectorAt(state.level, a.x, a.y)];
    if (where) where.prey++;
  }
  let sector = -1;
  let score = 0;
  count.forEach(({ sick, prey }, i) => {
    const value = state.dark[i] ? 0 : Math.min(sick, 4) * Math.min(prey, 8);
    if (value > score) {
      sector = i;
      score = value;
    }
  });
  return { sector, score };
}

function strategy(state) {
  const commands = state.drops.map(({ id }) => ({ type: 'collect', dropId: id }));
  let budget = state.money + state.drops.reduce((sum, drop) => sum + drop.value, 0);
  const civils = free(state);
  const active = infected(state);
  const zombies = active.filter((actor) => actor.role === 'zombie');
  const { sector, score } = bestCut(state);
  const cut = state.cuts > 0 && score >= 4;
  if (cut) commands.push({ type: 'cut', sector });

  if (!active.length && state.doses > 0) {
    const target = bestTarget(state);
    if (target) {
      const where = sectorAt(state.level, target.x, target.y);
      commands.push({ type: 'dose', actorId: target.id });
      if (state.cuts > 0 && state.dark[where] === 0) commands.push({ type: 'cut', sector: where });
    }
  }

  const crowd = (point, reach) => civils.filter((civil) => dist(civil, point) <= reach
    && canSee(state.level, point.x, point.y, civil.x, civil.y)).length;
  if (zombies.length) {
    const [lure, burst, frenzy, trail] = ['isca', 'estouro', 'pane', 'rastro'].map(id => ABILITIES.find(a => a.id === id));
    const ready = (action) => state.cooldown[action.id] === 0 && budget >= action.cost;
    const cast = (action, target = {}) => {
      commands.push({ type: 'ability', id: action.id, ...target });
      budget -= action.cost;
    };
    const radius = state.evolved.explosao ? 40.5 : 30;
    const candidate = zombies.find((z) => crowd(z, radius) >= (z.life < 0.25 ? 3 : 5));
    const bait = civils.find((civil) => crowd(civil, 22) >= 4 && zombies.some((z) => {
      const distance = dist(z, civil);
      return distance > 22 && distance < 54 && canSee(state.level, z.x, z.y, civil.x, civil.y);
    }));

    const trailPoint = civils.find(c => zombies.some(z => dist(c, z) > 10 && dist(c, z) <= 20
      && canSee(state.level, z.x, z.y, c.x, c.y)));
    if (candidate && ready(burst)) cast(burst, { actorId: candidate.id });
    else if (zombies.length >= 4 && civils.length >= 4 && ready(frenzy)) cast(frenzy);
    else if (!state.lure && bait && ready(lure) && budget >= lure.cost + 10) cast(lure, { x: bait.x, y: bait.y });
    else if (trailPoint && ready(trail) && budget >= trail.cost + 10) cast(trail, { x: trailPoint.x, y: trailPoint.y });
  }

  for (const id of ['incubacao', 'vida', 'mordida', 'velocidade', 'alerta', 'apagao', 'resistencia', 'explosao', 'tecnico']) {
    const evolution = EVOLUTIONS.find((entry) => entry.id === id);
    if (!state.evolved[id] && (!evolution.requires || state.evolved[evolution.requires]) && budget >= evolution.cost) {
      commands.push({ type: 'evolve', id });
      break;
    }
  }
  if (!active.length && state.stars > 0
    && commands.every((command) => command.type !== 'dose')) commands.push({ type: 'finish' });
  return commands;
}

/**
 * Cada estratégia recebe o estado e devolve comandos. `every` é o tempo de reação em ticks.
 * @type {Record<string, () => (state:any) => any[]>}
 */
export const BOTS = {
  /** nunca corta; solta as duas doses logo, em duas aglomerações */
  semCorte: () => (state) => {
    const target = state.doses > 0 && bestTarget(state);
    return target ? [{ type: 'dose', actorId: target.id }] : [];
  },

  /** nunca corta; guarda a segunda dose para quando a cadeia morrer */
  semCorteePaciente: () => (state) => {
    if (state.doses === 0 || infected(state).length > 0) return [];
    const target = bestTarget(state);
    return target ? [{ type: 'dose', actorId: target.id }] : [];
  },

  /** Investe na cadeia, protege focos e usa habilidades conforme a concentração. */
  criterio: () => strategy,

  /** gasta corte em quarteirão sorteado assim que pode */
  aleatorio: () => {
    let n = 0;
    return (state) => {
      const commands = [];
      if (state.doses > 0 && infected(state).length === 0) {
        const target = bestTarget(state);
        if (target) commands.push({ type: 'dose', actorId: target.id });
      }
      n = (n * 75 + 74) % 65537;
      const sector = n % state.level.sectors.length;
      if (state.cuts > 0 && !state.dark[sector]) commands.push({ type: 'cut', sector });
      return commands;
    };
  },
};

const LIMIT = 400 * TICK_RATE;

/** Joga uma partida inteira. `finished` falso significa partida que não terminou. */
export function playMatch(level, bot, seed, { upgrades, every = TICK_RATE / 2, onTick } = {}) {
  const state = createGame(level, upgrades, seed);
  const play = BOTS[bot]();
  while (state.status === 'playing' && state.tick < LIMIT) {
    step(state, state.tick % every === 1 % every ? play(state) : []);
    onTick?.(state);
  }
  return {
    finished: state.status !== 'playing',
    won: state.status === 'won',
    stars: state.stars,
    converted: state.converted,
    seconds: state.tick / TICK_RATE,
  };
}

export function summarize(results) {
  const n = results.length;
  const sorted = (key) => results.map((r) => r[key]).sort((a, b) => a - b);
  const at = (key, q) => sorted(key)[Math.min(n - 1, Math.floor(q * n))];
  const wins = results.filter((r) => r.won);
  return {
    n,
    unfinished: results.filter((r) => !r.finished).length,
    winRate: wins.length / n,
    stars2: results.filter((r) => r.stars >= 2).length / n,
    stars3: results.filter((r) => r.stars >= 3).length / n,
    converted: { p10: at('converted', 0.1), p50: at('converted', 0.5), p90: at('converted', 0.9) },
    seconds: { min: at('seconds', 0), p10: at('seconds', 0.1), p50: at('seconds', 0.5), p90: at('seconds', 0.9), max: at('seconds', 1) },
    winSeconds: wins.length ? wins.map((r) => r.seconds).sort((a, b) => a - b)[Math.floor(wins.length / 2)] : 0,
  };
}
BOTS.estreante = () => (s) => {
  if (s.actors.some(a => a.role === 'zombie' || a.mode === 'incubating')) return [];
  if (!s.doses) return s.stars ? [{type: 'finish'}] : [];
  const civils = s.actors.filter(a => a.role === 'civil');
  let target, largest = 0;
  for (const c of civils) {
    const count = civils.filter(o => Math.hypot(c.x - o.x, c.y - o.y) < 23).length;
    if (count > largest) { largest = count; target = c; }
  }
  return target ? [{type: 'dose', actorId: target.id}] : [];
};
