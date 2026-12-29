import test from 'node:test';
import assert from 'node:assert/strict';
import { createGame, step } from '../src/sim/index.js';
import { SPECIALS } from '../src/sim/catalogo.js';
import { RULES, ZOMBIE, seconds } from '../src/sim/config.js';
import { infect } from '../src/sim/infection.js';
import { em, fase, correr } from './fase.js';

const dose = (actorId,special=false) => ({type:'dose',actorId,...(special?{special:true}:{})});
const distant = fase({ noBlackout:true, doses:3, civilians:[
  em('morador',30,30),em('morador',125,60),em('morador',210,100)
] });
const create = id => createGame(distant, {}, 5, id);

test('catálogo especial oferece tipos existentes, sem bônus de recursos', () => {
  assert.equal(SPECIALS.filter(s=>!s.boss).length,3);
  assert.equal(SPECIALS.filter(s=>s.boss).length,5);
  assert.equal(new Set(SPECIALS.map(s=>s.id)).size,8);
  const ref=create(null);
  for(const special of SPECIALS){
    assert.ok(Object.hasOwn(ZOMBIE,special.type));
    if(special.boss) assert.equal(special.cost,undefined);
    else assert.ok(special.cost>=150);
    const s=create(special.id);
    assert.equal(s.specialId,special.id);
    assert.equal(s.specialUsed,false);
    assert.equal(s.money,ref.money);
    assert.equal(s.doses,ref.doses);
    assert.deepEqual(s.actors,ref.actors);
    const es=[...step(s,[dose(s.actors[0].id,true)]),...correr(s,1)];
    assert.equal(s.converted,1);
    assert.equal(s.actors[0].type,special.type);
    assert.equal(s.actors[0].specialId,special.id);
    assert.equal(es.filter(e=>e.type==='converted').length,1);
    assert.equal(es.find(e=>e.type==='converted').specialId,special.id);
    assert.equal(s.doses,ref.doses-1);
    assert.equal(s.drops.length,1);
    assert.equal(s.drops[0].value,RULES.dropValue);
    assert.equal(s.specialUsed,true);
  }
});

test('dose comum antes da especial não recruta; só uma especial pendente e sem duplicar gasto', () => {
  const s=create('touro');
  const ids=s.actors.map(a=>a.id);
  const es=[...step(s,[dose(ids[0]),dose(ids[1],true),dose(ids[1],true),dose(ids[2],true)]),...correr(s,1)];
  assert.equal(es.filter(e=>e.type==='dosed').length,2);
  assert.equal(es.filter(e=>e.type==='denied').length,2);
  assert.equal(es.filter(e=>e.type==='converted').length,2);
  assert.equal(es.filter(e=>e.specialId==='touro').length,1);
  assert.deepEqual(s.actors.slice(0,2).map(a=>a.type),['arrastado','brutamontes']);
  assert.equal(s.converted,2);
  assert.equal(s.doses,1);
  assert.equal(s.drops.length,2);
  assert.equal(s.money,0);
  assert.equal(step(s,[dose(ids[2],true)])[0].type,'denied');
  assert.equal(s.doses,1);
  const next=[...step(s,[dose(ids[2])]),...correr(s,1)];
  assert.equal(next.find(e=>e.type==='converted').specialId,undefined);
  assert.equal(s.actors.filter(a=>a.specialId).length,1);
});

test('cura cancela candidatura; contágio natural do curado não consome o recruta', () => {
  const level=fase({noBlackout:true,doses:3,civilians:[
    em('morador',30,30),em('enfermeiro',36,30),em('morador',210,90)
  ]});
  const s=createGame(level,{},1,'azinhavre');
  const [first,nurse,fallback]=s.actors;
  const es=step(s,[dose(first.id,true)]);
  assert.ok(es.some(e=>e.type==='cured'));
  assert.equal(s.specialUsed,false);
  assert.equal(first.specialCandidate,undefined);
  // A mordida subsequente não herda a antiga dose.
  nurse.cd=seconds(10);
  infect(first,0.4,s);
  const natural=correr(s,0.6);
  assert.equal(natural.find(e=>e.type==='converted').specialId,undefined);
  assert.equal(first.type,'arrastado');
  assert.equal(s.specialUsed,false);
  const events=[...step(s,[dose(fallback.id,true)]),...correr(s,1)];
  assert.ok(events.some(e=>e.type==='converted'&&e.specialId==='azinhavre'));
  assert.equal(fallback.type,'cuspidor');
  assert.equal(s.specialUsed,true);
  assert.equal(s.doses,1);
});

test('ID desconhecido não recruta e mesma seed com recruta repete toda a partida', () => {
  for(const id of ['constructor','__proto__','inexistente',{},null]){
    const s=create(id);
    assert.equal(s.specialId,null);
    assert.equal(step(s,[dose(s.actors[0].id,true)])[0].type,'denied');
    assert.equal(s.doses,3);
    const e=[...step(s,[dose(s.actors[0].id)]),...correr(s,1)];
    assert.equal(e.find(ev=>ev.type==='converted').specialId,undefined);
    assert.equal(s.actors[0].type,'arrastado');
  }
  const a=create('sino'),b=create('sino');
  for(const s of [a,b]){step(s,[dose(s.actors[0].id,true)]);correr(s,3)};
  assert.deepEqual(a,b);
});
