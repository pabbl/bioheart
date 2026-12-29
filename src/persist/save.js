// Progresso local. O storage é a fronteira: tudo que sai dele é conferido aqui.

import { SPECIALS } from '../sim/catalogo.js';
import { MISSION_IDS, MISSION_REWARD } from '../sim/missoes.js';

export const SAVE_KEY = 'breu.save';
const SAVE_LOCK = 'bioheart.specials'; // nome antigo, compartilhado com todas as escritas

/** @type {{id:keyof import('../contrato.js').Upgrades,name:string,text:string,cost:[number,number]}[]} */
export const UPGRADES = [
  { id: 'fuse', name: 'Mordida firme', text: 'Aumenta o alcance da mordida em 0,5 px por nível.', cost: [36, 84] },
  { id: 'strain', name: 'Cepa persistente', text: 'Os infectados duram 12% mais por nível.', cost: [38, 90] },
  { id: 'longdark', name: 'Perseguição', text: 'Os infectados andam 5% mais rápido por nível.', cost: [40, 100] },
  { id: 'dose', name: 'Dose extra', text: 'Mais 1 dose por partida a cada nível.', cost: [60, 145] },
  { id: 'rastroDenso', name: 'Rastro denso', text: 'O raio do Rastro aumenta 1 px por nível, até o mesmo limite da mutação.', cost: [42, 95] },
  { id: 'olfato', name: 'Olfato predatório', text: 'A distância de corrida em perseguição aumenta 6 px por nível, até o mesmo limite da mutação.', cost: [45, 105] },
  { id: 'presa', name: 'Presa de aço', text: 'Vigias, choque e atiradores caem com 1 mordida a menos por nível.', cost: [55, 130] },
  { id: 'saque', name: 'Saque', text: 'Cada pessoa transformada larga R$ 1 a mais por nível.', cost: [50, 125] },
];

/** @returns {import('../contrato.js').SaveData} */
export function defaultSave() {
  return {
    version: 3,
    campaignGeneration: 0,
    money: 0,
    upgrades: { fuse: 0, strain: 0, longdark: 0, dose: 0, rastroDenso: 0, olfato: 0, presa: 0, saque: 0 },
    best: {},
    settings: { sound: true, motion: true, musicVolume: 70, effectsVolume: 80 },
    specials: { unlocked: [], equipped: null },
  };
}

const isObject = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);
const specialIds = new Set(SPECIALS.map(special => special.id));

function validSpecials(raw) {
  const unlocked = Array.isArray(raw?.unlocked) ? [...new Set(raw.unlocked.filter(id => specialIds.has(id)))] : [];
  return { unlocked, equipped: unlocked.includes(raw?.equipped) ? raw.equipped : null };
}

/** Percentual inteiro: 0 é válido; dados inválidos mantêm o padrão. */
export function normalizeVolume(value, fallback) {
  return Number.isFinite(value) ? Math.max(0, Math.min(100, Math.round(value))) : fallback;
}

const count = (value, max = Number.MAX_SAFE_INTEGER) => (Number.isInteger(value) && value > 0 ? Math.min(value, max) : 0);

/** `missions` só aparece quando há alguma cumprida: saves antigos continuam idênticos. */
function validRecord({ stars, converted, missions }) {
  const done = Array.isArray(missions) ? MISSION_IDS.filter((id) => missions.includes(id)) : [];
  return { stars: count(stars, 3), converted: count(converted), ...(done.length ? { missions: done } : {}) };
}

/** null distingue uma leitura bloqueada de um save novo/corrompido. */
export function readSave(storage) {
  let value, raw;
  try {
    value = storage.getItem(SAVE_KEY);
  } catch {
    return null;
  }
  try { raw = JSON.parse(value); } catch { return defaultSave(); }
  const save = defaultSave();
  if (!isObject(raw) || ![1, 2, save.version].includes(raw.version)) return save;

  save.campaignGeneration = raw.version === save.version ? count(raw.campaignGeneration) : 0;
  save.money = count(raw.version === 1 ? raw.samples : raw.money);
  for (const { id, cost } of UPGRADES) save.upgrades[id] = count(raw.upgrades?.[id], cost.length);
  if (isObject(raw.best)) {
    save.best = Object.fromEntries(
      Object.entries(raw.best)
        .filter(([, record]) => isObject(record))
        .map(([id, record]) => [id, validRecord(record)]),
    );
  }
  if (raw.version === save.version) save.specials = validSpecials(raw.specials);
  for (const key of ['sound', 'motion']) {
    if (typeof raw.settings?.[key] === 'boolean') save.settings[key] = raw.settings[key];
  }
  for (const key of ['musicVolume', 'effectsVolume']) {
    save.settings[key] = normalizeVolume(raw.settings?.[key], save.settings[key]);
  }
  return save;
}

/** Ausente, ilegível ou de versão desconhecida vira save novo; campo estragado volta ao padrão. */
export function loadSave(storage) {
  return readSave(storage) ?? defaultSave();
}

/** Serializa a leitura e a escrita no mesmo bloqueio por origem. Sem Web Locks, melhor esforço. */
export function withSaveLock(locks, run, refuse) {
  if (locks?.request) return locks.request(SAVE_LOCK, run).catch(refuse);
  return run();
}

/** @returns {boolean} false se o storage recusar (cheio, bloqueado, ausente) */
export function writeSave(storage, data) {
  try {
    storage.setItem(SAVE_KEY, JSON.stringify(data));
    return true;
  } catch {
    return false;
  }
}

