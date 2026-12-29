import test from 'node:test';
import assert from 'node:assert/strict';
import { createGame, step } from '../src/sim/index.js';
import { LEVELS } from '../src/levels/index.js';
import { BOTS } from './bots.js';

const level = LEVELS[0];

/** Joga com o jogador aleatório e devolve o estado e a lista de eventos. */
function jogar(state, ticks) {
  const play = BOTS.aleatorio();
  const events = [];
  for (let i = 0; i < ticks; i++) events.push(...step(state, state.tick % 30 === 1 ? play(state) : []));
  return { state, events };
}

const retrato = ({ state, events }) => {
  const { level: _, ...resto } = state;
  return JSON.stringify([resto, events]);
};

function congelar(value) {
  if (typeof value === 'object' && value !== null) Object.values(value).forEach(congelar);
  return Object.freeze(value);
}

test('mesma seed e mesmos comandos repetem a partida', () => {
  const uma = jogar(createGame(level, undefined, 77), 3600);
  const outra = jogar(createGame(level, undefined, 77), 3600);
  assert.ok(uma.events.length > 10);
  assert.equal(retrato(uma), retrato(outra));
});

test('outra seed dá outra partida; sem seed vale a da fase', () => {
  assert.notEqual(retrato(jogar(createGame(level, undefined, 1), 600)), retrato(jogar(createGame(level, undefined, 2), 600)));
  assert.equal(retrato(jogar(createGame(level), 600)), retrato(jogar(createGame(level, undefined, level.seed), 600)));
});

test('o estado é dado puro: clonar no meio não muda o que vem depois', () => {
  const original = jogar(createGame(level, undefined, 5), 900).state;
  const { level: _, ...dados } = original;
  const copia = { ...JSON.parse(JSON.stringify(dados)), level };
  const play = (state) => {
    const events = [];
    const bot = BOTS.criterio();
    for (let i = 0; i < 900; i++) events.push(...step(state, state.tick % 30 === 1 ? bot(state) : []));
    return { state, events };
  };
  assert.equal(retrato(play(original)), retrato(play(copia)));
});

test('reiniciar começa do zero, sem estado compartilhado e sem mudar a fase', () => {
  const imutavel = congelar(structuredClone(level));
  const inicial = retrato({ state: createGame(imutavel, undefined, 9), events: [] });
  const primeira = createGame(imutavel, { fuse: 1, strain: 1, longdark: 1, dose: 1 }, 9);
  jogar(primeira, 3000);
  const nova = createGame(imutavel, undefined, 9);
  assert.equal(retrato({ state: nova, events: [] }), inicial);
  assert.notEqual(nova.actors, primeira.actors);
  assert.notEqual(nova.dark, primeira.dark);
});

test('não depende de Math.random nem do relógio', (t) => {
  const proibido = () => {
    throw new Error('fonte não determinística');
  };
  t.mock.method(Math, 'random', proibido);
  t.mock.method(Date, 'now', proibido);
  t.mock.method(performance, 'now', proibido);
  assert.ok(jogar(createGame(level, undefined, 3), 1800).events.length > 0);
});
