import test from 'node:test';
import assert from 'node:assert/strict';
import { createGame, step, TICK_RATE } from '../src/sim/index.js';
import { LEVELS } from '../src/levels/index.js';
import { RULES } from '../src/sim/config.js';
import { ABILITIES, EVOLUTIONS } from '../src/sim/catalogo.js';
import { correr, em, infectar, partida } from './fase.js';

test('a conversão conserva o nome e rende uma nota coletável uma vez', () => {
  const state = partida({ doses: 2, civilians: [em('morador', 20, 20), em('morador', 210, 100)] });
  const [civil] = state.actors;
  step(state, [{ type: 'dose', actorId: civil.id }]);
  const events = correr(state, 1);
  assert.equal(events.find((e) => e.type === 'converted').name, civil.name);
  assert.ok(civil.name);
  const [drop] = state.drops;
  assert.equal(events.find((e) => e.type === 'drop').value, drop.value);
  const collect = { type: 'collect', dropId: drop.id };
  assert.deepEqual(step(state, [collect, collect]).map((e) => e.type), ['collected', 'denied']);
  assert.equal(state.money, drop.value);
});

test('nota é recolhida automaticamente exatamente um segundo após nascer', () => {
  const state = partida({ doses: 2, civilians: [em('morador', 20, 20), em('morador', 210, 100)] });
  step(state, [{ type: 'dose', actorId: 1 }]);
  correr(state, 1, () => state.drops?.length);
  const [drop] = state.drops;
  assert.equal(drop.t, RULES.dropSeconds * TICK_RATE);
  const initial = state.money;
  correr(state, 1 - 1 / TICK_RATE);
  assert.equal(state.money, initial);
  assert.equal(state.drops.length, 1);
  const event = { type: 'collected', x: drop.x, y: drop.y, value: drop.value };
  assert.deepEqual(step(state).filter(e => e.type === 'collected'), [event]);
  assert.equal(state.money, initial + drop.value);
  assert.deepEqual(state.drops, []);
  const stale = { type: 'collect', dropId: drop.id };
  assert.deepEqual(step(state, [stale]), [{ type: 'denied', reason: 'target' }]);
  assert.equal(state.money, initial + drop.value);
});

test('clique no mesmo tick vence a automação e todas as notas vencidas somam uma única vez', () => {
  const state = partida({ doses: 2 });
  const value = RULES.dropValue;
  const due = (RULES.dropSeconds - 1) * TICK_RATE + 1;
  state.drops = [
    { id: 50, x: 50, y: 40, value, t: due },
    { id: 51, x: 80, y: 60, value, t: due },
    { id: 52, x: 90, y: 90, value, t: due + 1 },
  ];
  const collected = events => events.filter(e => e.type === 'collected');
  assert.deepEqual(collected(step(state, [{ type: 'collect', dropId: 50 }])), [
    { type: 'collected', x: 50, y: 40, value },
    { type: 'collected', x: 80, y: 60, value },
  ]);
  assert.equal(state.money, value * 2);
  assert.deepEqual(state.drops.map(d => d.id), [52]);
  assert.deepEqual(collected(step(state)), [{ type: 'collected', x: 90, y: 90, value }]);
  assert.equal(state.money, value * 3);
  assert.deepEqual(state.drops, []);
});

test('nomes são únicos, reproduzíveis e variam com a seed na Feira', () => {
  const [level] = LEVELS;
  const names = (seed) => {
    const state = createGame(level, {}, seed);
    const civis = state.actors.filter((a) => a.role === 'civil');
    assert.equal(civis.length, 54);
    assert.equal(state.totalCivilians, 55);
    assert.equal(state.waitingBoss.role, 'civil');
    return [...civis, state.waitingBoss].map((a) => a.name);
  };
  const first = names(1);
  assert.equal(first.length, 55);
  assert.equal(new Set(first).size, 55);
  assert.deepEqual(first, names(1));
  assert.notDeepEqual(first, names(2));
  assert.ok(level.obstacles.every((o) => [o.x, o.y, o.w, o.h].every((n) => n % 6 === 0)));
});

