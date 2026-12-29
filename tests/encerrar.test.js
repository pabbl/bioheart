import test from 'node:test';
import assert from 'node:assert/strict';
import { step } from '../src/sim/index.js';
import { em, partida, correr, infectar } from './fase.js';

const civis = { civilians: [em('morador', 60, 60), em('morador', 200, 20)], doses: 2, stars: [1, 2, 2] };

test('meta batida, dose sobrando e cadeia morta: o jogador pode encerrar e vence', () => {
  const state = partida(civis);
  infectar(state);
  correr(state, 90, () => !state.actors.some((a) => a.role === 'zombie'));
  assert.equal(state.status, 'playing');
  const events = step(state, [{ type: 'finish' }]);
  assert.equal(state.status, 'won');
  assert.ok(events.some((e) => e.type === 'won' && e.stars === 1));
});

test('com a cadeia viva, encerrar é negado', () => {
  const state = partida(civis);
  infectar(state);
  const events = step(state, [{ type: 'finish' }]);
  assert.equal(state.status, 'playing');
  assert.ok(events.some((e) => e.type === 'denied'));
});

test('sem a meta, encerrar é negado', () => {
  const state = partida(civis);
  const events = step(state, [{ type: 'finish' }]);
  assert.equal(state.status, 'playing');
  assert.ok(events.some((e) => e.type === 'denied'));
});
