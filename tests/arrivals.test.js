import test from 'node:test';
import assert from 'node:assert/strict';
import { LEVELS } from '../src/levels/index.js';
import { createGame,step,TICK_RATE } from '../src/sim/index.js';
import { blocked } from '../src/sim/geometry.js';
import { deployBoss } from '../src/sim/arrivals.js';
import { RULES } from '../src/sim/config.js';
import { em,fase,correr } from './fase.js';

test('cada mapa com chefe reserva civil existente e chegada única, sem recursos extras',()=>{
  for(const level of LEVELS.filter(l=>l.boss)){
    const total=level.civilians.reduce((n,g)=>n+g.count,0);
    for(let seed=1;seed<=6;seed++){
      const s=createGame(level,{},seed);
      assert.equal(s.totalCivilians,total);
      assert.equal(s.actors.filter(a=>a.role==='civil').length,total-1);
      assert.equal(s.money,0);assert.equal(s.doses,level.doses);
      assert.equal(s.waitingBoss.type,level.boss.type);
      assert.ok(!blocked(level,s.waitingBoss.x,s.waitingBoss.y));
      s.converted=Math.ceil(level.stars[0]/2); // cadeia veloz, antes do limiar do alerta
      const events=step(s);
      const arrivals=events.filter(e=>e.type==='boss-arrival');
      assert.equal(arrivals.length,1,level.id);
      assert.equal(arrivals[0].bossId,level.boss.id);
      const boss=s.actors.find(a=>a.id===arrivals[0].actorId);
      assert.equal(boss.role,'civil');assert.equal(boss.bossId,level.boss.id);
      assert.equal(s.waitingBoss,null);
      assert.equal(s.actors.filter(a=>a.role==='civil').length,total);
      assert.ok(!step(s).some(e=>e.type==='boss-arrival'));
    }
  }
});

test('primeiro reforço previsto chega com veículo e não duplica evento nem patrulhas',()=>{
  const level=fase({vehicle:'van',noBlackout:true,guards:[
    {path:[{x:15,y:15}]},{path:[{x:80,y:15}]},{path:[{x:150,y:15}]},
  ],guardAlerts:[0,0.15,0.3]});
  const s=createGame(level);
  assert.equal(s.activeRoutes,1);
  s.alertUnits=TICK_RATE*150*20*0.3;
  const arrivals=step(s).filter(e=>e.type==='containment-arrival');
  assert.equal(arrivals.length,1);
  assert.equal(arrivals[0].route,1);assert.equal(arrivals[0].vehicle,'van');
  assert.equal(s.activeRoutes,3);
  assert.equal(s.actors.filter(a=>a.role==='guard').length,3);
  assert.ok(!step(s).some(e=>e.type==='containment-arrival'));
});

test('chefe convertido conta como um civil normal, sem bônus; vitória não obriga a alcançá-lo',()=>{
  const level=fase({noBlackout:true,doses:2,boss:{id:'fiscal-fantasma',name:'Fiscal Fantasma',type:'seguranca',alert:0.2,spawn:{x:120,y:60}},
    civilians:[em('seguranca',60,60),em('morador',220,100)],stars:[1,2,3]});
  const s=createGame(level,{},5);
  const events=[];
  s.alert=0.25;deployBoss(s,events);const boss=s.actors.find(a=>a.bossId);
  assert.equal(s.totalCivilians,2);
  assert.ok(events.some(e=>e.type==='boss-arrival'));
  const turned=[...step(s,[{type:'dose',actorId:boss.id}]),...correr(s,1)];
  assert.equal(turned.filter(e=>e.type==='boss-converted').length,1);
  assert.equal(s.converted,1);
  assert.deepEqual(s.drops.map(d=>d.value),[RULES.dropValue]);
  assert.equal(s.doses,1);
  const other=createGame(level);
  other.stars=1;
  assert.equal(step(other,[{type:'finish'}]).at(-1).type,'won');
});
