import test from 'node:test';
import assert from 'node:assert/strict';
import { createGame } from '../src/sim/index.js';
import { fase, em } from './fase.js';
import { listTargets, sameTarget, refreshTarget, findTarget, commandFor } from '../src/input/target.js';

function build() {
  return createGame(fase({noBlackout:true,civilians:[em('morador',60,60),em('morador',90,60)]}));
}

test('Sirene no Tab mantém identidade do civil mesmo se ele andar antes do próximo Tab',()=>{
  const state=build();
  const first=listTargets(state,'isca')[0];
  const actor=state.actors[0];
  actor.x+=2; actor.y+=1;
  const options=listTargets(state,'isca');
  assert.equal(options.findIndex(t=>sameTarget(t,first)),0);
  const fresh=refreshTarget(state,first);
  assert.deepEqual(commandFor(fresh),{type:'ability',id:'isca',x:actor.x,y:actor.y});
  assert.equal(sameTarget(options[1],first),false);
  actor.mode='incubating';
  assert.equal(refreshTarget(state,first),null);
});

test('Rastro no Tab segue o infectado escolhido, mas clique manual fica parado',()=>{
  const state=build();
  const actor=state.actors[0];
  Object.assign(actor,{role:'zombie',type:'arrastado',life:1});
  const chosen=listTargets(state,'rastro')[0];
  const manual=findTarget(state,actor.x,actor.y,6,'rastro');
  actor.x+=3;
  assert.equal(listTargets(state,'rastro').findIndex(t=>sameTarget(t,chosen)),0);
  assert.equal(refreshTarget(state,chosen).x,actor.x);
  assert.equal(refreshTarget(state,manual).x,actor.x-3);
  actor.dead=true;
  assert.equal(refreshTarget(state,chosen),null);
  assert.equal(commandFor(refreshTarget(state,manual)),null);
});
