// Arte procedural original: Paris e Berlim de fantasia, sem mapa ou assets reais.
import { PAL, mix } from './palette.js';
import { drawText, measure } from './font.js';

const fill = (ctx,c,x,y,w,h) => { if(w>0&&h>0){ctx.fillStyle=c;ctx.fillRect(x,y,w,h);} };
export const hasEuropeTheme = theme => theme === 'paris' || theme === 'berlim';

function tiles(ctx, b, base, seam, dx, dy) {
  fill(ctx,base,b.x,b.y,b.w,b.h);
  for(let y=0;y<b.h;y+=dy) {
    fill(ctx,seam,b.x,b.y+y,b.w,1);
    for(let x=(Math.floor(y/dy)%2)*(dx>>1);x<b.w;x+=dx)
      fill(ctx,seam,b.x+x,b.y+y,1,Math.min(dy,b.h-y));
  }
}

function water(ctx,x,y,w,h){
  fill(ctx,'#537e98',x,y,w,h);
  fill(ctx,'#618da3',x,y+1,w,Math.min(5,h-1));
  fill(ctx,'#4b738c',x,y+Math.floor(h*0.65),w,Math.ceil(h*.35));
  for(let yy=y+3;yy<y+h-1;yy+=5)
    for(let xx=x+((yy*7)%29);xx<x+w-13;xx+=27){
      fill(ctx,'#91b4bf',xx,yy,10,1);
      fill(ctx,'#527f97',xx+7,yy+1,6,1);
      fill(ctx,'#6d9aad',xx+2,yy+2,4,1);
    }
}

function bridge(ctx,x,y,w,h){
  fill(ctx,'#8ea3ac',x-2,y+2,w+4,h-3);
  tiles(ctx,{x,y,w,h},'#cbc8b8','#b4b7b2',8,6);
  // Calçada nas pontas, pilastras de cantaria e corrimão de ferro.
  fill(ctx,'#e6dfc6',x,y,3,h);
  fill(ctx,'#a29e8c',x+w-3,y,3,h);
  fill(ctx,'#72838b',x+1,y+1,1,h-2);
  fill(ctx,'#71828a',x+w-2,y+1,1,h-2);
  for(let yy=y+2;yy<y+h-1;yy+=7) {
    fill(ctx,'#e8e0c8',x,yy,3,2);
    fill(ctx,'#d6cfb7',x+w-3,yy,3,2);
    fill(ctx,'#7d8d91',x+1,yy+2,1,3);
    fill(ctx,'#7d8d91',x+w-2,yy+2,1,3);
  }
}

function border(ctx,level,bleedX,bleedY,paris){
  const base=paris?'#b2b8b8':'#657478';
  fill(ctx,base,-bleedX,-bleedY,level.w+bleedX*2,level.h+bleedY*2);
  // Volumes periféricos silenciosos, nunca parte da área de jogo.
  for(let y=-bleedY+6;y<level.h+bleedY;y+=55)for(let x=-bleedX+6;x<level.w+bleedX;x+=65){
    const w=49,h=39;
    if(x+w>=-8&&x<level.w+8&&y+h>=-8&&y<level.h+8)continue;
    fill(ctx,paris?'#929fa5':'#4d5c60',x+4,y+4,w,h);
    fill(ctx,paris?'#8297a7':'#8d7066',x,y,w,h);
    fill(ctx,paris?'#aab9be':'#aa8271',x+2,y+2,w-4,2);
    fill(ctx,paris?'#677f91':'#5d5554',x,y+(h>>1),w,3);
  }
}

