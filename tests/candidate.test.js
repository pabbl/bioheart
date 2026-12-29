import test from 'node:test';
import assert from 'node:assert/strict';
import { layoutView, cameraOrigin, worldToClient, clientToWorld } from '../src/render/camera.js';
import { burstRadius, inBurst, kill } from '../src/sim/infection.js';
import { LEVELS } from '../src/levels/index.js';
import { em, partida } from './fase.js';
import { DICTS } from '../src/ui/i18n.js';

test('a mira usa a mesma escala do Canvas, inclusive em telas fracionárias', () => {
  for (const [width,height,dpr] of [[360,537,2],[844,283,3],[1366,601,1],[1031,608,1.25]]) {
    const box = {width,height,left:0,top:34};
    const view = layoutView(width,height,dpr,LEVELS[0]);
    const origin = cameraOrigin(view,LEVELS[0],{x:300,y:135});
    const center = {x:origin.x+view.viewW/2,y:origin.y+view.viewH/2};
    assert.deepEqual(worldToClient(view,origin,box,center.x,center.y),{x:width/2,y:height/2+34});
    assert.deepEqual(clientToWorld(view,origin,box,width/2,height/2+34),center);
  }
});

test('a prévia da Ruptura bate com a explosão, inclusive atrás do muro e com mutação', () => {
  for (const upgraded of [false,true]) {
    const s = partida({civilians:[em('morador',60,60),em('morador',60,90),
      em('morador',60,100),em('morador',80,60),em('morador',60,18)],
      obstacles:[{kind:'muro',x:70,y:54,w:6,h:12}]});
    s.evolved.explosao = upgraded;
    const [z,...others] = s.actors;
    Object.assign(z,{role:'zombie',type:'arrastado'});
    const expected = others.map(o=>inBurst(s,z,o,burstRadius(s)));
    assert.deepEqual(expected,[true,upgraded,false,false]);
    kill(s,z,[],30);
    assert.deepEqual(others.map(o=>o.mode==='incubating'),expected);
  }
});

test('cada chefe revela sua vantagem em ambos os idiomas', () => {
  for (const lang of Object.values(DICTS)) {
    const traits = LEVELS.map(l=>lang['trait.'+l.boss.id]);
    assert.ok(traits.every(Boolean));
    assert.equal(new Set(traits).size,5);
  }
});
