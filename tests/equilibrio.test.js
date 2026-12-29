// A primeira estrela exige algum posicionamento; mutações e poderes premiam domínio. Taxas maiores e mais linhas: node tests/equilibrio.js
import test from 'node:test';
import assert from 'node:assert/strict';
import { LEVELS } from '../src/levels/index.js';
import { playMatch, summarize } from './bots.js';

const TREINO = [...Array.from({length: 12}, (_, i) => 101 + i), ...Array.from({length: 8}, (_, i) => 301 + i)];
const medir = (bot, every) =>
  summarize(TREINO.map(seed => playMatch(LEVELS[0], bot, seed, {every})));

test('Feira: a primeira estrela é alcançável; estratégia melhora o surto', () => {
  const simples = medir('estreante', 150);
  const estrategia = medir('criterio', 90);
  for (const s of [simples, estrategia]) {
    assert.equal(s.unfinished, 0, 'partida que não termina');
    assert.ok(s.seconds.max <= 180, 'partida dentro de três minutos');
  }
  assert.ok(simples.winRate >= 0.4 && simples.winRate <= 0.8, `iniciante: ${simples.winRate}`);
  assert.ok(estrategia.winRate >= 0.65, `estratégia: ${estrategia.winRate}`);
  assert.ok(estrategia.converted.p50 >= simples.converted.p50, 'estratégia melhora contágios');
  assert.ok(simples.stars3 <= 0.25, 'três estrelas não são garantidas');
});
