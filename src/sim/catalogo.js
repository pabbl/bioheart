export const EVOLUTIONS = [
  { id: 'incubacao', branch: 'contagio', name: 'Incubação curta', text: 'A infecção leva 35% menos tempo para virar.', cost: 10, requires: null },
  { id: 'mordida', branch: 'contagio', name: 'Mordida longa', text: 'O alcance da mordida aumenta em 3 px.', cost: 18, requires: 'incubacao' },
  { id: 'explosao', branch: 'contagio', name: 'Estouro maior', text: 'Amplia o raio de todos os estouros em 35%.', cost: 25, requires: 'mordida' },
  { id: 'rastroDenso', branch: 'contagio', name: 'Rastro denso', text: 'A poça do Rastro ganha 2 px de raio. Continua contagiando só uma vítima.', cost: 12, requires: null },
  { id: 'vida', branch: 'corpo', name: 'Vida longa', text: 'Infectados duram 30% mais.', cost: 20, requires: null },
  { id: 'velocidade', branch: 'corpo', name: 'Passos rápidos', text: 'Infectados andam 25% mais rápido.', cost: 35, requires: 'vida' },
  { id: 'resistencia', branch: 'corpo', name: 'Couraça', text: 'Cada infectado resiste ao primeiro tiro.', cost: 55, requires: 'velocidade' },
  { id: 'olfato', branch: 'corpo', name: 'Olfato predatório', text: 'Os zumbis começam a correr em perseguição de 12 px mais longe.', cost: 16, requires: null },
  { id: 'alerta', branch: 'rua', name: 'Ruído de fundo', text: 'O alerta sobe 15% mais devagar.', cost: 10, requires: null },
  { id: 'apagao', branch: 'rua', name: 'Desorientação', text: 'Os vigias demoram 20% a mais para mirar.', cost: 17, requires: 'alerta' },
  { id: 'tecnico', branch: 'rua', name: 'Recarga', text: 'Tempo de recarga das habilidades 15% menor.', cost: 24, requires: 'apagao' },
];

export const ABILITIES = [
  { id: 'isca', name: 'Sirene', text: 'Chama a horda para o ponto escolhido por 5 s.', cost: 8, cooldownSeconds: 12 },
  { id: 'estouro', name: 'Ruptura', text: 'Sacrifique um zumbi para contagiar civis ao redor.', cost: 12, cooldownSeconds: 14 },
  { id: 'pane', name: 'Frenesi', text: 'Todos os zumbis andam 50% mais rápido por 4 s.', cost: 22, cooldownSeconds: 24 },
  { id: 'rastro', name: 'Rastro', text: 'Deixe uma poça por 5 s perto de um zumbi. Contagia o primeiro civil que passar.', cost: 12, cooldownSeconds: 22 },
];

// Recrutas permanentes: cada um muda apenas a primeira conversão por dose.
// O tipo é um dos já existentes; o que um recruta tem de próprio está escrito no texto dele.
export const SPECIALS = [
  { id: 'touro', type: 'brutamontes', name: 'Touro', text: 'Brutamontes resistente: dura mais, mas é lento.', cost: 150 },
  { id: 'azinhavre', type: 'cuspidor', name: 'Azinhavre', text: 'Cuspidor: infecta à distância.', cost: 180 },
  { id: 'sino', type: 'chamador', name: 'Sino', text: 'Chamador: atrai civis próximos.', cost: 160 },
  // Chefes: não se compram. Vencer a fase com o chefe convertido libera o recruta.
  // `kind` troca números do tipo base só para ele.
  { id: 'fiscal-fantasma', boss: 'feira', type: 'brutamontes', name: 'Fiscal Fantasma', text: 'Brutamontes que aguenta três tiros.', kind: { armor: 3 } },
  { id: 'capitao-cais', boss: 'porto', type: 'berrante', name: 'Capitão do Cais', text: 'Berrante com grito mais largo e mais longo.', kind: { scream: 52, stun: 2.4 } },
  { id: 'magnata', boss: 'rio', type: 'disparado', name: 'O Magnata', text: 'Disparado que dura mais. Cada vítima dele larga R$ 3 a mais.', kind: { life: 24, tip: 3 } },
  { id: 'maestro', boss: 'paris', type: 'chamador', name: 'O Maestro', text: 'Chamador que atrai gente de bem mais longe.', kind: { draw: 58 } },
  { id: 'sentinela', boss: 'berlim', type: 'cuspidor', name: 'A Sentinela', text: 'Cuspidor de longo alcance, que cospe mais vezes.', kind: { spit: 28, spitEvery: 1.3 } },
];
