// Rótulos curtos para quem está em campo. Os nomes gerados pela simulação nunca são exibidos.
import { CIVIL } from '../sim/config.js';
import { t } from './i18n.js';

const originalTypes = Object.fromEntries(Object.entries(CIVIL).map(([civil, data]) => [data.becomes, civil]));

export const inspectable = (actor) => actor.role === 'civil' || actor.role === 'zombie';
export const civilKind = (actor) => t(`type.${originalTypes[actor?.type] ?? actor?.type ?? 'civil'}`);
export const personKind = (actor) => t(`type.${actor?.type ?? 'civil'}`);
export const personStatus = (actor) => t(actor?.role === 'zombie' ? 'person.infected' : actor?.mode === 'incubating' ? 'person.incubating' : 'person.civil');
export const personTag = (actor) => actor && inspectable(actor)
  ? { actorId: actor.id, title: personKind(actor), sub: personStatus(actor) }
  : null;
