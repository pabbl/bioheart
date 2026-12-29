import test from 'node:test';
import assert from 'node:assert/strict';
import { canSee, sectorAt, step } from '../src/sim/index.js';
import { correr, em, fase, infectar, partida, tipos } from './fase.js';

const parede = (kind) => fase({ obstacles: [{ kind, x: 96, y: 30, w: 12, h: 60 }] });

test('prédio e muro tapam a visão; carro e barraca não', () => {
  for (const kind of ['predio', 'muro']) assert.equal(canSee(parede(kind), 60, 60, 150, 60), false, kind);
  for (const kind of ['carro', 'barraca']) assert.equal(canSee(parede(kind), 60, 60, 150, 60), true, kind);
});

test('passar rente à parede não tapa a visão', () => {
  const level = parede('predio');
  assert.equal(canSee(level, 60, 30, 150, 30), true);
  assert.equal(canSee(level, 60, 10, 150, 20), true);
  assert.equal(canSee(level, 96, 0, 96, 120), true);
});

test('sectorAt devolve -1 fora de quarteirão e não sobrepõe bordas', () => {
  const level = fase({
    sectors: [
      { id: 0, name: 'a', x: 0, y: 0, w: 100, h: 120, breaker: { x: 9, y: 9 } },
      { id: 1, name: 'b', x: 100, y: 0, w: 100, h: 120, breaker: { x: 109, y: 9 } },
    ],
  });
  assert.equal(sectorAt(level, 99.9, 10), 0);
  assert.equal(sectorAt(level, 100, 10), 1);
  assert.equal(sectorAt(level, 210, 10), -1);
});

/** Um civil parado em (ax,60) e um infectado colocado em (bx,60). */
function cena(ax, bx, obstacles = []) {
  const state = partida({ civilians: [em('morador', bx, 60), em('morador', 220, 105)], obstacles });
  const zombie = infectar(state);
  const civil = state.actors[1];
  Object.assign(civil, { x: ax, y: 60, t: 1e9, path: [], mode: 'wander' });
  Object.assign(zombie, { x: bx, y: 60, path: [] });
  return { state, civil, zombie };
}

test('civil foge do infectado que enxerga', () => {
  const { state, civil, zombie } = cena(100, 60);
  const antes = civil.x - zombie.x;
  correr(state, 1.5);
  assert.equal(civil.mode, 'flee');
  assert.ok(civil.x - zombie.x > antes);
});

test('atrás de um prédio o civil não percebe', () => {
  const { state, civil } = cena(100, 60, [{ kind: 'predio', x: 72, y: 24, w: 12, h: 72 }]);
  correr(state, 0.3);
  assert.equal(civil.mode, 'wander');
});

test('no breu o civil só percebe de muito perto', () => {
  const longe = cena(100, 70);
  step(longe.state, [{ type: 'cut', sector: 0 }]);
  correr(longe.state, 0.2);
  assert.equal(longe.civil.mode, 'wander');

  const perto = cena(100, 89);
  step(perto.state, [{ type: 'cut', sector: 0 }]);
  correr(perto.state, 0.2);
  assert.notEqual(perto.civil.mode, 'wander');
});

/** Vigia parado em (120,60) olhando para a direita, infectado em (zx,60). */
function ronda(zx, { escuro = false, armadura = false, obstacles = [] } = {}) {
  const state = partida({
    civilians: [em('morador', zx, 60), em('morador', 6, 6)],
    guards: [{ path: [{ x: 120, y: 60 }, { x: 123, y: 60 }] }],
    obstacles,
  });
  state.evolved.resistencia = armadura;
  const civil = state.actors[0];
  const guard = state.actors[2];
  // o vigia espera longe enquanto a dose incuba
  Object.assign(guard, { mode: 'reload', t: 1e9 });
  const zombie = infectar(state);
  if (escuro) step(state, [{ type: 'cut', sector: 0 }]);
  Object.assign(zombie, { x: zx, y: 60, path: [] });
  Object.assign(guard, { mode: 'patrol', t: 0, x: 120, y: 60, dirX: 1, dirY: 0, path: [170, 60] });
  const shot = correr(state, 1.2, (events) => tipos(events).includes('shot')).find((e) => e.type === 'shot');
  return { state, shot, zombie: civil };
}

test('aceso, o vigia atira de longe mesmo no que estava às costas', () => {
  const { shot, state } = ronda(62);
  assert.ok(shot);
  assert.ok(Math.abs(shot.tx - shot.x) > 40);
  assert.equal(state.actors.filter((a) => a.role === 'zombie').length, 0);
});

test('o vigia não atira através de parede', () => {
  assert.equal(ronda(62, { obstacles: [{ kind: 'muro', x: 90, y: 24, w: 6, h: 72 }] }).shot, undefined);
});

test('no breu o vigia só enxerga no cone curto da lanterna', () => {
  assert.ok(ronda(146, { escuro: true }).shot, 'à frente e perto');
  assert.equal(ronda(94, { escuro: true }).shot, undefined, 'às costas');
  assert.equal(ronda(180, { escuro: true }).shot, undefined, 'à frente e longe');
});


test('couraça absorve apenas o primeiro tiro de cada infectado', () => {
  const { state, shot, zombie } = ronda(62, { armadura: true });
  assert.ok(shot); assert.ok(state.actors.includes(zombie));
  assert.equal(zombie.spentArmor, true);
  const guard = state.actors.find(a => a.role === 'guard');
  Object.assign(zombie, { x: 62, y: 60, path: [] });
  Object.assign(guard, { mode: 'aim', target: zombie.id, t: 1, x: 120, y: 60 });
  assert.ok(step(state).some(e => e.type === 'shot'));
  assert.ok(!state.actors.includes(zombie));
});
