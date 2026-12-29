import { recordId } from '../levels/pesadelo.js';

// Fases da campanha como aparecem na tela Fases. Uma vitória abre a próxima; vencida nunca fecha.

/**
 * @param {import('../contrato.js').LevelDef[]} levels
 * @param {import('../contrato.js').SaveData['best']} best
 * @returns {{level:import('../contrato.js').LevelDef, state:'vencida'|'atual'|'fechada', record:number, missions:string[]}[]}
 */
export function campaignStages(levels, best) {
  const entry = (level) => (Object.hasOwn(best, recordId(level)) ? best[recordId(level)] : null);
  const won = (level) => entry(level)?.stars > 0;
  const current = levels.find((level) => !won(level));
  return levels.map((level) => ({
    level,
    state: won(level) ? 'vencida' : level === current ? 'atual' : 'fechada',
    record: entry(level)?.converted ?? 0,
    missions: entry(level)?.missions ?? [],
  }));
}

/** O Pesadelo abre com a campanha vencida. */
export const nightmareOpen = (levels, best) => campaignStages(levels, best).every(({ state }) => state === 'vencida');
