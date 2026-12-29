// Defensores armados: podem ser derrubados, têm tipos próprios e viram blindados.
import test from 'node:test';
import assert from 'node:assert/strict';
import { step, TICK_RATE } from '../src/sim/index.js';
import { DEFENDER } from '../src/sim/config.js';
import { bitesToFall } from '../src/sim/infection.js';
import { missionsDone } from '../src/sim/missoes.js';
import { LEVELS } from '../src/levels/index.js';
import { nightmareOf } from '../src/levels/pesadelo.js';
import { em, partida, correr, infectar, tipos } from './fase.js';

/** Zumbi colado num defensor parado; os civis ficam longe. */
function contato(type, { upgrades, ...extra } = {}) {
  const state = partida({
    noBlackout: true, civilians: [em('morador', 60, 60), em('morador', 6, 6)], stars: [2, 3, 4],
    guards: [{ path: [{ x: 200, y: 60 }], type }], ...extra,
  }, upgrades);
  const guard = state.actors.find((a) => a.role === 'guard');
  Object.assign(guard, { mode: 'reload', t: 1e9 });
  const zombie = infectar(state);
  Object.assign(zombie, { x: 197, y: 60, path: [], life: 1 });
  Object.assign(guard, { mode: 'patrol', t: 0 });
  return { state, guard, zombie };
}

test('cada tipo cai com o número de mordidas da tabela e vira blindado sem contar para a meta', () => {
  for (const type of Object.keys(DEFENDER)) {
    const { state, guard, zombie } = contato(type);
    const before = state.converted;
    const events = correr(state, 8, (now) => { zombie.life = 1; return tipos(now).includes('guard-converted'); });
    assert.equal(events.filter((e) => e.type === 'guard-bitten').length, DEFENDER[type].bites, type);
    assert.equal(events.filter((e) => e.type === 'shot').length, 0, `${type}: a mordida interrompe a mira`);
    assert.equal(guard.role, 'zombie');
    assert.equal(guard.type, 'blindado');
    assert.equal(state.stats.guards, 1);
    assert.equal(state.converted, before);
    assert.ok(state.drops.some((d) => d.id === guard.id && d.value > 2));
  }
});

test('Presa de aço tira uma mordida por nível, nunca abaixo de uma', () => {
  for (const presa of [0, 1, 2]) {
    const state = partida({}, { presa });
    assert.deepEqual(['atirador', 'vigia', 'choque'].map((type) => bitesToFall(state, { type })),
      [1, Math.max(1, 2 - presa), Math.max(1, 3 - presa)]);
  }
});

test('dose não pega defensor', () => {
  const { state, guard } = contato('vigia', { doses: 2 });
  assert.equal(step(state, [{ type: 'dose', actorId: guard.id }])[0].type, 'denied');
  assert.equal(guard.role, 'guard');
});

/** Fileira de zumbis à frente de um defensor pronto para atirar. */
function mira(type, n, gap) {
  const state = partida({
    noBlackout: true, doses: n, civilians: [...Array.from({ length: n }, (_, i) => em('morador', 40 + i * 20, 20)), em('morador', 6, 110)],
    guards: [{ path: [{ x: 60, y: 90 }], type }], stars: [90, 91, 92],
  });
  const guard = state.actors.find((a) => a.role === 'guard');
  Object.assign(guard, { mode: 'reload', t: 1e9 });
  const targets = state.actors.slice(0, n);
  step(state, targets.map((a) => ({ type: 'dose', actorId: a.id })));
  correr(state, 1);
  targets.forEach((z, i) => Object.assign(z, { x: 74 + i * gap, y: 90, path: [], life: 1 }));
  Object.assign(guard, { mode: 'aim', target: targets[0].id, t: 1, aimFor: 1 });
  return { state, events: step(state) };
}

test('o tiro do choque pega até três zumbis juntos; espalhados, só um', () => {
  assert.equal(mira('choque', 4, 4).events.filter((e) => e.type === 'died').length, 3);
  assert.equal(mira('choque', 4, 14).events.filter((e) => e.type === 'died').length, 1);
  assert.equal(mira('vigia', 4, 4).events.filter((e) => e.type === 'died').length, 1);
});

test('atirador enxerga além do vigia e demora mais para disparar', () => {
  const tempo = (type) => {
    const state = partida({ noBlackout: true, guardAim: 1.5, civilians: [em('morador', 60, 60), em('morador', 6, 6)], guards: [{ path: [{ x: 160, y: 60 }], type }], stars: [90, 91, 92] });
    const guard = state.actors.find((a) => a.role === 'guard');
    Object.assign(guard, { mode: 'reload', t: 1e9 });
    const zombie = infectar(state);
    Object.assign(guard, { mode: 'patrol', t: 0 });
    for (let i = 0; i < 6 * TICK_RATE; i++) {
      Object.assign(zombie, { x: 60, y: 60, path: [], life: 1 });
      if (step(state).some((e) => e.type === 'shot')) return i / TICK_RATE;
    }
    return null;
  };
  assert.equal(tempo('vigia'), null, '100 px é longe demais para o vigia');
  assert.ok(tempo('atirador') >= 2.5);
});

test('blindado aguenta um tiro; com Couraça, dois', () => {
  for (const [armadura, shots] of [[false, 2], [true, 3]]) {
    const { state, guard } = contato('vigia', { doses: 1 });
    correr(state, 8, () => guard.role === 'zombie');
    state.evolved.resistencia = armadura;
    const outro = { ...guard, id: 999, role: 'guard', type: 'vigia', x: 170, y: 60, path: [], bites: 0, route: 0, nextBite: 1e9 };
    state.actors.push(outro);
    let fired = 0;
    while (state.actors.includes(guard) && fired < 9) {
      Object.assign(guard, { life: 1 });
      Object.assign(outro, { mode: 'aim', target: guard.id, t: 1 });
      fired += step(state).filter((e) => e.type === 'shot').length;
    }
    assert.equal(fired, shots);
  }
});

test('Pesadelo deriva da fase: mais defensores, mesma cidade, fase original intacta', () => {
  for (const level of LEVELS) {
    const before = structuredClone(level);
    const hard = nightmareOf(level);
    assert.deepEqual(level, before);
    assert.equal(hard.id, level.id);
    assert.equal(hard.guards.length, level.guards.length + 1);
    assert.equal(hard.guardAlerts.length, hard.guards.length);
    assert.deepEqual([...hard.guardAlerts.slice(0, -1)].sort((a, b) => a - b), hard.guardAlerts.slice(0, -1));
    assert.ok(hard.stars[0] > level.stars[0] && hard.stars[0] < hard.stars[1], level.id);
    assert.ok(new Set(hard.guards.map((g) => g.type)).size >= 2);
  }
});

test('o defensor já derrubado levanta antes de a partida acabar, mesmo sem civil sobrando', () => {
  const { state, guard } = contato('atirador', { civilians: [em('morador', 60, 60), em('morador', 6, 6)], stars: [2, 3, 4], missions: [{ id: 'vigias', n: 1 }] });
  // o último civil vira em 0,2 s; o defensor mordido só levanta depois
  correr(state, 2, () => guard.mode === 'incubating');
  Object.assign(state.actors.find((a) => a.role === 'civil'), { mode: 'incubating', t: 12 });
  const events = correr(state, 8, () => state.status !== 'playing');
  assert.equal(state.status, 'won');
  assert.equal(guard.type, 'blindado');
  assert.ok(tipos(events).indexOf('guard-converted') < tipos(events).indexOf('won'));
  assert.deepEqual(missionsDone(state), ['vigias']);
});
