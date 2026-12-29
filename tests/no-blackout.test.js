import test from 'node:test';
import assert from 'node:assert/strict';
import { LEVELS } from '../src/levels/index.js';
import { createGame, step } from '../src/sim/index.js';
import { convert } from '../src/sim/infection.js';
import { updateZombie } from '../src/sim/zombie.js';
import { updateGuard } from '../src/sim/defenders.js';
import { ability } from '../src/sim/partida.js';
import { RULES, seconds } from '../src/sim/config.js';
import { ABILITIES } from '../src/sim/catalogo.js';
import { em, partida } from './fase.js';

test('mapas jogáveis não fornecem cortes, mesmo com melhorias e 12 contágios', () => {
  for (const level of LEVELS) {
    const state = createGame(level, { fuse: 2, longdark: 2 });
    assert.equal(level.noBlackout, true);
    assert.equal(state.cuts, 0);
    state.cuts = 1; // usuário não consegue cortar mesmo se um estado legado tiver crédito
    assert.ok(step(state,[{type:'cut',sector:0}]).some(e=>e.type==='denied'));
    assert.ok(state.dark.every(n=>n===0));
    state.cuts = 0;
    const events=[];
    state.converted=level.refundEvery-1;
    convert(state,state.actors.find(a=>a.role==='civil'),events);
    assert.ok(!events.some(e=>e.type==='refund'));
    assert.equal(state.cuts,0);
    assert.equal(state.drops.at(-1).value,RULES.dropValue);
  }
});

test('IDs permanentes legados viram alcance e velocidade reais sem criar cortes', () => {
  const move = upgrades => {
    const s=partida({noBlackout:true,doses:2,civilians:[em('morador',60,60),em('morador',66.85,60)]},upgrades);
    const [z,c]=s.actors;
    convert(s,z,[]);
    const x=z.x;
    updateZombie(s,z,[c],[]);
    return {move:z.x-x,incubating:c.mode==='incubating',s};
  };
  const old=move({}), next=move({fuse:2,longdark:2});
  assert.equal(old.incubating,false);
  assert.equal(next.incubating,true);
  assert.ok(next.move>old.move*1.09);
  assert.equal(next.s.cuts,0);
  assert.equal(next.s.biteBonus,1);
  assert.equal(next.s.speedMul,1.1);
});

test('Desorientação atrasa a mira em 20%; Recarga reduz o tempo em 15%', () => {
  const delay=evolved=>{
    const s=partida({noBlackout:true,guards:[{path:[{x:100,y:60},{x:110,y:60}]}],guardAim:1.65});
    const [z,g]=s.actors;convert(s,z,[]);s.tick=4-g.id;
    s.evolved.apagao=evolved;updateGuard(s,g,[z],[]);
    assert.equal(g.mode,'aim');return g.t;
  };
  assert.equal(delay(false),seconds(1.65)); assert.equal(delay(true),seconds(1.65*1.2));
  const recharge=evolved=>{
    const s=partida({noBlackout:true});s.money=100;s.evolved.tecnico=evolved;
    const events=[];ability(s,{id:'pane'},events);assert.ok(events.some(e=>e.type==='ability'));return s.cooldown.pane;
  };
  const cooldown=ABILITIES.find(a=>a.id==='pane').cooldownSeconds;
  assert.equal(recharge(false),seconds(cooldown));assert.equal(recharge(true),seconds(cooldown*0.85));
});
