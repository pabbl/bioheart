// Fases da campanha como aparecem na tela Fases. Uma vitória abre a próxima; vencida nunca fecha.

/**
 * @param {import('../contrato.js').LevelDef[]} levels
 * @param {import('../contrato.js').SaveData['best']} best
 * @returns {{level:import('../contrato.js').LevelDef, state:'vencida'|'atual'|'fechada', record:number}[]}
 */
export function campaignStages(levels, best) {
  const won = (level) => Object.hasOwn(best, level.id) && best[level.id].stars > 0;
  const current = levels.find((level) => !won(level));
  return levels.map((level) => ({
    level,
    state: won(level) ? 'vencida' : level === current ? 'atual' : 'fechada',
    record: Object.hasOwn(best, level.id) ? best[level.id].converted : 0,
  }));
}
