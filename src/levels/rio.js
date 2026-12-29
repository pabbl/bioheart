// Fase 3: bairro fictício à beira-mar, inspirado na paisagem carioca.
// A avenida separa as encostas do calçadão; a faixa de areia é jogável.
// Retângulos na grade de 6 px, sem correspondência com ruas ou endereços reais.
const CELL = 6;
const rect = (x, y, w, h) => ({ x: x * CELL, y: y * CELL, w: w * CELL, h: h * CELL });
const point = (x, y) => ({ x: x * CELL + 3, y: y * CELL + 3 });
const of = (kind, list) => list.map(([x,y,w,h,art]) => ({ kind, ...rect(x,y,w,h), ...(art ? { art } : {}) }));
const predios = of('predio', [
  [2,2,8,7], [14,2,10,7], [2,12,7,7], [14,12,10,7],
  [30,2,8,5], [42,2,9,6], [30,11,6,8], [42,12,9,7],
  [56,2,10,8], [70,2,8,8], [56,14,7,5], [70,12,8,7],
  [2,25,8,6], [15,25,9,7], [30,25,9,6], [44,25,7,6],
  [57,25,8,6], [70,25,8,6],
]);
const muros = of('muro', [
  [38,0,4,7,'morro'], [39,7,2,2,'morro'],
  [10,16,1,3], [64,14,1,4], [28,25,1,4],
  [0,43,80,2,'praia'], // mar sólido, areia e calçadão livres acima
]);
const barracas = of('barraca', [
  [11,10,3,2], [18,21,3,2], [36,9,3,2], [46,20,3,2],
  [65,11,3,2], [8,34,3,2], [35,34,3,2], [61,34,3,2],
  [20,40,2,2], [49,40,2,2], [75,40,2,2],
]);
const carros = of('carro', [
  [4,21,4,2], [24,12,2,4], [40,22,4,2], [53,4,2,4],
  [67,21,4,2], [53,30,2,4],
]);
const setor = (id, name, x,y,w,h,bx,by) => ({ id, name, ...rect(x,y,w,h), breaker:point(bx,by) });
const poste = (sector,x,y) => ({ ...point(x,y), sector });
const civis = (type,count,x,y,w,h) => ({ type,count,area:rect(x,y,w,h) });
const ronda = (...points) => ({ path:points.map(([x,y]) => point(x,y)) });

/** @type {import('../contrato.js').LevelDef} */
export const RIO = {
  id:'rio',
  theme:'rio',
  name:'Orla do Rio',
  brief:'O surto chegou à orla. Suba pelas ladeiras e ocupe o calçadão antes que os vigias fechem o bairro.',
  seed:1932,
  vehicle:'bus',
  boss:{id:'magnata',name:'O Magnata',type:'entregador',alert:0.24,spawn:point(40,37)},
  w:480, h:270,
  obstacles:[...predios,...muros,...barracas,...carros],
  sectors:[
    setor(0,'Pracinha',0,0,26,21,11,9),
    setor(1,'Morro do Sol',26,0,27,21,40,10),
    setor(2,'Ladeira dos Pescadores',53,0,27,21,68,10),
    setor(3,'Beco da Feira',0,21,26,24,12,32),
    setor(4,'Ruas do Costão',26,21,27,24,40,32),
    setor(5,'Calçadão',53,21,27,24,67,32),
  ],
  lamps:[
    poste(0,11,4),poste(0,12,16),poste(0,1,20),poste(0,23,20),
    poste(1,28,6),poste(1,37,12),poste(1,40,20),poste(1,52,10),
    poste(2,55,12),poste(2,67,5),poste(2,68,18),poste(2,78,20),
    poste(3,12,26),poste(3,14,34),poste(3,1,37),poste(3,25,37),
    poste(4,27,36),poste(4,41,26),poste(4,42,36),poste(4,52,37),
    poste(5,55,37),poste(5,67,27),poste(5,66,37),poste(5,78,37),
  ],
  civilians:[
    civis('morador',7,9,9,5,11), civis('morador',6,36,11,6,10),
    civis('morador',6,63,10,7,11), civis('morador',5,11,24,4,10),
    civis('feirante',4,2,32,22,5), civis('feirante',4,27,31,25,6),
    civis('feirante',3,55,32,22,8), civis('entregador',4,1,20,77,5),
    civis('entregador',4,1,37,77,3), civis('morador',6,2,39,75,3),
    civis('enfermeiro',2,9,9,5,11), civis('enfermeiro',2,63,10,7,11),
    civis('enfermeiro',1,36,31,10,6), civis('seguranca',3,55,32,22,7),
    civis('seguranca',2,36,11,6,10), civis('guarda',3,26,2,3,34),
    civis('guarda',2,52,9,3,34), civis('guarda',2,30,37,19,5),
    civis('pregador',2,11,24,4,10), civis('pregador',2,55,32,22,7),
    civis('pregador',1,36,31,10,6),
  ],
  guards:[
    ronda([11,9],[11,21],[27,21],[27,4],[11,4]),
    ronda([40,10],[40,18],[51,20],[53,20],[53,10]),
    { ...ronda([67,10],[67,18],[78,21],[79,32],[67,32]), type: 'choque' },
    ronda([2,37],[27,37],[56,37],[77,37]),
  ],
  technicianSpawn:point(78,33),
  guardAim:1.45,
  guardReload:3.9,
  guardAlerts:[0,0.22,0.45,0.7],
  missions: [{ id: 'chefe' }, { id: 'semLab' }, { id: 'lotacao', n: 75 }],
  doses:4,
  cuts: 0,
  noBlackout: true,
  cutSeconds:10,
  refundEvery:12,
  stars: [31, 51, 66],
};
