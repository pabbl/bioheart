// Pequenos detalhes da camada de chão por tema. A geometria continua nos LevelDef.
// Nenhuma decoração desenhada aqui cria a aparência de uma nova parede/obstáculo.
import { decorRandom } from './palette.js';

const fill = (ctx, color, x, y, w=1, h=1) => {
  ctx.fillStyle=color;
  ctx.fillRect(x,y,w,h);
};
const inFreeGround = (level,x,y,w,h) => x>=1&&y>=1&&x+w<=level.w-1&&y+h<=level.h-1
  && !level.obstacles.some(o=>x<o.x+o.w+1&&x+w>o.x-1&&y<o.y+o.h+1&&y+h>o.y-1);

const INKS = {
  feira: ['#636c76','#3c4953','#aaa092'],
  porto: ['#c9ad86','#9b896e','#e5cfa2'],
  rio: ['#a9b9ab','#7c9b93','#e7dbc0'],
  paris: ['#bac4b9','#8d9f9f','#cbb9a4'],
  berlim: ['#969c8e','#727f79','#b2a48f'],
};
export function paintMapDetails(ctx,level){
  const theme=level.theme??'feira', ink=INKS[theme]??INKS.feira;
  const rand=decorRandom(level.seed*109+337);
  // Ralos, azulejos, folhas e pequenos papéis sem relevo nas praças.
  // Layout fixo por seed, baixo contraste para nunca confundir com moedas.
  for(let i=0;i<180;i++){
    const x=3+Math.floor(rand()*(level.w-8)), y=3+Math.floor(rand()*(level.h-8));
    if(!inFreeGround(level,x,y,4,3))continue;
    const variant=Math.floor(rand()*4);
    if(theme==='porto'&&variant===0){
      fill(ctx,ink[0],x,y,3,3);fill(ctx,ink[1],x+1,y+1);fill(ctx,ink[2],x+2,y);
    }else if((theme==='paris'||theme==='berlim')&&variant===0){
      fill(ctx,ink[1],x,y,3,2);fill(ctx,ink[0],x+1,y);
    }else if(theme==='feira'&&variant===0){
      fill(ctx,ink[1],x,y,4,2);fill(ctx,ink[0],x+1,y,2,1);
    }else{
      fill(ctx,ink[variant%ink.length],x,y,2,1);
      if(variant===1)fill(ctx,ink[0],x+1,y+1);
    }
  }
  if(theme==='rio'){
    // Toalhas coloridas abandonadas na areia, planas, de 4x3.
    const colors=['#bd887c','#91abb1','#a2b18b'];
    for(let x=16;x<level.w-12;x+=38){
      const y=242+(x%5);
      if(!inFreeGround(level,x,y,4,3))continue;
      fill(ctx,colors[(x>>3)%3],x,y,4,3);
      fill(ctx,'#e8d7a9',x+1,y,1,3);
    }
  }else if(theme==='porto'){
    // Marmorizado e azulejos na passada do cais: decoração sem barreira.
    for(let x=5;x<level.w-7;x+=16)if(inFreeGround(level,x,244,5,5)){
      fill(ctx,'#c7af8a',x,244,5,5);
      fill(ctx,'#9e9676',x+1,245,3,3);
      fill(ctx,'#bfc1a5',x+2,246);
    }
  }else if(theme==='paris'){
    // Pequenos mosaicos florais nos jardins; só onde a área continua livre.
    for(let x=80;x<169;x+=10)for(let y=17;y<59;y+=12)if(inFreeGround(level,x,y,3,3)){
      fill(ctx,'#779985',x,y+1,3,1);
      fill(ctx,'#b9a492',x+1,y,1,3);
    }
  }else if(theme==='berlim'){
    // Pequenas marcas gastas de manutenção na avenida, todas no chão.
    for(let x=11;x<level.w-10;x+=43)if(inFreeGround(level,x,145,5,2)){
      fill(ctx,'#879891',x,145,4,1);
      fill(ctx,'#697977',x,146,4,1);
    }
  }else if(theme==='feira'){
    // Asfalto molhado em trechos, com reflexos muito discretos.
    for(let x=8;x<level.w-8;x+=27){
      const y=127+(x%11);
      if(!inFreeGround(level,x,y,7,3))continue;
      fill(ctx,'#46525e',x,y,7,2);
      fill(ctx,'#687883',x+2,y+1,3,1);
    }
  }
}

// Silhuetas sobre os telhados. A base inteira é pintada só ao montar o mapa.
const ROOFS = {
  feira: [
    '.....dd.....dd....', '.......dd.dd......', '..........m.......', '..d.......m....d..',
    '...dddddddmmddd...', '..........m.......', '..........m.......', '........ddddd.....',
  ],
  porto: [
    '........d.........', '........dww.......', '........dwwrr.....', '........dwwrrww...',
    '........d.........', '......mmmmm.......', '.....mdddddmm.....', '....dddddddddd....',
  ],
  rio: [
    '........gg........', '....gggggggggg....', '..gg..gggggg..gg..', '.g...gg.mm.gg...g.',
    '....gg..mm..gg....', '...g....md....g...', '........md........', '.......mddm.......',
  ],
  paris: [
    '...ww.....ww......', '...mm.....mm......', '...dd.....dd......', '...dd.....dd......',
    '.mmmmmmmmmmmmm....', '..rrrrrrrrrrr.....', '..mddmdddmddm.....', '..ddddddddddd.....',
  ],
  berlim: [
    '....r.............', '...mmm......mmm...', '...mdm......mdm...', '...mdm......mdm...',
    '...rrr......rrr...', '...mdm......mdm...', '...mdmmmmmmmmdm...', '..dddddddddddddd..',
  ],
};
const roofInk = { d:'#433949', m:'#94746b', w:'#ffe4b8', r:'#cc5253', g:'#427664' };
export function paintRoof(ctx, level, building) {
  const rows = ROOFS[level.theme ?? 'feira'];
  if (!rows || building.art || building.w < 38 || building.h < 30) return;
  const left = building.x + building.w - 23;
  const top = building.y + 2;
  for (let i = 0; i < rows.length; i++) {
    for (let j = 0; j < rows[i].length; j++) {
      const ink = roofInk[rows[i][j]];
      if (ink) fill(ctx, ink, left + j, top + i);
    }
  }
}
