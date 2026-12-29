import test from 'node:test';
import assert from 'node:assert/strict';
import { step, TICK_RATE } from '../src/sim/index.js';
import { ABILITIES } from '../src/sim/catalogo.js';
import { partida, em, infectar, correr } from './fase.js';

const ability = { type: 'ability', id: 'pane' };
const sectors = [
  { id: 0, x: 0, y: 0, w: 120, h: 120, breaker: { x: 100, y: 105 } },
  { id: 1, x: 120, y: 0, w: 120, h: 120, breaker: { x: 201, y: 105 } },
];
const scenario = { sectors, doses: 2, civilians: [em('morador', 20, 60), em('morador', 210, 60)] };

test('Frenesi: sem crédito, cobra apenas uma vez, dura 240 ticks e não apaga a rua', () => {
  const state = partida(scenario);
  const rule = ABILITIES.find(a => a.id === 'pane');
  assert.deepEqual(step(state, [ability]), [{ type: 'denied', reason: 'money' }]);
  state.money = 100;
  const events = step(state, [{ type: 'cut', sector: 0 }, ability, ability]);
  assert.deepEqual(events.map(e => e.reason ?? e.type), ['cut', 'ability', 'cooldown']);
  assert.equal(state.money, 100 - rule.cost);
  assert.equal(state.frenzyTicks, 4*TICK_RATE);
  assert.deepEqual(state.dark, [10*TICK_RATE, 0]);
  correr(state, 4 - 1/TICK_RATE);
  assert.equal(state.frenzyTicks, 1);
  step(state);
  assert.equal(state.frenzyTicks, 0);
  assert.equal(state.dark[1], 0);
  assert.equal(state.cooldown.pane, (rule.cooldownSeconds-4)*TICK_RATE);
});

test('Frenesi: velocidade ×1,5 enquanto ativo, volta ao normal depois', () => {
  const control = partida(scenario);
  infectar(control);
  const boosted = structuredClone(control);
  const baseZ = control.actors.find(a => a.role === 'zombie');
  const fastZ = boosted.actors.find(a => a.role === 'zombie');
  boosted.money = 100;
  const advance = (state,zombie,cmds=[]) => {
    const x0=zombie.x,y0=zombie.y;
    step(state,cmds);
    return Math.hypot(zombie.x-x0,zombie.y-y0);
  };
  const base = advance(control,baseZ);
  const fast = advance(boosted,fastZ,[ability]);
  assert.ok(Math.abs(fast/base-1.5) < 1e-9, [fast,base].join(', '));
  const expired = structuredClone(boosted);
  expired.frenzyTicks = 1;
  const z = expired.actors.find(a => a.role === 'zombie');
  const before = structuredClone(expired);
  before.frenzyTicks = 0;
  const next = advance(expired,z);
  const regular = advance(before,before.actors.find(a=>a.role==='zombie'));
  assert.equal(expired.frenzyTicks, 0);
  assert.equal(next, regular);
});
