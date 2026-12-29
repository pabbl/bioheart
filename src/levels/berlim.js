// Berlim imaginária: três faixas urbanas, uma avenida e uma praça monumental.
// Sem correspondência com ruas, instituições ou arranjos reais.
const rect = (x,y,w,h) => ({x:x*6,y:y*6,w:w*6,h:h*6});
const point = (x,y) => ({x:x*6+3,y:y*6+3});
const of = (kind,list) => list.map(([x,y,w,h,art]) => ({kind,...rect(x,y,w,h),...(art?{art}:{})}));
const sector = (id,name,x,y,w,h,bx,by) => ({id,name,...rect(x,y,w,h),breaker:point(bx,by)});
const lamp = (sector,x,y) => ({...point(x,y),sector});
const civil = (type,count,x,y,w,h) => ({type,count,area:rect(x,y,w,h)});
const route = (...points) => ({path:points.map(([x,y])=>point(x,y))});

const predios = of('predio', [
  [2,2,11,8], [15,2,9,8], [2,13,10,5], [16,13,8,5],
  [2,26,10,8], [16,26,8,8], [2,37,10,6], [16,37,8,6],
  [29,2,9,8], [45,2,7,8], [37,13,7,5,'portao'],
  [29,36,9,7], [46,36,6,7],
  [56,2,9,7], [70,2,8,8], [56,12,9,6], [69,12,9,6,'relogio'],
  [56,26,10,7], [71,26,7,7], [56,37,9,6], [70,36,8,7],
]);
const muros = of('muro', [
  [30,13,1,4], [49,13,1,4], [34,28,5,2], [46,28,4,2],
  [13,14,1,3], [66,38,1,4],
]);
const barracas = of('barraca', [
  [14,11,3,2], [12,35,3,2], [29,31,3,2], [40,31,3,2], [48,33,3,2],
  [66,10,3,2], [66,34,3,2], [68,25,2,3],
]);
const carros = of('carro', [
  [5,20,4,2], [19,23,4,2], [30,20,4,2], [47,23,4,2], [62,20,4,2],
  [25,6,2,4], [53,30,2,4],
]);

/** @type {import('../contrato.js').LevelDef} */
export const BERLIM = {
  id:'berlim', theme:'berlim', name:'Berlim',
  brief:'A avenida é larga, mas a brigada está chegando. Use os largos e as travessas para espalhar a horda.',
  seed:1989,w:480,h:270,
  obstacles:[...predios,...muros,...barracas,...carros],
  sectors:[
    sector(0,'Bairro das Oficinas',0,0,26,45,13,11),
    sector(1,'Praça do Portão',26,0,28,45,42,21),
    sector(2,'Alameda do Relógio',54,0,26,45,67,19),
  ],
  lamps:[
    lamp(0,14,10),lamp(0,24,19),lamp(0,13,24),lamp(0,2,24),lamp(0,13,34),
    lamp(1,39,11),lamp(1,45,19),lamp(1,28,25),lamp(1,42,27),lamp(1,44,34),lamp(1,50,31),
    lamp(2,66,19),lamp(2,78,19),lamp(2,70,24),lamp(2,67,33),lamp(2,69,43),
  ],
  civilians:[
    civil('morador',10,12,10,4,25),civil('entregador',5,1,18,24,8),civil('feirante',4,10,10,9,8),civil('seguranca',2,11,26,5,10),civil('guarda',2,24,10,2,24),
    civil('morador',10,28,10,25,25),civil('feirante',7,27,30,25,6),civil('pregador',3,31,14,18,15),civil('enfermeiro',4,39,20,12,14),civil('entregador',3,28,18,24,8),civil('guarda',2,39,18,11,16),
    civil('morador',10,65,9,6,31),civil('entregador',4,56,18,23,8),civil('feirante',4,65,24,6,12),civil('seguranca',3,65,12,5,24),civil('enfermeiro',2,65,33,6,10),civil('guarda',1,65,18,5,17),
  ],
  guards:[
    route([13,10],[14,19],[14,25],[14,34],[25,35]),
    { ...route([39,11],[45,19],[42,21],[42,27],[44,34]), type: 'atirador' },
    route([66,19],[78,24],[70,24],[69,34],[65,35]),
    { ...route([28,24],[28,35],[44,35],[54,35],[54,24]), type: 'choque' },
  ],
  technicianSpawn:point(78,35),
  boss:{id:'sentinela',name:'A Sentinela',type:'enfermeiro',alert:0.45,spawn:point(42,21)},
  vehicle:'truck',
  guardAim:1.35,guardReload:3.7,guardAlerts:[0,0.18,0.42,0.65],
  missions: [{ id: 'chefe' }, { id: 'vigias', n: 3 }, { id: 'relogio', n: 90 }],
  doses:4,cuts:0,noBlackout:true,cutSeconds:10,refundEvery:12,stars:[36,59,72],
};
