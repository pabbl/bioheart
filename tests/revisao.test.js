// Regressões de temporização e encerramento da simulação.
import test from 'node:test';
import assert from 'node:assert/strict';
import { step } from '../src/sim/index.js';
import { em, partida, correr, infectar } from './fase.js';

test('cortar de novo logo após o técnico religar abre um apagão que dura', () => {
  const state = partida({ civilians: [em('morador', 20, 20)], cuts: 2, cutSeconds: 60 });
  step(state, [{ type: 'cut', sector: 0 }]);
  const events = correr(state, 50, (now) => now.some((e) => e.type === 'restored'));
  assert.ok(events.some((e) => e.type === 'restored' && e.actorId), 'o técnico religou');
  step(state, [{ type: 'cut', sector: 0 }]);
  correr(state, 1);
  assert.ok(state.dark[0] > 0);
});

test('depois de encerrar, o resto do lote de comandos é ignorado', () => {
  const state = partida({ civilians: [em('morador', 60, 60), em('morador', 200, 20)], doses: 2, stars: [1, 2, 2] });
  infectar(state);
  correr(state, 90, () => !state.actors.some((a) => a.role === 'zombie'));
  const civil = state.actors.find((a) => a.role === 'civil');
  const events = step(state, [{ type: 'finish' }, { type: 'dose', actorId: civil.id }]);
  assert.equal(state.doses, 1);
  assert.ok(!events.some((e) => e.type === 'dosed'));
});
