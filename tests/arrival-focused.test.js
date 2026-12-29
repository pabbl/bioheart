import test from 'node:test';
import assert from 'node:assert/strict';
import { createArrivals } from '../src/render/arrival.js';
import { setLang } from '../src/ui/i18n.js';

class Canvas {
  constructor(width=160,height=130) {
    this.width=width;this.height=height;
    const alpha=[];
    this.ops=[];
    this.ctx={
      canvas:this,globalAlpha:1,
      save(){alpha.push(this.globalAlpha)},
      restore(){this.globalAlpha=alpha.pop()},
      fillRect:(...args)=>this.ops.push(['rect',...args]),
      drawImage:(...args)=>this.ops.push(['image',...args]),
      beginPath(){},rect(){},clip(){},
    };
  }
  getContext(kind){assert.equal(kind,'2d');return this.ctx;}
}

test('chegadas reais: movimento, redução, fila, expiração e distinção do chefe',t=>{
  const previous=globalThis.document;
  globalThis.document={createElement:()=>new Canvas()};
  t.after(()=>{if(previous===undefined)delete globalThis.document;else globalThis.document=previous;});
  setLang('pt');
  const level={id:'porto',w:480};
  const arrival=createArrivals(level);
  const boss={type:'boss-arrival',bossId:'capitao-cais',actorId:2,x:120,y:90,levelId:level.id};
  const vehicle={type:'containment-arrival',actorId:3,x:125,y:91,levelId:level.id,vehicle:'boat'};
  const portrait=new Canvas(14,17);
  const actor={actor:{id:2,role:'civil',bossId:boss.bossId},x:boss.x,y:boss.y,img:portrait};
  const display=new Canvas();
  arrival.emit({...vehicle,levelId:'other'},0);
  assert.equal(arrival.drawables(display.ctx,0,0,0,false).length,0);
  arrival.emit(boss,0);arrival.emit(vehicle,0);arrival.emit(vehicle,0);
  const frame=(instance,at,still)=>{
    display.ops=[];
    const items=instance.drawables(display.ctx,0,0,at,still);
    assert.equal(items.length,1);
    items[0].draw();
    return display.ops.find(x=>x[0]==='rect')[1];
  };
  const startX=frame(arrival,0,false);
  const staticArrival=createArrivals(level);staticArrival.emit(vehicle,0);
  const stillX=frame(staticArrival,0,true);
  display.ops=[];
  arrival.markBosses(display.ctx,0,0,[actor]);
  assert.ok(display.ops.length>0);
  actor.actor.role='zombie';display.ops=[];
  arrival.markBosses(display.ctx,0,0,[actor]);
  assert.equal(display.ops.length,0);
  actor.actor.role='civil';

  // O banner real usa o retrato e respeita viewport estreito; a segunda chegada aguarda sua vez.
  display.ops=[];arrival.banner(display.ctx,100,true,[actor]);
  const firstImages=display.ops.filter(x=>x[0]==='image');
  assert.equal(firstImages[1][1],portrait);
  const [,card,x,y]=firstImages[0];
  assert.ok(x>=0&&y>=0&&x+card.width<=display.width&&y+card.height<=display.height);
  const settledX=frame(arrival,850,false);
  assert.ok(startX<settledX,'veículo chega em vez de aparecer parado');
  assert.equal(stillX,settledX,'reduced motion pula o movimento');
  assert.equal(arrival.drawables(display.ctx,0,0,2200,false).length,0);
  display.ops=[];arrival.banner(display.ctx,2400,true,[actor]);
  assert.equal(display.ops.filter(x=>x[0]==='image').length,1,'segundo banner representa veículo, não repete retrato');
  display.ops=[];arrival.banner(display.ctx,4900,true,[actor]);
  assert.equal(display.ops.length,0);
  arrival.reset();display.ops=[];arrival.banner(display.ctx,0,true,[actor]);
  assert.equal(display.ops.length,0);
});