/**
 * Prêmio: 1 a cada 3 conversões, 4 por estrela, 6 por estrela inédita e 15 por missão inédita na fase.
 * No Pesadelo a parte da partida (sem as missões) vale 50% a mais. Vencer com o chefe convertido libera o recruta.
 * @returns {{data: import('../contrato.js').SaveData, gained: number, recruit?: string}}
 */
export function applyResult(data, levelId, { status, stars, converted, money, missions = [], recruit = null, nightmare = false }) {
  if (status !== 'won' && status !== 'lost') return { data, gained: 0 };
  const best = Object.hasOwn(data.best, levelId) ? data.best[levelId] : { stars: 0, converted: 0 };
  const fresh = missions.filter((id) => !best.missions?.includes(id));
  const base = count(money) + Math.floor(converted / 3) + 4 * stars + 6 * Math.max(0, stars - best.stars);
  const gained = Math.round(base * (nightmare ? 1.5 : 1)) + MISSION_REWARD * fresh.length;
  const record = validRecord({ stars: Math.max(best.stars, stars), converted: Math.max(best.converted, converted),
    missions: [...(best.missions ?? []), ...fresh] });
  const owned = validSpecials(data.specials);
  const joins = status === 'won' && SPECIALS.some((s) => s.boss && s.id === recruit) && !owned.unlocked.includes(recruit);
  return {
    data: { ...data, money: Math.min(Number.MAX_SAFE_INTEGER, data.money + gained), best: { ...data.best, [levelId]: record },
      ...(joins ? { specials: { ...owned, unlocked: [...owned.unlocked, recruit] } } : {}) },
    gained,
    ...(joins ? { recruit } : {}),
  };
}

/** Uma partida de geração anterior nunca credita o novo save. Leitura atual sob o mesmo lock. */
export function transactResult(storage, data, generation, levelId, result) {
  if (data.campaignGeneration !== generation) return { ok: false, reason: 'stale', data, gained: 0 };
  if (result.status !== 'won' && result.status !== 'lost') return { ok: false, reason: 'invalid', data, gained: 0 };
  const award = applyResult(data, levelId, result);
  // Mesmo sem armazenamento, mostra o prêmio desta sessão, mas não o restaura sobre um save de outra aba.
  return writeSave(storage, award.data) ? { ok: true, ...award } : { ok: false, reason: 'storage', ...award };
}

/** Atualiza apenas a preferência solicitada sobre o save atual. */
export function transactSetting(storage, data, key, value) {
  if (!Object.hasOwn(data.settings, key)) return { ok: false, data };
  const next = { ...data, settings: { ...data.settings,
    [key]: typeof data.settings[key] === 'boolean' ? !!value : normalizeVolume(value, data.settings[key]) } };
  return { ok: writeSave(storage, next), data: next };
}

/** @returns {import('../contrato.js').SaveData|null} null se não existe, está no máximo ou falta dinheiro */
export function buyUpgrade(data, id) {
  const upgrade = UPGRADES.find((u) => u.id === id);
  if (!upgrade) return null;
  const level = data.upgrades?.[id] ?? 0;
  if (!Number.isInteger(level) || level < 0 || level >= upgrade.cost.length || !Number.isSafeInteger(data.money)) return null;
  const price = upgrade.cost[level];
  if (data.money < price) return null;
  return { ...data, money: data.money - price, upgrades: { ...data.upgrades, [id]: level + 1 } };
}

export function transactUpgrade(storage, data, id) {
  const next = buyUpgrade(data, id);
  if (!next) return { ok: false, reason: 'invalid', data };
  return writeSave(storage, next) ? { ok: true, data: next } : { ok: false, reason: 'storage', data };
}

/** Compra permanente, uma única vez. Uma compra não muda automaticamente a criatura equipada. */
export function buySpecial(data, id) {
  const special = SPECIALS.find(entry => entry.id === id);
  const owned = validSpecials(data.specials);
  if (!special || special.boss || owned.unlocked.includes(id)
      || !Number.isSafeInteger(data.money) || data.money < special.cost) return null;
  return { ...data, version: 3, money: data.money - special.cost,
    specials: { ...owned, unlocked: [...owned.unlocked, id] } };
}

/** null significa dose padrão. Só equipar criaturas já compradas; equipar não cobra saldo. */
export function equipSpecial(data, id) {
  const owned = validSpecials(data.specials);
  if ((id !== null && !owned.unlocked.includes(id)) || id === owned.equipped) return null;
  return { ...data, version: 3, specials: { ...owned, equipped: id } };
}

/** Saldo, desbloqueios e item equipado são uma única escrita. Se falhar, mantém a entrada. */
export function transactSpecial(storage, data, operation, id) {
  const next = operation === 'buy' ? buySpecial(data, id)
    : operation === 'equip' ? equipSpecial(data, id) : null;
  if (!next) return { ok: false, reason: 'invalid', data };
  return writeSave(storage, next)
    ? { ok: true, data: next }
    : { ok: false, reason: 'storage', data };
}

/** Nova campanha explícita: apenas o save de progresso é substituído, configurações ficam. */
export function transactResetCampaign(storage, data) {
  const next = defaultSave();
  next.campaignGeneration = (data.campaignGeneration ?? 0) >= Number.MAX_SAFE_INTEGER ? 0 : (data.campaignGeneration ?? 0) + 1;
  next.settings = { ...next.settings, ...data.settings };
  return writeSave(storage, next)
    ? { ok: true, data: next }
    : { ok: false, reason: 'storage', data };
}
