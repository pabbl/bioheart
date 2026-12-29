// Todos os números de ajuste da simulação. Distâncias em pixels do mundo, tempos em segundos,
// velocidades em pixels por segundo. Balanceamento se mede com `node tests/equilibrio.js`.

export const TICK_RATE = 60;
/** Célula da grade de navegação. Obstáculos das fases são alinhados a ela. */
export const CELL = 6;
/** Meio lado da caixa de colisão de qualquer ator (centro nos pés). Precisa ser < CELL/2. */
export const RADIUS = 2.5;

export const seconds = (s) => Math.round(s * TICK_RATE);

export const CIVIL = {
  morador: { becomes: 'arrastado', walk: 9, flee: 24, reaction: 0.55, roam: 30, reach: 46 },
  entregador: { becomes: 'disparado', walk: 22, flee: 34, reaction: 0.4, roam: 130, reach: 96 },
  feirante: { becomes: 'estufado', walk: 6, flee: 21, reaction: 1.3, roam: 9, reach: 36 },
  enfermeiro: { becomes: 'cuspidor', walk: 10, flee: 23, reaction: 0.75, roam: 24, reach: 42, heal: 16 },
  seguranca: { becomes: 'brutamontes', walk: 9, flee: 18, reaction: 0.9, roam: 20, reach: 34 },
  pregador: { becomes: 'chamador', walk: 5, flee: 18, reaction: 1.25, roam: 8, reach: 28, draw: 40 },
  guarda: { becomes: 'berrante', walk: 10, flee: 24, reaction: 0.55, roam: 42, reach: 52 },
};

export const ZOMBIE = {
  cuspidor: { speed: 13, life: 22, spit: 17 },
  brutamontes: { speed: 8, life: 48 },
  chamador: { speed: 12, life: 26, draw: 38 },
  arrastado: { speed: 11, life: 30 },
  disparado: { speed: 28, life: 14 },
  estufado: { speed: 12, life: 22, burst: 28 },
  berrante: { speed: 14, life: 24, scream: 34, stun: 1.6, screamEvery: 5 },
  blindado: { speed: 10, life: 26, armor: 1 },
};

export const RULES = {
  // Fadiga corporal em qualquer iluminação. Apagões afetam o campo de visão, não a horda.
  fatigue: 2.45,
  incubation: 2,
  doseIncubation: 0.6,
  contact: 6,
  abilityBurst: 30,
  trailRadius: 7,
  trailRange: 20,
  trailSeconds: 5,
  dropValue: 2,
  dropSeconds: 8,
  sightLit: 58,
  streetSight: 34, // em mapas sem apagão, os civis precisam perceber a horda mais perto
  sightDark: 14,
  /** Alcance em que o infectado parte para cima com velocidade total. Além dele, anda devagar. */
  sense: 80,
  prowl: 0.65,
  flee: 2.2,
  whistleRadius: 52,
  whistleEvery: 6,
};

/** Base dos defensores armados. Não confundir com o civil 'guarda'. */
export const GUARD = {
  speed: 11,
  rangeLit: 70,
  rangeDark: 36,
  /** cosseno da meia abertura da lanterna (36 graus) */
  cone: Math.cos(Math.PI / 5),
  aim: 0.7,
  reload: 2.8,
};

/**
 * Tipos de defensor. `bites` é quantas mordidas ele aguenta; `pellets`, quantos zumbis juntos um tiro leva.
 * Sem `aim`/`reload`, vale o ritmo da fase.
 */
export const DEFENDER = {
  vigia: { speed: GUARD.speed, range: GUARD.rangeLit, bites: 2, pellets: 1 },
  choque: { speed: 14, range: 38, aim: 1, reload: 2.6, bites: 3, pellets: 3, spread: 12 },
  atirador: { speed: 7, range: 125, aim: 2.6, reload: 5.2, bites: 1, pellets: 1 },
};
export const BITTEN = { every: 0.7, stagger: 0.6, incubation: 1.6, value: 8 };

export const TECH = { speed: 22, delay: 2, repair: 2 };

export const UPGRADE_EFFECT = {
  /** vida do infectado por nível de Cepa persistente */
  strain: 0.12,
  /** duração do corte por nível de Apagão longo */
  longdark: 0.25,
  biteRange: 0.5,
  hordeSpeed: 0.05,
  trailRangeBonus: 1,
  senseRangeBonus: 6,
};
