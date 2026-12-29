// Chefes chegam como um dos civis da fase, não acrescentam vítimas, doses nem prêmio.
import { blocked } from './geometry.js';

export function reserveBoss(state) {
  const boss = state.level.boss;
  if (!boss) return;
  const at = state.actors.findIndex(actor => actor.role === 'civil' && actor.type === boss.type);
  const {x,y} = boss.spawn;
  if (at < 0 || !Number.isFinite(x) || !Number.isFinite(y) || blocked(state.level,x,y))
    throw new Error(`Fase ${state.level.id}: chefe sem civil ou ponto válido`);
  const [actor] = state.actors.splice(at, 1);
  Object.assign(actor,{ bossId:boss.id,x,y,homeX:x,homeY:y,fromX:x,fromY:y });
  state.waitingBoss = actor;
}

export function deployBoss(state, events) {
  const actor = state.waitingBoss;
  if (!actor || state.bossArrived) return;
  const boss = state.level.boss;
  // A metade da meta também provoca a chegada: uma cadeia veloz não pula o chefe.
  if (state.alert < boss.alert && state.converted < Math.ceil(state.level.stars[0] / 2)) return;
  state.waitingBoss = null;
  state.bossArrived = true;
  state.actors.push(actor);
  events.push({ type:'boss-arrival', bossId:boss.id, actorId:actor.id, x:actor.x, y:actor.y, levelId:state.level.id });
}
