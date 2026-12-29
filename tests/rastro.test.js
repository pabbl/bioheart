import test from 'node:test';
import assert from 'node:assert/strict';
import { ability, activateTrail, advanceTimers } from '../src/sim/partida.js';
import { commandFor, findTarget, listTargets, refreshTarget } from '../src/input/target.js';
import { step, TICK_RATE } from '../src/sim/index.js';
import { RULES } from '../src/sim/config.js';
import { em, infectar, partida, tipos } from './fase.js';

function ready(obstacles = []) {
  const state = partida({
    civilians: [em('morador', 65, 60), em('morador', 120, 100), em('morador', 120, 110)],
    obstacles,
    doses: 2,
  });
  const z = infectar(state);
  Object.assign(z, { x: 65, y: 60 });
  state.money = 30;
  return state;
}
const cast = (state, x, y) => {
  const events = [];
  ability(state, { id: 'rastro', x, y }, events);
  return events;
};
test('rastro requer zumbi vivo perto e chão livre; nega sem cobrar', () => {
  const state = ready([{ kind: 'muro', x: 72, y: 48, w: 6, h: 24 }]);
  for (const [x,y] of [[85,60],[110,60],[75,60],[1,60],[Infinity,60],[NaN,60]]) {
    assert.deepEqual(cast(state,x,y), [{ type: 'denied', reason: 'target' }]);
    assert.equal(state.money, 30); assert.equal(state.cooldown.rastro, 0);
  }
  state.actors[0].dead = true;
  assert.deepEqual(cast(state,64,60), [{ type:'denied', reason:'target' }]);
});
test('rastro gasta uma vez, não aceita compra durante recarga e expira em cinco segundos', () => {
  const state = ready();
  assert.deepEqual(tipos(cast(state,77,60)), ['ability']);
  assert.equal(state.money,18);
  assert.equal(state.cooldown.rastro,TICK_RATE * 22);
  assert.deepEqual(state.trail,{ x:77, y:60, t:TICK_RATE * RULES.trailSeconds, radius:RULES.trailRadius });
  assert.deepEqual(tipos(cast(state,77,60)), ['denied']);
  for(let i=0;i<TICK_RATE*RULES.trailSeconds-1;i++) advanceTimers(state);
  assert.equal(state.trail.t,1);
  advanceTimers(state); assert.equal(state.trail,null);
  assert.equal(state.cooldown.rastro,TICK_RATE * 17);
});
test('primeiro civil dentro da poça incuba e consome o rastro sem contagiar o segundo', () => {
  const state = ready();
  cast(state,84,60);
  const [z,a,b] = state.actors;
  Object.assign(a,{x:83,y:60});
  Object.assign(b,{x:85,y:60});
  const events = step(state);
  assert.equal(z.role,'zombie');
  assert.equal(a.mode,'incubating');
  assert.notEqual(b.mode,'incubating');
  assert.deepEqual(events.filter(e=>e.type==='trailHit').map(e=>e.actorId),[a.id]);
  assert.equal(state.trail,null);
});
test('um muro protege civil; incubados e guardas não consomem o rastro', () => {
  const state = ready([{ kind:'muro', x:73,y:48,w:2,h:24 }]);
  cast(state,70,60);
  const [,a,b] = state.actors;
  Object.assign(a,{x:76,y:60});
  Object.assign(b,{x:69,y:60,mode:'incubating'});
  const guard={x:69,y:60,role:'guard'};
  const events=[];
  activateTrail(state,[a,b,guard],events);
  assert.equal(events.length,0);
  assert.ok(state.trail);
});
test('mira inválida nunca vira comando; teclado lista os zumbis e recalc de mira acompanha alcance', () => {
  const state=ready();
  const target=findTarget(state,77,60,5,'rastro');
  assert.equal(target.ok,true);
  assert.deepEqual(commandFor(target),{type:'ability',id:'rastro',x:77,y:60});
  assert.equal(listTargets(state,'rastro').length,1);
  assert.equal(commandFor(findTarget(state,120,100,5,'rastro')),null);
  state.actors[0].dead=true;
  assert.equal(refreshTarget(state,target).ok,false);
  assert.equal(listTargets(state,'rastro').length,0);
});
