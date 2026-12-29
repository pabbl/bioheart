import test from 'node:test';
import assert from 'node:assert/strict';
import { createGame } from '../src/sim/index.js';
import { CIVIL, RULES, seconds } from '../src/sim/config.js';
import { updateCivil } from '../src/sim/civil.js';
import { updateZombie } from '../src/sim/zombie.js';
import { em,fase } from './fase.js';

const create = civilians => createGame(fase({noBlackout:true,civilians}),{},1);

test('Fiscal Fantasma adia a segunda mordida do mesmo zumbi',()=>{
  const s=create([em('morador',30,30),em('seguranca',33,30)]);
  const [z,fiscal]=s.actors;
  Object.assign(z,{role:'zombie',type:'arrastado'});
  fiscal.bossId='fiscal-fantasma';
  updateZombie(s,z,[fiscal],[]);
  assert.equal(fiscal.firstBite,z.id);
  assert.equal(fiscal.nextBite-s.tick,seconds(1.8));
  assert.notEqual(fiscal.mode,'incubating');
});

test('Capitão do Cais tem apito de alcance ampliado',()=>{
  const s=create([em('morador',30,60),em('guarda',35,60),em('morador',35+RULES.whistleRadius+4,60)]);
  const [z,cap,outro]=s.actors;
  Object.assign(z,{role:'zombie',type:'arrastado'});
  cap.bossId='capitao-cais';
  s.tick=(6-cap.id%6)%6;
  const events=[];
  updateCivil(s,cap,[z],events);
  assert.equal(events.find(e=>e.type==='whistle').radius,RULES.whistleRadius+8);
  assert.equal(outro.mode,'alert');
});

test('Magnata corre 15% mais ao fugir, sem mudar a velocidade de outros civis',()=>{
  const dist=boss=>{
    const s=create([em('entregador',50,60)]);
    const a=s.actors[0];
    Object.assign(a,{mode:'flee',path:[150,60],t:120,fromX:40,fromY:60,...(boss?{bossId:'magnata'}:{})});
    updateCivil(s,a,[],[]);
    return a.x-50;
  };
  const normal=dist(false), faster=dist(true);
  assert.ok(normal>0);
  assert.ok(Math.abs(faster-normal*1.15)<1e-8);
});

test('Maestro atrai civis na margem da roda que os pregadores comuns não alcançam',()=>{
  const radius=CIVIL.pregador.draw;
  const run=boss=>{
    const s=create([em('morador',50,60),em('pregador',50+radius+4,60)]);
    const [a,caller]=s.actors;
    if(boss) caller.bossId='maestro';
    s.tick=(12-a.id%12)%12;
    updateCivil(s,a,[],[],[caller]);
    return a.caller;
  };
  assert.equal(run(false),undefined);
  assert.ok(run(true));
});

test('Sentinela cura uma vítima ligeiramente fora do raio comum',()=>{
  const radius=CIVIL.enfermeiro.heal;
  const run=boss=>{
    const s=create([em('enfermeiro',50,60),em('morador',50+radius+2,60)]);
    const [nurse,patient]=s.actors;
    Object.assign(patient,{mode:'incubating',t:100});
    if(boss) nurse.bossId='sentinela';
    const events=[];
    updateCivil(s,nurse,[],events);
    return events.some(e=>e.type==='cured');
  };
  assert.equal(run(false),false);
  assert.equal(run(true),true);
});