test('alerta fecha a partida aos 100% e respeita a meta mesmo com doses restantes', () => {
  for (const stars of [0, 1]) {
    const state = partida({ doses: 2 });
    state.stars = stars;
    const events = correr(state, 180);
    assert.deepEqual(events.filter((e) => e.type === 'alert').map((e) => e.level), [25, 50, 75, 100]);
    assert.equal(state.alert, 1);
    assert.equal(state.status, stars ? 'won' : 'lost');
  }
});

const evolve = (id) => ({ type: 'evolve', id });
const ability = (id, target = {}) => ({ type: 'ability', id, ...target });
const denied = (reason) => ({ type: 'denied', reason });
const motionless = (actor) => Object.assign(actor, { t: 1e9, path: [] });

test('os três ramos cobram preço uma vez e exigem o nível anterior', () => {
  for (const branch of ['contagio', 'corpo', 'rua']) {
    const state = partida();
    const chain = EVOLUTIONS.filter((entry) => entry.branch === branch);
    assert.deepEqual(chain.map(({id}) => id), {
      contagio: ['incubacao', 'mordida', 'explosao', 'rastroDenso'],
      corpo: ['vida', 'velocidade', 'resistencia', 'olfato'],
      rua: ['alerta', 'apagao', 'tecnico'],
    }[branch]);
    assert.deepEqual(step(state, [evolve(chain[0].id)]), [denied('money')]);
    state.money = 200;
    assert.deepEqual(step(state, [evolve(chain[2].id)]), [denied('requires')]);
    assert.equal(state.money, 200);
    const events = step(state, [...chain.map(({ id }) => evolve(id)), evolve(chain[0].id), evolve('constructor')]);
    assert.deepEqual(events, [...chain.map(({ id }) => ({ type: 'evolved', id })), denied('requires'), denied('target')]);
    assert.equal(state.money, 200 - chain.reduce((cost, item) => cost + item.cost, 0));
  }
});

test('contágio encurta a incubação, estende a mordida e amplia o estouro', () => {
  const [, , burst] = EVOLUTIONS;
  const radiusTest = (upgraded) => {
    const state = partida({ doses: 2, civilians: [em('morador', 45, 45), em('morador', 200, 100)] });
    const zombie = infectar(state);
    const civil = motionless(state.actors[1]);
    Object.assign(civil, { x: zombie.x + 35, y: zombie.y });
    state.money = 100;
    const upgrades = upgraded ? [evolve('incubacao'), evolve('mordida'), evolve(burst.id)] : [];
    step(state, [...upgrades, ability('estouro', { actorId: zombie.id })]);
    return civil.mode;
  };
  assert.equal(radiusTest(true), 'incubating');
  assert.notEqual(radiusTest(false), 'incubating');

  const biteTest = (upgraded) => {
    const state = partida({ doses: 2, civilians: [em('morador', 45, 45), em('morador', 200, 100)] });
    const zombie = infectar(state);
    const civil = motionless(state.actors[1]);
    Object.assign(civil, { x: zombie.x + 8, y: zombie.y });
    state.money = 100;
    step(state, upgraded ? [evolve('incubacao'), evolve('mordida')] : []);
    return civil;
  };
  assert.notEqual(biteTest(false).mode, 'incubating');
  const bitten = biteTest(true);
  assert.equal(bitten.mode, 'incubating');
  assert.equal(bitten.t, Math.round(2 * TICK_RATE * 0.65));
});

test('vida e velocidade são independentes e os postes não alteram a horda', () => {
  const measure = (ids, dark = false) => {
    const state = partida({ doses: 2, civilians: [em('morador', 45, 45), em('morador', 200, 45)] });
    const zombie = infectar(state);
    state.money = 200;
    state.dark[0] = dark ? 10 : 0;
    const { x, life } = zombie;
    step(state, ids.map(evolve));
    return { rot: life - zombie.life, move: zombie.x - x };
  };
  const base = measure([]);
  const life = measure(['vida']);
  const speed = measure(['vida', 'velocidade']);
  const resist = measure(['vida', 'velocidade', 'resistencia']);
  assert.ok(life.rot < base.rot);
  assert.ok(speed.move > life.move);
  assert.equal(resist.rot, speed.rot);
  assert.equal(measure([], true).move, base.move);
  assert.equal(measure(['vida', 'velocidade', 'resistencia'], true).rot, measure(['vida', 'velocidade'], true).rot);
});