export function paintEuropeGround(ctx,level,plan,bleedX,bleedY) {
  const paris=level.theme==='paris';
  border(ctx,level,bleedX,bleedY,paris);
  fill(ctx,paris?'#87949d':'#58666c',0,0,level.w,level.h);
  for(const b of plan.blocks) {
    fill(ctx,paris?'#687b88':'#3e4c54',b.x-2,b.y-2,b.w+4,b.h+4);
    tiles(ctx,b,paris?'#cbc9b8':'#a2aa9e',paris?'#b1b4ab':'#8a9890',12,8);
  }
  if(paris){
    // Jardins da torre: dois tons de grama e passeio em volta, sem falsa colisão.
    fill(ctx,'#8ead8e',73,6,96,59);
    fill(ctx,'#abc1a0',75,8,92,55);
    // Jardins franceses estilizados, apenas padrões horizontais de terreno.
    for(const bx of [80,144]){
      tiles(ctx,{x:bx,y:11,w:18,h:45},'#8cb18e','#a8bfa2',6,8);
      fill(ctx,'#c7c9ae',bx+8,11,2,45);
      fill(ctx,'#c7c9ae',bx,29,18,3);
    }
    fill(ctx,'#d8cfb5',96,6,48,59);
    tiles(ctx,{x:70,y:65,w:108,h:51},'#d4cebb','#b9b9ae',10,7);
    // Rosácea de piso na praça em volta da torre: legível sem parecer parede.
    for(let dy=-23;dy<=23;dy++) {
      const outer=Math.floor(Math.sqrt(23*23-dy*dy));
      const inner=Math.floor(Math.sqrt(Math.max(0,20*20-dy*dy)));
      fill(ctx,'#9aa7a4',120-outer,88+dy,outer-inner,1);
      fill(ctx,'#9aa7a4',120+inner,88+dy,outer-inner,1);
    }
    fill(ctx,'#b0b7b4',118,66,4,45);
    fill(ctx,'#b0b7b4',97,86,46,4);
    fill(ctx,'#d5cbb1',0,114,level.w,6);
    fill(ctx,'#d5cbb1',0,150,level.w,6);
    for(let x=3;x<level.w;x+=12) {
      fill(ctx,'#8e9c9f',x,116,7,1);
      fill(ctx,'#9da8a9',x,153,7,1);
    }
    const shores=level.obstacles.filter(o=>o.art==='sena').sort((a,b)=>a.x-b.x);
    if(shores.length){
      const y=shores[0].y,h=shores[0].h;
      water(ctx,-bleedX,y,level.w+2*bleedX,h);
      for(let i=1;i<shores.length;i++){
        const from=shores[i-1].x+shores[i-1].w,to=shores[i].x;
        if(to>from) bridge(ctx,from,y,to-from,h);
      }
    }
  } else {
    // Grande praça de clínquer, avenida cinza e jardins geométricos.
    tiles(ctx,{x:168,y:62,w:144,h:52},'#b3937d','#927c70',12,8);
    tiles(ctx,{x:168,y:150,w:144,h:105},'#b09681','#927e72',12,8);
    fill(ctx,'#596970',0,114,level.w,36);
    fill(ctx,'#a5b0aa',0,114,level.w,2);
    fill(ctx,'#a5b0aa',0,148,level.w,2);
    // Trilhos de bonde fictícios, pintados no asfalto para dar uma identidade urbana.
    fill(ctx,'#49595d',0,122,level.w,2);
    fill(ctx,'#889592',0,122,level.w,1);
    fill(ctx,'#49595d',0,140,level.w,2);
    fill(ctx,'#889592',0,140,level.w,1);
    for(let x=4;x<level.w;x+=20) {
      fill(ctx,'#c4bb91',x,131,10,1);
      fill(ctx,'#697978',x,124,4,1);
      fill(ctx,'#697978',x,138,4,1);
    }
    for(const vx of [154,316]) for(let dy=117;dy<148;dy+=6)
      fill(ctx,'#c6cec0',vx,dy,9,3);
    for(const g of [{x:178,y:161,w:30,h:28},{x:270,y:161,w:29,h:28}]){
      fill(ctx,'#7f9282',g.x,g.y,g.w,g.h);
      fill(ctx,'#9cab88',g.x+2,g.y+2,g.w-4,g.h-4);
    }
  }
  fill(ctx,paris?'#93a2a8':'#75827e',0,-1,level.w,1);
  fill(ctx,paris?'#93a2a8':'#75827e',0,level.h,level.w,1);
}

