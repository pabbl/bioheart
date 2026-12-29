// Arte original da orla fictícia. Só pinta a camada estática; a colisão vem de rio.js.
const fill = (ctx, color, x,y,w,h) => { ctx.fillStyle = color; ctx.fillRect(x,y,w,h); };

export function paintRioBackdrop(ctx, level, bleedX, bleedY) {
  const x0 = -bleedX, width = level.w + 2*bleedX;
  // Morros de granito no horizonte, sem alterar o limite da área jogável.
  fill(ctx,'#91b6c1',x0,-bleedY,width,bleedY-3);
  const hills = [
    {x:50,r:155,h:104,c:'#6c987c'},{x:277,r:170,h:144,c:'#54846d'},
    {x:470,r:136,h:98,c:'#78a184'},
  ];
  for (const {x,r,h,c} of hills) {
    for (let dx=-r; dx<r; dx+=3) {
      const height=Math.round(h*Math.sqrt(Math.max(0,1-(dx/r)**2)));
      const rough=Math.round(Math.sin(dx/8)*3+Math.sin(dx/19)*5);
      fill(ctx,c,x+dx,-height-rough-4,3,height+rough);
      if ((dx+999)%9===0) fill(ctx,'#83ad88',x+dx,-Math.round(height*0.72)-3,2,Math.ceil(height*.1));
    }
  }
  // Casas pequenas na encosta só ao fundo, telhas e fachadas variadas.
  for(let i=0;i<20;i++){
    const x=i*29-32, y=-16-(i%5)*11;
    if(y<-88)continue;
    const walls=['#b6a48a','#c2a374','#aeb4ae','#ae8482'];
    fill(ctx,'#2d393b',x+2,y+3,13,9);
    fill(ctx,walls[i%4],x,y,12,9);
    fill(ctx,'#855e51',x-1,y-2,14,3);
    fill(ctx,'#35434a',x+4,y+3,3,4);
  }
  // Encosta no chão do tabuleiro: faixa de jardins baixos e trilhas, não parede.
  for (let x=0;x<level.w;x+=5) {
    const h=10+Math.round(4*Math.sin(x/26)+3*Math.cos(x/12));
    fill(ctx,'#82aa8a',x,0,5,h);
    fill(ctx,'#6e987a',x,0,5,2);
  }
  // A rua paralela termina no desenho ondulado do calçadão e passa à areia.
  fill(ctx,'#e5dfc8',x0,210,width,26);
  fill(ctx,'#faf0cf',x0,210,width,2);
  for(let x=x0;x<x0+width;x++){
    const wave=Math.round(3*Math.sin(x*Math.PI/16));
    fill(ctx,'#405755',x,215+wave,1,4);
    fill(ctx,'#405755',x,226-wave,1,4);
    if(x%4===0)fill(ctx,'#c4c3b3',x,212,1,1);
  }
  fill(ctx,'#95836e',x0,236,width,2);
  fill(ctx,'#e3cd99',x0,238,width,20);
  for(let y=240;y<257;y+=3)
    for(let x=x0+((y*13)%17);x<x0+width;x+=17) {
      fill(ctx,'#ceb37f',x,y,2,1);
      fill(ctx,'#f4ddb1',x+6,y+1,2,1);
    }
  // Mar sólido abaixo de y=258. Espuma em fileiras, não é terreno jogável.
  fill(ctx,'#419fac',x0,258,width,level.h+bleedY-258);
  fill(ctx,'#dcf1d9',x0,258,width,2);
  // Linha quebrada de espuma em pixel art, bem distinta do rio de Paris.
  for(let x=x0;x<x0+width-5;x+=9) {
    const yy=261+Math.round(2*Math.sin(x/9));
    fill(ctx,'#b9e1d0',x,yy,7,1);
    fill(ctx,'#73bfc0',x+3,yy+1,4,1);
  }
  for(let y=264;y<level.h+bleedY-1;y+=6) {
    for(let x=x0+((y*7)%26);x<x0+width-8;x+=26) {
      const drift=Math.round(2*Math.sin(x/11));
      fill(ctx,'#7cc4c5',x,y+drift,12,1);
      fill(ctx,'#398996',x+7,y+2+drift,7,1);
    }
  }
}

// Granito e vegetação pintados dentro do próprio retângulo sólido.
export function paintRioRock(ctx,o) {
  const {x,y,w,h}=o;
  fill(ctx,'#4c5653',x,y,w,h);
  for(let py=y;py<y+h;py+=4){
    const offset=(py*7)%Math.max(1,w-3);
    fill(ctx,'#738171',x,py,w-2,2);
    fill(ctx,'#3e4845',x+offset,py,2,4);
  }
  fill(ctx,'#90988b',x,y,w,2);
  fill(ctx,'#303e41',x+w-2,y,2,h);
  // Mirante simbólico em pixel art no afloramento de pedra; lembra as silhuetas
  // monumentais cariocas sem traçar um edifício ou uma localização existente.
  if (h >= 30 && w >= 20) {
    const cx=x+(w>>1), top=y+5;
    fill(ctx,'#4c6660',cx-5,top+21,11,5);
    fill(ctx,'#b7bca6',cx-4,top+18,9,3);
    fill(ctx,'#f2e9cd',cx-2,top+5,5,14);
    fill(ctx,'#f2e9cd',cx-10,top+7,21,3);
    fill(ctx,'#cdc9b2',cx-10,top+10,21,1);
    fill(ctx,'#f2e9cd',cx-1,top+1,3,4);
    fill(ctx,'#bec7ad',cx+2,top+13,1,6);
  }
  for(let i=0;i<4;i++) {
    const px=x+Math.max(0,Math.round((w-4)*i/3));
    fill(ctx,'#50684b',px,y+Math.min(h-3,(i*7)%h),3,3);
  }
}
