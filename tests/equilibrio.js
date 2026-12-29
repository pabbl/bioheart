// Mede as taxas dos jogadores automáticos. Uso: node tests/equilibrio.js [partidas] [primeira-seed]
import { LEVELS } from '../src/levels/index.js';
import { UPGRADES } from '../src/persist/save.js';
import { BOTS, playMatch, summarize } from './bots.js';

const games = Number(process.argv[2] ?? 200);
const first = Number(process.argv[3] ?? 1);
const full = Object.fromEntries(UPGRADES.map(({id,cost}) => [id,cost.length]));
const pct = (x) => `${Math.round(x * 100)}%`.padStart(4);

for (const level of LEVELS) {
  console.log(`${level.name}: ${games} partidas por linha, seeds ${first}..${first + games - 1}`);
  console.log('jogador              reação  vitória  2 estr.  3 estr.  convertidos p10/50/90  duração s p10/50/90 (máx)  não terminou');
  const rows = [
    ...Object.keys(BOTS).map((bot) => ({ bot })),
    { bot: 'criterio', every: 90 },
    { bot: 'criterio', every: 180 },
    { bot: 'semCorte', upgrades: full, label: 'semCorte+melhorias' },
    { bot: 'criterio', upgrades: full, label: 'criterio+melhorias' },
  ];
  for (const { bot, every = 30, upgrades, label = bot } of rows) {
    const s = summarize(Array.from({ length: games }, (_, i) => playMatch(level, bot, first + i, { every, upgrades })));
    const c = s.converted;
    const d = s.seconds;
    console.log(
      `${label.padEnd(20)} ${(every / 60).toFixed(1).padStart(5)}s   ${pct(s.winRate)}     ${pct(s.stars2)}     ${pct(s.stars3)}` +
        `     ${String(c.p10).padStart(3)}/${String(c.p50).padStart(2)}/${String(c.p90).padStart(2)}` +
        `            ${d.p10.toFixed(0).padStart(3)}/${d.p50.toFixed(0).padStart(3)}/${d.p90.toFixed(0).padStart(3)} (${d.max.toFixed(0)})` +
        `           ${s.unfinished}`,
    );
  }
}
