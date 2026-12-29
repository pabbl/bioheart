import test from 'node:test';
import assert from 'node:assert/strict';
import { LEVELS } from '../src/levels/index.js';
import { campaignStages } from '../src/ui/stages.js';

const states = (best) => campaignStages(LEVELS, best).map((stage) => stage.state);
const win = (stars = 1) => ({ stars, converted: 30 });

test('save novo só abre a primeira fase', () => {
  assert.deepEqual(states({}), ['atual', 'fechada', 'fechada', 'fechada', 'fechada']);
});

test('vitória abre só a fase seguinte; derrota guarda recorde sem abrir nada', () => {
  const stages = campaignStages(LEVELS, { feira: win(), porto: { stars: 0, converted: 12 } });
  assert.deepEqual(stages.map((stage) => stage.state), ['vencida', 'atual', 'fechada', 'fechada', 'fechada']);
  assert.deepEqual(stages.map((stage) => stage.record), [30, 12, 0, 0, 0]);
});

test('vitória antiga fora de ordem continua jogável', () => {
  assert.deepEqual(states({ feira: win(), rio: win(2) }), ['vencida', 'atual', 'vencida', 'fechada', 'fechada']);
});

test('campanha concluída deixa todas abertas', () => {
  assert.deepEqual(states(Object.fromEntries(LEVELS.map(({ id }) => [id, win()]))), Array(5).fill('vencida'));
});