export const europeLabels = theme => theme==='paris'
  ? ['CAFE','ATELIER','GALERIE','HOTEL','LIBRAIRIE','KIOSQUE','MARCHE','SALON','STUDIO','BOULANGER','MUSEE','FLEURS']
  : ['WERK','CAFE','MARKT','KIOSK','ATELIER','STUDIO','BAHN','HOTEL','BUCH','GALERIE','PLATZ','BISTRO'];

function signboard(ctx,sign,o,fy,color){
  if(!sign)return;
  const text=sign[0],w=measure(text)+4;
  if(w>o.w-4 || fy-o.y<12)return;
  const x=o.x+((o.w-w)>>1);
  fill(ctx,color,x,fy-12,w,11);
  drawText(ctx,text,x+2,fy-11,PAL.cal);
}

export function paintEuropeBuilding(ctx,rng,o,sign,windows,sector,theme){
  const paris=theme==='paris', {x,y,w,h}=o;
  const fy=y+Math.floor(h*0.58), facade=h-(fy-y);
  const roof=(paris?['#748da1','#718393','#8ba0ad','#648598']:['#555e60','#92695e','#79817d','#625f5d'])[(rng()*4)|0];
  const wall=(paris?['#e4d5b6','#d5c6ac','#c9cbb8','#e3ddc4']:['#b78a72','#b5afa0','#ba9882','#c6b09a'])[(rng()*4)|0];
  const trim=paris?'#ece5cb':'#d9c8ae';
  fill(ctx,roof,x,y,w,fy-y);
  if(paris){
    // Ardósia/pedra-zinco em duas águas, cumeeira e lucarnas com relevo.
    const roofH=fy-y, half=roofH>>1;
    fill(ctx,mix(roof,PAL.cal,.18),x+2,y+1,w-4,half-1);
    fill(ctx,mix(roof,PAL.breu,.22),x+2,y+half,w-4,roofH-half-2);
    for(let yy=y+3;yy<fy-2;yy+=4) {
      fill(ctx,mix(roof,PAL.breu,.17),x+3,yy,w-6,1);
      for(let xx=x+4+((yy&4)?3:0);xx<x+w-3;xx+=7)
        fill(ctx,mix(roof,PAL.cal,.17),xx,yy+1,1,2);
    }
    fill(ctx,'#c2cbca',x+3,y+half-1,w-6,2);
    fill(ctx,'#607786',x+3,y+half+1,w-6,1);
    const step= w>70?14:12;
    for(let xx=x+6;xx<x+w-8;xx+=step){
      fill(ctx,'#b4c2c7',xx,y+5,7,6);
      fill(ctx,'#4a6577',xx+1,y+7,5,4);
      fill(ctx,'#c5cfcf',xx+2,y+4,3,1);
      fill(ctx,'#92a9b1',xx+3,y+6,1,4);
    }
    if(roofH>=18){
      const vent=x+w-12;
      fill(ctx,'#6a7675',vent,y+roofH-10,5,7);
      fill(ctx,'#b9aa94',vent-2,y+roofH-11,9,3);
      fill(ctx,'#53656a',vent,y+roofH-10,5,1);
    }
  }else{
    // Oficinas de tijolo e galpões com claraboias, dutos e caixilharia metálica.
    const roofH=fy-y;
    fill(ctx,mix(roof,PAL.cal,.26),x+1,y+1,w-2,2);
    for(let yy=y+4;yy<fy-3;yy+=5) fill(ctx,mix(roof,PAL.breu,.18),x+2,yy,w-4,1);
    const saw=(o.x+o.y)%12===0;
    for(let xx=x+5;xx<x+w-8;xx+=11){
      if(saw){
        fill(ctx,'#45565a',xx,y+5,7,Math.min(11,roofH-7));
        fill(ctx,'#a8b7b2',xx+1,y+6,4,2);
        fill(ctx,'#7e9694',xx+1,y+8,4,3);
        fill(ctx,'#536a6d',xx+5,y+8,1,3);
      }else{
        fill(ctx,'#bbb0a0',xx,y+5,7,5);
        fill(ctx,'#627372',xx+1,y+6,5,3);
        fill(ctx,'#455958',xx,y+10,7,1);
      }
    }
    if(roofH>=16) {
      fill(ctx,'#465657',x+4,fy-7,w-8,2);
      fill(ctx,'#8d9b92',x+5,fy-7,w-10,1);
      fill(ctx,'#6d6e61',x+w-12,fy-12,5,5);
      fill(ctx,'#b0ac91',x+w-13,fy-13,7,2);
    }
    fill(ctx,'#4b5759',x+2,fy-3,w-4,1);
  }
  fill(ctx,wall,x,fy,w,facade);
  fill(ctx,trim,x,fy-1,w,2);
  fill(ctx,mix(wall,PAL.breu,.27),x+w-2,fy,2,facade);
  if(!paris)for(let yy=fy+5;yy<y+h;yy+=4)fill(ctx,mix(wall,PAL.breu,.17),x,yy,w-2,1);
  for(let xx=x+5;xx+8<x+w-2;xx+=11){
    const yy=fy+3, wh=Math.min(7,facade-5);
    fill(ctx,trim,xx-1,yy-1,9,wh+2);
    fill(ctx,paris?'#49646d':'#4a6264',xx,yy,7,wh);
    fill(ctx,paris?'#81a2ac':'#7d9694',xx,yy,7,2);
    fill(ctx,trim,xx+3,yy,1,wh);
    if(paris){
      fill(ctx,'#665f59',xx-1,yy+wh,9,1);
      for(let dx=0;dx<8;dx+=2)fill(ctx,'#746e65',xx+dx,yy+wh-1,1,2);
    }
    if(rng()<.18)windows.push({x:xx+1,y:yy+1,w:5,h:Math.max(1,wh-2),sector});
  }
  fill(ctx,mix(wall,PAL.breu,.2),x,y+h-2,w,2);
  signboard(ctx,sign,o,fy,paris?'#4a6873':'#685650');
}

