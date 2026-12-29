// Paris imaginária: rio horizontal e duas pontes de um tabuleiro fictício.
// O monumento é uma silhueta original; não representa endereços nem plantas reais.
const rect = (x,y,w,h) => ({ x:x*6, y:y*6, w:w*6, h:h*6 });
const point = (x,y) => ({ x:x*6+3, y:y*6+3 });
const of = (kind,list) => list.map(([x,y,w,h,art]) => ({ kind, ...rect(x,y,w,h), ...(art ? {art} : {}) }));
const sector = (id,name,x,y,w,h,bx,by) => ({ id,name,...rect(x,y,w,h),breaker:point(bx,by) });
const lamp = (sector,x,y) => ({ ...point(x,y),sector });
const civil = (type,count,x,y,w,h) => ({ type,count,area:rect(x,y,w,h) });
const route = (...points) => ({path:points.map(([x,y])=>point(x,y))});

const predios = of('predio', [
  [2,2,11,7], [27,2,11,7], [2,12,11,6], [28,13,10,5],
  [17,3,6,9,'torre'],
  [42,2,12,8], [63,2,15,7], [42,13,11,5], [64,12,14,6],
  [2,27,10,7], [26,27,12,7], [2,37,13,6], [25,37,13,6],
  [42,27,11,7], [63,27,15,7], [42,37,12,6], [64,37,14,6],
]);
const muros = of('muro', [
  [0,20,17,5,'sena'], [22,20,33,5,'sena'], [61,20,19,5,'sena'],
  [14,4,1,5], [39,30,1,5],
]);
const barracas = of('barraca', [
  [14,12,2,2], [24,13,3,2], [14,30,3,2], [22,36,3,2],
  [56,11,3,2], [60,16,3,2], [55,36,3,2], [60,30,3,2],
]);
const carros = of('carro', [
  [15,17,2,3], [22,25,2,4], [58,14,2,4], [55,31,2,4],
  [35,10,3,2], [68,19,4,1],
]);

/** @type {import('../contrato.js').LevelDef} */
export const PARIS = {
  id:'paris', theme:'paris', name:'Paris',
  brief:'As duas pontes unem bairros separados pelo rio. Espalhe o surto antes que a contenção feche o centro.',
  seed:1889,w:480,h:270,
  obstacles:[...predios,...muros,...barracas,...carros],
  sectors:[
    sector(0,'Praça da Torre',0,0,40,22,25,9),
    sector(1,'Galeria Norte',40,0,40,22,60,10),
    sector(2,'Margem Oeste',0,22,40,23,18,35),
    sector(3,'Margem Leste',40,22,40,23,60,35),
  ],
  lamps:[
    lamp(0,14,10),lamp(0,25,9),lamp(0,17,19),lamp(0,24,18),
    lamp(1,56,10),lamp(1,60,10),lamp(1,54,19),lamp(1,62,19),
    lamp(2,16,26),lamp(2,20,29),lamp(2,18,35),lamp(2,23,41),
    lamp(3,57,26),lamp(3,61,27),lamp(3,60,35),lamp(3,62,42),
  ],
  civilians:[
    civil('morador',8,13,9,14,10),civil('feirante',5,13,12,14,7),civil('pregador',2,15,12,12,7),civil('seguranca',2,21,12,9,7),
    civil('morador',8,53,9,11,10),civil('entregador',5,54,7,9,12),civil('enfermeiro',2,54,10,10,9),civil('guarda',2,53,10,10,9),
    civil('morador',8,12,27,14,10),civil('entregador',4,14,26,11,15),civil('feirante',3,13,30,11,7),civil('pregador',2,15,31,10,8),
    civil('morador',8,53,26,11,11),civil('enfermeiro',2,55,28,9,10),civil('seguranca',3,54,27,10,10),civil('entregador',2,54,26,10,15),civil('guarda',2,54,32,10,9),
  ],
  guards:[
    route([14,10],[18,19],[20,22],[20,27],[23,15]),
    { ...route([55,10],[57,19],[58,26],[61,15]), type: 'atirador' },
    route([14,35],[23,35],[20,41],[20,27]),
    { ...route([54,35],[62,35],[61,42],[58,25]), type: 'choque' },
  ],
  technicianSpawn:point(75,35),
  boss:{id:'maestro',name:'O Maestro',type:'pregador',alert:0.40,spawn:point(25,9)},
  vehicle:'van',
  guardAim:1.2,guardReload:3.8,guardAlerts:[0,0.20,0.45,0.70],
  missions: [{ id: 'chefe' }, { id: 'economia', n: 2 }, { id: 'vigias', n: 2 }],
  doses:4,cuts:0,noBlackout:true,cutSeconds:10,refundEvery:12,stars:[44,56,64],
};
