import test from 'node:test';
import assert from 'node:assert/strict';
import {RIO} from '../src/levels/rio.js';
import {blocked,sectorAt} from '../src/sim/geometry.js';
import {navGrid,findPath} from '../src/sim/nav.js';
import {createGame} from '../src/sim/index.js';

test('Orla: todas as células livres estão ligadas, a areia é jogável e o mar não',()=>{
  const {cols,rows,solid}=navGrid(RIO);
  const seed=solid.findIndex(x=>!x), seen=new Set([seed]), open=[seed];
  for(let i=0;i<open.length;i++){
    const p=open[i],x=p%cols,y=Math.floor(p/cols);
    for(const [dx,dy] of [[-1,0],[1,0],[0,-1],[0,1]]){
      const xx=x+dx,yy=y+dy,q=yy*cols+xx;
      if(xx<0||xx>=cols||yy<0||yy>=rows||solid[q]||seen.has(q))continue;
      seen.add(q);open.push(q);
    }
  }
  assert.equal(seen.size,solid.filter(x=>!x).length);
  assert.ok(blocked(RIO,135,261));
  assert.ok(!blocked(RIO,135,245));
  assert.ok(blocked(RIO,123,245),'quiosque na areia também é obstáculo');
});

test('Orla: quadros, postes, ronda e retorno do técnico fora de obstáculos',()=>{
  for(const [i,g] of RIO.guards.entries()) for(let j=0;j<g.path.length;j++){
    const a=g.path[j],b=g.path[(j+1)%g.path.length];
    assert.ok(findPath(RIO,a.x,a.y,b.x,b.y),`ronda ${i}/${j}`);
  }
  for(const s of RIO.sectors){
    assert.equal(sectorAt(RIO,s.breaker.x,s.breaker.y),s.id);
    assert.ok(!blocked(RIO,s.breaker.x,s.breaker.y));
    assert.ok(findPath(RIO,RIO.technicianSpawn.x,RIO.technicianSpawn.y,s.breaker.x,s.breaker.y));
  }
  for(const l of RIO.lamps){
    assert.equal(sectorAt(RIO,l.x,l.y),l.sector);
    assert.ok(!blocked(RIO,l.x,l.y));
  }
});

test('Orla: 32 sementes criam 71 civis livres e metas possíveis',()=>{
  for(let seed=0;seed<32;seed++){
    const state=createGame(RIO,{},seed);
    assert.equal(state.totalCivilians,71);
    assert.ok(state.actors.every(a=>!blocked(RIO,a.x,a.y)));
  }
  assert.ok(RIO.stars.every(n=>n<=71));
});
