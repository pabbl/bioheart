// Fase 2: bairro portuário caribenho fictício. Costa ao sul, duas alamedas largas,
// casas geminadas e o farol no centro de uma praça aberta.
// Dados puramente fictícios, alinhados à grade de navegação de 6 px.
const CELL = 6;
const rect = (cx, cy, cw, ch) => ({ x: cx * CELL, y: cy * CELL, w: cw * CELL, h: ch * CELL });
const point = (cx, cy) => ({ x: cx * CELL + 3, y: cy * CELL + 3 });
const of = (kind, list) => list.map(([cx, cy, cw, ch, art]) => ({ kind, ...rect(cx, cy, cw, ch), ...(art ? { art } : {}) }));

const predios = of('predio', [
  // Praça do Farol: a torre ocupa o centro e os pedestres circulam de todos os lados.
  [2, 2, 10, 7], [14, 2, 8, 7], [25, 2, 14, 7],
  [2, 12, 8, 7], [18, 12, 4, 6, 'farol'], [29, 13, 9, 6],
  // Mercado Velho: galerias compridas e travessas.
  [43, 2, 14, 8], [61, 2, 17, 7], [43, 13, 7, 6], [54, 12, 10, 7], [70, 12, 8, 7],
  // Rua das Varandas: casas de frente estreita, duas fileiras de fachadas.
  [2, 25, 6, 6], [9, 25, 7, 6], [17, 25, 8, 6], [26, 25, 6, 7], [33, 25, 6, 6],
  [2, 35, 10, 5], [14, 35, 8, 5], [25, 35, 7, 5], [34, 35, 5, 5],
  // Cais do Leste: os armazéns deixam um largo de circulação entre eles.
  [43, 25, 12, 7], [68, 25, 10, 7], [43, 36, 12, 4], [68, 35, 10, 5],
]);

const muros = of('muro', [
  [65, 13, 1, 5],
  [59, 29, 4, 3], // borda de pedra de um canteiro
  [0, 43, 80, 2, 'mar'], // água além do paredão: área sólida, dois tiles de mapa
]);
const barracas = of('barraca', [
  [12, 11, 3, 2], [24, 15, 3, 2], [16, 19, 3, 2],
  [51, 13, 2, 3], [57, 20, 3, 2], [66, 11, 3, 2],
  [57, 25, 3, 2], [63, 35, 3, 2], [60, 38, 3, 2],
]);
const carros = of('carro', [
  [10, 22, 4, 2], [30, 21, 4, 2], [49, 22, 4, 2], [64, 21, 4, 2],
  [40, 11, 2, 4], [40, 30, 2, 4], [58, 4, 2, 4], [66, 17, 3, 2],
  [22, 33, 3, 2],
]);

const quarteirao = (id, name, x, y, w, h, bx, by) => ({ id, name, ...rect(x, y, w, h), breaker: point(bx, by) });
const poste = (sector, x, y) => ({ ...point(x, y), sector });
const civis = (type, count, x, y, w, h) => ({ type, count, area: rect(x, y, w, h) });
const ronda = (...points) => ({ path: points.map(([x,y]) => point(x,y)) });

/** @type {import('../contrato.js').LevelDef} */
export const PORTO = {
  id: 'porto',
  theme: 'porto',
  name: 'Porto da Brisa',
  brief: 'A praça está cheia e o mercado ainda não fechou. Tome as ruas do porto antes de a brigada fechar as saídas.',
  seed: 1959,
  vehicle: 'boat',
  boss: { id: 'capitao-cais', name: 'Capitão do Cais', type: 'guarda', alert: 0.2, spawn: point(21,23) },
  w: 480, h: 270,
  obstacles: [...predios, ...muros, ...barracas, ...carros],
  sectors: [
    quarteirao(0, 'Praça do Farol', 0, 0, 41, 22, 15, 9),
    quarteirao(1, 'Mercado Velho', 41, 0, 39, 22, 48, 10),
    quarteirao(2, 'Rua das Varandas', 0, 22, 41, 23, 12, 31),
    quarteirao(3, 'Cais do Leste', 41, 22, 39, 23, 48, 32),
  ],
  lamps: [
    poste(0, 11, 9), poste(0, 23, 10), poste(0, 13, 16), poste(0, 28, 20), poste(0, 1, 20),
    poste(1, 59, 11), poste(1, 67, 9), poste(1, 42, 20), poste(1, 76, 20), poste(1, 57, 10),
    poste(2, 6, 33), poste(2, 13, 41), poste(2, 29, 41), poste(2, 37, 32), poste(2, 1, 41),
    poste(3, 56, 34), poste(3, 64, 28), poste(3, 63, 41), poste(3, 73, 41), poste(3, 78, 33),
  ],
  civilians: [
    civis('morador', 8, 10, 10, 19, 9),
    civis('feirante', 4, 10, 10, 19, 9),
    civis('pregador', 2, 10, 13, 11, 7),
    civis('enfermeiro', 2, 22, 11, 7, 9),
    civis('feirante', 6, 50, 10, 20, 11),
    civis('morador', 5, 52, 9, 18, 12),
    civis('entregador', 4, 43, 20, 35, 5),
    civis('morador', 8, 1, 31, 38, 4),
    civis('entregador', 3, 2, 41, 35, 3),
    civis('seguranca', 3, 43, 32, 19, 4),
    civis('morador', 6, 55, 32, 13, 9),
    civis('entregador', 3, 43, 41, 32, 3),
    civis('guarda', 3, 38, 4, 5, 35),
    civis('guarda', 2, 42, 41, 36, 3),
    civis('enfermeiro', 2, 56, 33, 11, 5),
    civis('pregador', 1, 64, 33, 5, 8),
  ],
  guards: [
    ronda([1,20], [21,23], [38,20], [23,10], [11,15]),
    ronda([42,9], [59,11], [67,10], [78,20], [55,23]),
    { ...ronda([42,41], [77,41], [65,33], [42,33]), type: 'choque' },
  ],
  technicianSpawn: point(78, 42),
  guardAim: 1.6,
  guardReload: 4.2,
  guardAlerts: [0, 0.25, 0.5],
  missions: [{ id: 'chefe' }, { id: 'vigias', n: 2 }, { id: 'semPoderes' }],
  doses: 3,
  cuts: 0,
  noBlackout: true,
  cutSeconds: 10,
  refundEvery: 12,
  stars: [26, 46, 59],
};
