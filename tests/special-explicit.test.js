import test from 'node:test';
import assert from 'node:assert/strict';
import {createGame,step} from '../src/sim/index.js';
import {specialAvailable} from '../src/sim/infection.js';
import {findTarget,listTargets,commandFor,refreshTarget,sameTarget} from '../src/input/target.js';
import {fase,em} from './fase.js';

test('mira especial exige escolha explícita e não confunde nota ou dose comum; cancelar não consome',()=>{
  const level=fase({noBlackout:true,doses:3,civilians:[em('morador',50,60),em('morador',120,60)]});
  const s=createGame(level,{},1,'touro');
  const [a,b]=s.actors;
  const normal=findTarget(s,a.x,a.y-6,9);
  const special=findTarget(s,a.x,a.y-6,9,'special');
  assert.ok(specialAvailable(s));
  assert.deepEqual(commandFor(normal),{type:'dose',actorId:a.id});
  assert.deepEqual(commandFor(special),{type:'dose',actorId:a.id,special:true});
  assert.equal(sameTarget(normal,special),false);
  assert.deepEqual(listTargets(s,'special').map(commandFor),[{type:'dose',actorId:a.id,special:true},{type:'dose',actorId:b.id,special:true}]);
  assert.equal(s.doses,3); // armar/desarmar é interface, não simulação
  step(s,[commandFor(special)]);
  assert.equal(s.doses,2);
  assert.equal(specialAvailable(s),false);
  assert.equal(refreshTarget(s,{...special,actorId:b.id}),null);
  assert.equal(findTarget(s,b.x,b.y-6,9,'special'),null);
  assert.deepEqual(listTargets(s,'special'),[]);
});
