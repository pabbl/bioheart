import test from 'node:test';
import assert from 'node:assert/strict';
import { createGame } from '../src/sim/index.js';
import { RULES, ZOMBIE, TICK_RATE } from '../src/sim/config.js';
import { ability, activateTrail, evolve, trailRadius } from '../src/sim/partida.js';
import { updateZombie } from '../src/sim/zombie.js';
import { fase, em } from './fase.js';

const level=fase({noBlackout:true,civilians:[em('morador',65,60),em('morador',85,60),em('morador',86,60)]});
function prepared(upgrades){
  const s=createGame(level,upgrades);
  const z=s.actors[0];
  Object.assign(z,{role:'zombie',type:'arrastado',life:1});
  s.money=100;
  return s;
}

test('Rastro denso aumenta alcance real e não aumenta número de vítimas; permanente e LAB não somam',()=>{
  for(const [rank,lab,bonus] of [[0,false,0],[1,false,1],[0,true,2],[1,true,2],[2,false,2],[2,true,2]]){
    const s=prepared({rastroDenso:rank});
    if(lab){
      const before=s.money, events=[];
      evolve(s,{id:'rastroDenso'},events);
      if(rank===2) { assert.equal(events[0].type,'denied');assert.equal(s.money,before); }
      else { assert.equal(events[0].type,'evolved');assert.equal(s.money,before-12); }
    }
    assert.equal(trailRadius(s),RULES.trailRadius+bonus);
    const events=[];
    ability(s,{id:'rastro',x:77,y:60},events);
    assert.equal(s.trail.radius,RULES.trailRadius+bonus);
    assert.equal(events[0].radius,s.trail.radius);
    activateTrail(s,s.actors.slice(1),events);
    const sick=s.actors.filter(a=>a.mode==='incubating');
    assert.equal(sick.length,bonus?1:0);
    if(bonus)assert.equal(s.trail,null);
  }
});

test('poça já aplicada não muda silenciosamente de raio ao comprar mutação',()=>{
  const s=prepared({});
  ability(s,{id:'rastro',x:77,y:60},[]);
  evolve(s,{id:'rastroDenso'},[]);
  assert.equal(s.trail.radius,RULES.trailRadius);
  activateTrail(s,s.actors.slice(1),[]);
  assert.equal(s.actors.slice(1).filter(a=>a.mode==='incubating').length,0);
  assert.equal(trailRadius(s),RULES.trailRadius+2);
});

test('Olfato predatório começa a corrida de mais longe, preserva teto de movimento e não acumula níveis',()=>{
  const delta=(rank,lab,distance)=>{
    const s=createGame(fase({noBlackout:true,civilians:[em('morador',30,60),em('morador',30+distance,60)]}),{olfato:rank});
    const [z,civil]=s.actors;
    Object.assign(z,{role:'zombie',type:'arrastado',life:1});
    s.money=100;
    if(lab)evolve(s,{id:'olfato'},[]);
    updateZombie(s,z,[civil],[]);
    return z.x-30;
  };
  const full=ZOMBIE.arrastado.speed/TICK_RATE;
  assert.ok(Math.abs(delta(0,false,RULES.sense+5)-full*RULES.prowl)<1e-8);
  for(const [rank,lab] of [[1,false],[0,true],[1,true],[2,false],[2,true]]){
    assert.ok(Math.abs(delta(rank,lab,RULES.sense+5)-full)<1e-8);
    assert.ok(Math.abs(delta(rank,lab,RULES.sense-5)-full)<1e-8);
    assert.ok(Math.abs(delta(rank,lab,RULES.sense+13)-full*RULES.prowl)<1e-8);
  }
  assert.ok(Math.abs(delta(1,false,RULES.sense+8)-full*RULES.prowl)<1e-8);
  assert.ok(Math.abs(delta(1,true,RULES.sense+8)-full)<1e-8);
});