test('rua reduz o avanço do alerta, prolonga cortes e reduz a velocidade do técnico', () => {
  const measure = (ids) => {
    const state = partida();
    state.money = 100;
    step(state, [...ids.map(evolve), { type: 'cut', sector: 0 }]);
    const { alert } = state;
    const [dark] = state.dark;
    correr(state, 2, () => state.actors.some((a) => a.role === 'technician'));
    const technician = state.actors.find((a) => a.role === 'technician');
    const { x, y } = technician;
    step(state);
    return { alert, dark, speed: Math.hypot(x - technician.x, y - technician.y) };
  };
  const base = measure([]);
  const street = measure(['alerta', 'apagao', 'tecnico']);
  assert.ok(street.alert < base.alert);
  assert.ok(street.dark > base.dark);
  assert.ok(street.speed < base.speed);
});

test('isca valida ponto, cobra uma vez, puxa os infectados por 5 s e recarrega', () => {
  const state = partida({ doses: 2, civilians: [em('morador', 90, 65), em('morador', 200, 65)] });
  const zombie = infectar(state);
  const action = ability('isca', { x: 45, y: zombie.y });
  assert.deepEqual(step(state, [action]), [denied('money')]);
  state.money = 100;
  for (const x of [-1, NaN, undefined]) {
    assert.deepEqual(step(state, [ability('isca', { x, y: 60 })]), [denied('target')]);
  }
  assert.equal(state.money, 100);
  const before = zombie.x;
  assert.deepEqual(step(state, [action, action]).map((e) => e.reason ?? e.type), ['ability', 'cooldown']);
  assert.ok(zombie.x < before);
  const rule = ABILITIES.find(({ id }) => id === 'isca');
  assert.equal(state.money, 100 - rule.cost);
  assert.equal(state.lure.t, 5 * TICK_RATE);
  correr(state, 5);
  assert.equal(state.lure, null);
  assert.equal(state.cooldown.isca, (rule.cooldownSeconds - 5) * TICK_RATE);
  correr(state, rule.cooldownSeconds - 5 - 1 / TICK_RATE);
  assert.equal(state.cooldown.isca, 1);
  assert.ok(step(state, [action]).some((event) => event.type === 'ability'));
});

test('estouro exige infectado vivo, sacrifica o alvo e respeita muros', () => {
  const state = partida({
    doses: 2,
    civilians: [em('feirante', 60, 60), em('morador', 195, 100), em('morador', 210, 100)],
    obstacles: [{ kind: 'muro', x: 72, y: 30, w: 6, h: 78 }],
  });
  const zombie = infectar(state);
  const [, near, hidden] = state.actors;
  Object.assign(motionless(near), { x: 56, y: 80 });
  Object.assign(motionless(hidden), { x: 82, y: 60 });
  state.money = 100;
  assert.deepEqual(step(state, [ability('estouro', { actorId: near.id })]), [denied('target')]);
  assert.equal(state.money, 100);
  const events = step(state, [ability('estouro', { actorId: zombie.id })]);
  assert.deepEqual(events.map(({ type }) => type), ['ability', 'died', 'burst']);
  assert.equal(events[1].name, zombie.name);
  assert.equal(events[1].actorId, zombie.id);
  assert.equal(near.mode, 'incubating');
  assert.notEqual(hidden.mode, 'incubating');
  assert.ok(!state.actors.includes(zombie));
});

test('frenesi dura 4 s sem apagar luzes ou mexer no temporizador de um corte', () => {
  const sectors = [
    { id: 0, x: 0, y: 0, w: 120, h: 120, breaker: { x: 100, y: 105 } },
    { id: 1, x: 120, y: 0, w: 120, h: 120, breaker: { x: 201, y: 105 } },
  ];
  const state = partida({ sectors, technicianSpawn: { x: 201, y: 105 } });
  state.money = 100;
  step(state, [{ type: 'cut', sector: 0 }, ability('pane')]);
  assert.deepEqual(state.dark, [10 * TICK_RATE, 0]);
  assert.equal(state.frenzyTicks, 4 * TICK_RATE);
  correr(state, 4 - 1 / TICK_RATE);
  assert.equal(state.frenzyTicks, 1);
  step(state);
  assert.equal(state.frenzyTicks, 0);
  assert.ok(state.dark[0] > 0);
});

