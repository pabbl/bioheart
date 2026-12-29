// Fase 1: Feira da Baixada. Seis quarteirões (3x2), a feira na avenida do meio.
//
//   colunas em x: beco 0..12 | bloco 12..150 | rua 150..174 | bloco 174..306 | rua 306..330 | bloco 330..468 | beco
//   linhas em y:  beco 0..12 | bloco 12..120 | avenida 120..150 | bloco 150..258 | beco 258..270
//
// Obstáculos são dados em células de 6 px (exigência da navegação, ver src/sim/nav.js).

const CELL = 6;
const rect = (cx, cy, cw, ch) => ({ x: cx * CELL, y: cy * CELL, w: cw * CELL, h: ch * CELL });
const of = (kind, list) => list.map(([cx, cy, cw, ch]) => ({ kind, ...rect(cx, cy, cw, ch) }));

const predios = of('predio', [
  // Beco do Sal
  [2, 2, 8, 6], [13, 2, 12, 5], [2, 11, 6, 9], [17, 11, 8, 9],
  // Vila Operária
  [29, 2, 6, 8], [38, 2, 13, 5], [29, 13, 8, 7], [41, 10, 10, 7],
  // Rua do Poço
  [55, 2, 9, 7], [67, 2, 11, 9], [55, 12, 6, 8], [68, 14, 10, 6],
  // Cortiço
  [2, 25, 9, 6], [14, 25, 11, 5], [2, 34, 7, 9], [12, 36, 6, 7], [19, 33, 6, 10],
  // Praça da Feira
  [29, 25, 5, 6], [46, 25, 5, 6], [29, 38, 8, 5], [43, 38, 8, 5],
  // Travessa Norte
  [55, 25, 8, 8], [66, 25, 12, 6], [55, 36, 9, 7], [68, 37, 10, 6],
]);

const muros = of('muro', [
  [11, 13, 1, 7],
  [39, 19, 6, 1],
  [64, 12, 1, 6],
  [66, 34, 12, 1],
]);

const barracas = of('barraca', [
  // na avenida
  [8, 21, 3, 2], [18, 22, 3, 2], [33, 22, 3, 2], [41, 21, 3, 2], [47, 22, 3, 2], [63, 21, 3, 2],
  // na praça
  [36, 28, 3, 2], [41, 28, 3, 2], [32, 34, 3, 2], [39, 33, 3, 2], [45, 34, 3, 2],
]);

const carros = of('carro', [
  [3, 23, 4, 2], [58, 20, 4, 2], [72, 23, 4, 2],
  [25, 8, 2, 4], [27, 35, 2, 4], [53, 30, 2, 4], [51, 5, 2, 4],
]);

const quarteirao = (id, name, x, y, w, h, bx, by) => ({ id, name, x, y, w, h, breaker: { x: bx, y: by } });
const poste = (sector, x, y) => ({ x, y, sector });
const civis = (type, count, cx, cy, cw, ch) => ({ type, count, area: rect(cx, cy, cw, ch) });
const ronda = (...points) => ({ path: points.map(([x, y]) => ({ x, y })) });

/** @type {import('../contrato.js').LevelDef} */
export const FEIRA = {
  id: 'feira',
  name: 'Feira da Baixada',
  brief: 'A feira não fechou e a brigada está na rua. Solte a cepa, corte a luz do quarteirão e deixe o breu trabalhar.',
  seed: 1907,
  vehicle: 'van',
  boss: { id: 'fiscal-fantasma', name: 'Fiscal Fantasma', type: 'seguranca', alert: 0.16, spawn: { x: 165, y: 135 } },
  w: 480,
  h: 270,
  obstacles: [...predios, ...muros, ...barracas, ...carros],
  // cada quadro fica no pé de uma fachada sul
  sectors: [
    quarteirao(0, 'Beco do Sal', 0, 0, 162, 135, 123, 45),
    quarteirao(1, 'Vila Operária', 162, 0, 156, 135, 267, 45),
    quarteirao(2, 'Rua do Poço', 318, 0, 162, 135, 435, 69),
    quarteirao(3, 'Cortiço', 0, 135, 162, 135, 39, 189),
    quarteirao(4, 'Praça da Feira', 162, 135, 156, 135, 189, 189),
    quarteirao(5, 'Travessa Norte', 318, 135, 162, 135, 435, 189),
  ],
  lamps: [
    poste(0, 48, 116), poste(0, 153, 30), poste(0, 126, 124), poste(0, 66, 9),
    poste(1, 171, 63), poste(1, 243, 116), poste(1, 309, 30), poste(1, 222, 9),
    poste(2, 327, 99), poste(2, 390, 124), poste(2, 471, 42), poste(2, 402, 9),
    poste(3, 33, 146), poste(3, 120, 146), poste(3, 153, 225), poste(3, 72, 261),
    poste(4, 228, 146), poste(4, 171, 210), poste(4, 309, 246), poste(4, 240, 225),
    poste(5, 357, 146), poste(5, 444, 146), poste(5, 327, 222), poste(5, 396, 261),
  ],
  civilians: [
    civis('morador', 4, 9, 8, 8, 11),
    civis('morador', 4, 37, 8, 4, 10),
    civis('morador', 4, 61, 10, 7, 9),
    civis('morador', 4, 9, 31, 10, 4),
    civis('morador', 4, 56, 33, 10, 3),
    civis('feirante', 6, 34, 30, 12, 7),
    civis('feirante', 2, 11, 20, 8, 5),
    civis('feirante', 2, 36, 20, 8, 5),
    civis('entregador', 3, 14, 20, 50, 5),
    civis('entregador', 3, 25, 2, 4, 40),
    civis('entregador', 3, 51, 2, 4, 40),
    civis('enfermeiro', 2, 37, 8, 4, 10),
    civis('enfermeiro', 1, 34, 30, 12, 7),
    civis('seguranca', 2, 9, 31, 10, 4),
    civis('seguranca', 2, 56, 33, 10, 3),
    civis('pregador', 2, 34, 30, 12, 7),
    civis('pregador', 1, 9, 8, 8, 11),
    civis('guarda', 1, 2, 7, 13, 3),
    civis('guarda', 1, 44, 17, 7, 2),
    civis('guarda', 2, 64, 2, 3, 16),
    civis('guarda', 1, 2, 31, 7, 3),
    civis('guarda', 1, 64, 33, 2, 10),
  ],
  guards: [
    ronda([15, 135], [165, 135], [165, 261], [15, 261]),
    ronda([315, 117], [315, 9], [171, 9], [171, 123]),
    ronda([465, 261], [465, 135], [324, 135], [324, 261]),
  ],
  technicianSpawn: { x: 471, y: 141 },
  // Patrulhas graduais: a primeira missão tem espaço para a horda começar.
  guardAim: 1.65,
  guardReload: 4.2,
  guardAlerts: [0, 0.25, 0.5],
  missions: [{ id: 'chefe' }, { id: 'vigias', n: 1 }, { id: 'relogio', n: 75 }],
  doses: 3,
  cuts: 0,
  noBlackout: true,
  cutSeconds: 10,
  refundEvery: 12,
  stars: [24, 42, 52],
};
