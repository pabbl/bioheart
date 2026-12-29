// Missões: três por fase, conferidas só na vitória. Cada uma paga uma vez por campanha.
export const MISSION_REWARD = 15;

const MISSIONS = {
  chefe: (state) => state.stats.boss,
  vigias: (state, n) => state.stats.guards >= n,
  relogio: (state, n) => state.alert * 100 <= n,
  economia: (state, n) => state.stats.doses <= n,
  semPoderes: (state) => state.stats.abilities === 0,
  semLab: (state) => state.stats.evolutions === 0,
  lotacao: (state, n) => state.converted * 100 >= state.totalCivilians * n,
};
export const MISSION_IDS = Object.keys(MISSIONS);

const met = (state, { id, n }) => MISSIONS[id](state, n);

/** Situação de cada missão agora; antes do fim é só um acompanhamento. */
export const missionStatus = (state) =>
  (state.level.missions ?? []).map((mission) => ({ ...mission, done: met(state, mission) }));

/** Ids cumpridos numa partida vencida. */
export const missionsDone = (state) =>
  state.status === 'won' ? missionStatus(state).filter((m) => m.done).map((m) => m.id) : [];
