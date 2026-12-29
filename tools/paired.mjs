import { LEVELS } from '../src/levels/index.js';
import { UPGRADES, defaultSave, applyResult } from '../src/persist/save.js';
import { createGame, step, TICK_RATE } from '../src/sim/index.js';
import { BOTS } from '../tests/bots.js';

const max = Object.fromEntries(UPGRADES.map(u => [u.id, u.cost.length]));
// Dosagens rápidas em civis ao acaso. Não examina grupos, ameaças nem saldo.
BOTS.impulso = () => {
  let n;
  return state => {
    const free = state.actors.filter(a => a.role === 'civil' && a.mode !== 'incubating');
    if (!state.doses || !free.length) return [];
    n = (Math.imul(n ?? state.rng, 1664525) + 1013904223) >>> 0;
    return [{type:'dose',actorId:free[n % free.length].id}];
  };
};
const seeds = Array.from({length:20}, (_,i) => i < 12 ? 101+i : 289+i);
const profiles = {
  impulso: ["impulso", {}, 90],
  impulsoMax: ["impulso", max, 90],
  iniciante: ['estreante', {}, 150],
  semPoder: ['criterio', {}, 90],
  estrategia: ['criterio', {}, 90],
  teto: ['criterio', max, 90],
  inicianteMax: ['estreante', max, 150],
};
console.log('mapa\tperfil\tseed\tvenceu\tsegundos\tcasos\tcaixaNovo\tsaldo\tisca\testouro\tpane\trastro\tdosesRestantes');
for (const level of LEVELS) {
  if (process.argv[2] && level.id !== process.argv[2]) continue;
  for (const [profile,[bot, upgrades, every]] of Object.entries(profiles)) {
    if (process.argv[3] === "max" && upgrades !== max) continue;
    if (process.argv[3] === "impulso" && bot !== "impulso") continue;
    for (const seed of seeds) {
      const s = createGame(level, upgrades, seed);
      const play = BOTS[bot]();
      const casts = {isca:0, estouro:0, pane:0, rastro:0};
      while (s.status === 'playing') {
        if (s.tick > 180*TICK_RATE) throw Error('Tempo excedido');
        const commands = s.tick % every === 1 ? play(s) : [];
        const events = step(s, profile === 'semPoder' ? commands.filter(c => c.type !== 'ability') : commands);
        for (const e of events) if (e.type === 'ability') casts[e.id]++;
      }
      console.log([level.id,profile,seed,Number(s.status === 'won'),(s.tick/TICK_RATE).toFixed(2),
        s.converted,applyResult(defaultSave(),level.id,s).gained,s.money,...Object.values(casts),s.doses].join('\t'));
    }
  }
}
