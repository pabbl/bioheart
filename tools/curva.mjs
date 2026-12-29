// Curva de dificuldade de uma fase. Uso: node tools/curva.mjs [fase] [seeds] [pesadelo|normal] [perfis,...]
import { LEVELS } from '../src/levels/index.js';
import { nightmareOf } from '../src/levels/pesadelo.js';
import { UPGRADES } from '../src/persist/save.js';
import { missionStatus } from '../src/sim/missoes.js';
import { createGame, step, TICK_RATE } from '../src/sim/index.js';
import { BOTS } from '../tests/bots.js';

const [id, seeds = 20, mode, only] = process.argv.slice(2);
const max = Object.fromEntries(UPGRADES.map((u) => [u.id, u.cost.length]));
const profiles = [['estreante', 'estreante', {}, 150], ['criterio', 'criterio', {}, 90], ['estreanteMax', 'estreante', max, 150], ['criterioMax', 'criterio', max, 90]];
for (const base of LEVELS) {
  if (id && id !== 'todas' && base.id !== id) continue;
  const level = mode === 'pesadelo' ? nightmareOf(base) : base;
  for (const [name, bot, upgrades, every] of profiles) {
    if (only && !only.split(',').includes(name)) continue;
    let wins = 0, converted = 0, turned = 0, boss = 0, seconds = 0, money = 0;
    const missions = level.missions.map(() => 0);
    for (let seed = 501; seed < 501 + Number(seeds); seed++) {
      const s = createGame(level, upgrades, seed);
      const play = BOTS[bot]();
      while (s.status === 'playing') step(s, s.tick % every === 1 ? play(s) : []);
      wins += s.status === 'won';
      if (s.status === 'won') missionStatus(s).forEach((m, i) => { missions[i] += m.done; });
      converted += s.converted; turned += s.stats.guards; boss += s.stats.boss; seconds += s.tick / TICK_RATE; money += s.money;
    }
    const avg = (n) => (n / seeds).toFixed(1).padStart(5);
    console.log(`${level.id.padEnd(7)}${name.padEnd(13)} vitórias ${String(wins).padStart(2)}/${seeds}  casos${avg(converted)}  vigias${avg(turned)}  chefe${avg(boss)}  s${avg(seconds)}  R$${avg(money)}  missões ${missions.join('/')}`);
  }
}