export function paintEuropeLandmark(ctx,o){
  const {x,y,w,h,art}=o,cx=x+(w>>1),floor=y+h;
  if(art==='torre'){
    // Torre original, com contorno escuro, pernas curvas, treliça diagonal,
    // plataformas e arco vazado. A base conserva o footprint da fase.
    tiles(ctx,{x,y,w,h},'#c6c8b4','#b2b9aa',8,6);
    const body=h-8, foot=(w>>1)-3;
    const reach=i=>Math.max(1,Math.round(2+ (foot-2)*(Math.max(0,i-7)/(body-7))**1.72));
    const iron='#3c505a', edge='#849996', shade='#29404a', bronze='#b9a581';
    fill(ctx,'#82928d',x+2,floor-8,w-4,7);
    fill(ctx,'#e0d7be',x+2,floor-7,w-4,2);
    fill(ctx,'#657d80',cx-foot-1,floor-8,foot-5,4);
    fill(ctx,'#657d80',cx+5,floor-8,foot-4,4);
    fill(ctx,shade,cx-1,y,2,9);
    fill(ctx,edge,cx,y,1,7);
    fill(ctx,'#e0b779',cx-1,y+2,3,2);
    for(let i=7;i<body;i++){
      const r=reach(i), t=i/body;
      const thick=t>.70?4:t>.38?3:2;
      fill(ctx,shade,cx-r-1,y+i,thick,1);
      fill(ctx,shade,cx+r-thick+2,y+i,thick,1);
      fill(ctx,iron,cx-r,y+i,1,1);
      fill(ctx,iron,cx+r,y+i,1,1);
      fill(ctx,edge,cx-r+1,y+i,1,1);
      if(i%4===0)fill(ctx,bronze,cx+r-1,y+i,1,1);
    }
    // Xs nas seções superiores; deixa o arco grande sem preencher.
    for(let top=9;top<35;top+=6){
      const bottom=top+5, r0=reach(top),r1=reach(bottom);
      for(let dy=0;dy<=5;dy++){
        const from=Math.round(-r0+(r1+r0)*dy/5);
        const to=Math.round(r0-(r0+r1)*dy/5);
        fill(ctx,iron,cx+from,y+top+dy,1,1);
        fill(ctx,edge,cx+to,y+top+dy,1,1);
      }
    }
    for(const [yy,span] of [[17,9],[29,17],[38,27]]) {
      fill(ctx,shade,cx-(span>>1),y+yy,span,3);
      fill(ctx,bronze,cx-(span>>1),y+yy,span,1);
      fill(ctx,iron,cx-(span>>1)+2,y+yy+3,span-4,1);
    }
    // Pequenos tirantes inclinados junto do arco e bases abertas.
    for(let dy=0;dy<8;dy++){
      const xx=Math.min(foot,7+dy);
      fill(ctx,edge,cx-xx,y+38+dy,1,1);
      fill(ctx,edge,cx+xx,y+38+dy,1,1);
    }
    return true;
  }
  if(art==='portao'){
    // Portão clássico estilizado: frontão verde-pátina e cinco vãos.
    tiles(ctx,{x,y,w,h},'#9e9580','#847e70',8,6);
    fill(ctx,'#63706b',x+2,y+10,w-4,h-13);
    fill(ctx,'#e2d2ac',x+2,floor-4,w-4,3);
    fill(ctx,'#f2e0b6',x+3,y+10,w-6,2);
    fill(ctx,'#38645c',x+3,y+6,w-6,4);
    fill(ctx,'#7fa095',x+6,y+3,w-12,3);
    fill(ctx,'#a8b4a0',cx-6,y+1,12,3);
    fill(ctx,'#567c71',cx-3,y,6,3);
    for(let i=0;i<6;i++){
      const xx=x+5+Math.round(i*(w-14)/5);
      fill(ctx,'#e5d5b1',xx,y+12,4,h-16);
      fill(ctx,'#b3a184',xx+3,y+12,1,h-16);
      fill(ctx,'#f0e0ba',xx-1,y+12,5,2);
      fill(ctx,'#c0af8e',xx-1,floor-6,5,2);
    }
    return true;
  }
  if(art==='relogio'){
    // Torre-relógio fictícia, tijolos e mostrador grande para leitura em 1x.
    fill(ctx,'#71635d',x,y,w,h);
    fill(ctx,'#a98672',x+4,y+8,w-8,h-10);
    fill(ctx,'#695d59',cx-12,y+3,24,8);
    fill(ctx,'#7b9486',cx-8,y,16,4);
    for(let yy=y+12;yy<floor-2;yy+=4)fill(ctx,'#8d7164',x+5,yy,w-10,1);
    fill(ctx,'#ded3b7',cx-10,y+12,20,17);
    fill(ctx,'#344c53',cx-8,y+14,16,13);
    fill(ctx,'#ede8cb',cx-6,y+16,12,9);
    fill(ctx,'#48565a',cx,y+17,1,6);
    fill(ctx,'#48565a',cx,y+20,4,1);
    return true;
  }
  return false;
}

export function paintEuropeWaterObstacle(ctx,o){
  if(o.art!=='sena')return false;
  water(ctx,o.x,o.y,o.w,o.h);
  fill(ctx,'#9eb4b9',o.x,o.y,o.w,1);
  fill(ctx,'#8297aa',o.x,o.y+o.h-1,o.w,1);
  // Barcos fictícios dentro do retângulo de água não jogável.
  for(let x=o.x+14;x+21<o.x+o.w;x+=96){
    const y=o.y+7+(x%6);
    fill(ctx,'#426b80',x+1,y+4,20,2);
    fill(ctx,'#c6bca2',x+2,y+1,16,4);
    fill(ctx,'#e7ddc6',x+4,y+1,10,1);
    fill(ctx,'#4c737c',x+5,y+2,6,2);
    fill(ctx,'#8d7664',x+14,y,3,2);
  }
  return true;
}