test('enfermeiro cura um vizinho incubando e entra em recarga', () => {
  const state = partida({ doses: 2, civilians: [em('morador', 65, 60), em('enfermeiro', 75, 60)] });
  const [patient, nurse] = state.actors.map(motionless);
  const dose = { type: 'dose', actorId: patient.id };
  const events = step(state, [dose]);
  const cured = events.find((e) => e.type === 'cured');
  assert.equal(cured?.name, patient.name);
  assert.equal(cured.actorId, patient.id);
  assert.equal(patient.mode, 'wander');
  assert.ok(nurse.cd > 0);
  assert.ok(!step(state, [dose]).some((e) => e.type === 'cured'));
  assert.equal(patient.mode, 'incubating');
});

test('segurança resiste à primeira mordida e incuba após novo ataque', () => {
  const state = partida({ doses: 2, civilians: [em('morador', 60, 60), em('seguranca', 200, 80)] });
  const zombie = infectar(state);
  const guard = motionless(state.actors[1]);
  Object.assign(guard, { x: zombie.x + 3, y: zombie.y });
  step(state);
  assert.equal(guard.mode, 'wander');
  assert.equal(guard.firstBite, zombie.id);
  state.dark[0] = 120;
  correr(state, 1);
  assert.equal(guard.mode, 'incubating');
});

test('pregador e chamador atraem civis, e o cuspidor infecta além da mordida', () => {
  for (const turned of [false, true]) {
    const state = partida({ doses: 2, civilians: [em('pregador', 60, 60), em('morador', 200, 80)] });
    const caller = turned ? infectar(state) : motionless(state.actors[0]);
    const neighbor = motionless(state.actors[1]);
    Object.assign(neighbor, { x: caller.x + 25, y: caller.y });
    state.dark[0] = 120;
    correr(state, 0.25);
    assert.ok(neighbor.x < 85);
  }

  const state = partida({ doses: 2, civilians: [em('enfermeiro', 60, 60), em('morador', 200, 80)] });
  const spitter = infectar(state);
  const target = motionless(state.actors[1]);
  Object.assign(target, { x: spitter.x + 15, y: spitter.y });
  spitter.cd = 0;
  step(state);
  assert.equal(target.mode, 'incubating');
});

test('brutamontes anda menos e dura mais que um arrastado', () => {
  const measure = (type) => {
    const state = partida({ doses: 2, civilians: [em(type, 60, 60), em('morador', 200, 80)] });
    const zombie = infectar(state);
    const { x, life } = zombie;
    step(state);
    return { x: zombie.x - x, rot: life - zombie.life };
  };
  const tough = measure('seguranca');
  const base = measure('morador');
  assert.ok(tough.x > 0 && tough.x < base.x);
  assert.ok(tough.rot < base.rot);
});

test('uma conversão acelera o alerta e comando malformado é negado', () => {
  const baseline = partida({ doses: 2 });
  const infected = partida({ doses: 2 });
  infectar(infected);
  correr(baseline, infected.tick / TICK_RATE);
  assert.ok(infected.alert > baseline.alert);
  assert.deepEqual(step(baseline, [null, {}, { type: 'ability', id: 'toString' }]), Array(3).fill(denied('target')));
});

test('nota no chão entra no saldo quando a partida acaba', () => {
  const state = partida({ stars: [2, 3, 4], civilians: [em('morador', 30, 30), em('morador', 225, 105)], doses: 1 });
  // A partida termina antes de a nota ser recolhida automaticamente.
  const zombie = infectar(state);
  zombie.life = 0.015;
  const solto = state.drops.reduce((soma, drop) => soma + drop.value, 0);
  assert.ok(solto > 0);
  correr(state, 60, () => state.status !== 'playing');
  assert.equal(state.status, 'lost');
  assert.equal(state.money, solto);
  assert.deepEqual(state.drops, []);
});

test('ruído de fundo atrasa o cordão sanitário dentro dos 180 s', () => {
  const state = partida();
  state.money = 100;
  step(state, [evolve('alerta')]);
  correr(state, 150 - 1 / TICK_RATE);
  assert.equal(state.status, 'playing');
  correr(state, 30);
  assert.equal(state.status, 'lost');
  assert.equal(state.alert, 1);
});
