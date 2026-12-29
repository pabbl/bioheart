// Auditoria comparativa: mesmas seeds e bot; usam o teto do catálogo, não constantes antigas.
import { LEVELS } from '../src/levels/index.js';
import { UPGRADES } from '../src/persist/save.js';
import { playMatch, summarize } from '../tests/bots.js';
const count = Math.max(1,Math.min(20,Number(process.argv[2] || 8)));
const seeds = Array.from({length:count}, (_,i)=>[101,102,105,108,112,301,304,308,109,305,306,307,309,110,111,113,114,115,116,117][i]);
const max=Object.fromEntries(UPGRADES.map(up=>[up.id,up.cost.length]));
console.log(JSON.stringify({seeds,max,bot:'criterio',everyTicks:90,scope:'bot sintético, sem especial e sem representar jogadores reais'}));
let failed = 0;
for(const level of LEVELS) {
  for(const [name,upgrades] of [['sem melhorias',{}],['teto permanente',max]]) {
    const s=summarize(seeds.map(seed=>playMatch(level,'criterio',seed,{every:90,upgrades})));
    console.log(JSON.stringify({level:level.id,profile:name,...s}));
    failed += s.unfinished + Number(s.seconds.max > 180);
  }
}
process.exitCode=failed?1:0;
