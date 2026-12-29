// Pesadelo: a mesma cidade, com a contenção avisada. Deriva da fase para nunca sair de sincronia com ela.
const HARDER = ['vigia', 'choque', 'atirador', 'choque'];

export function nightmareOf(level) {
  const guards = level.guards.map((guard, i) => ({ ...guard, type: guard.type ?? HARDER[i % HARDER.length] }));
  const alerts = level.guardAlerts ?? guards.map(() => 0);
  return {
    ...level,
    nightmare: true,
    alertRate: 1.4,
    aimMul: 0.65,
    stars: [Math.round(level.stars[0] * 1.2), ...level.stars.slice(1)],
    guards: [...guards, { path: [...level.guards[0].path].reverse(), type: 'choque' }],
    guardAlerts: [...alerts.map((at) => at * 0.6), 0.5],
  };
}

/** Chave do recorde no save: cada modo guarda o seu. */
export const recordId = (level) => (level.nightmare ? `${level.id}:pesadelo` : level.id);
