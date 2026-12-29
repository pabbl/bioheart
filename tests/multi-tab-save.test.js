import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import * as persist from '../src/persist/save.js';
import { missionStatus, missionsDone } from '../src/sim/missoes.js';
import { recordId } from '../src/levels/pesadelo.js';
import { nightmareOpen } from '../src/ui/stages.js';

const { SAVE_KEY, defaultSave, loadSave, readSave, withSaveLock, transactResult, transactResetCampaign,
  transactSetting, transactUpgrade, transactSpecial } = persist;

function sharedStorage(initial) {
  const map = new Map([[SAVE_KEY, JSON.stringify(initial)]]);
  const writes = [];
  return {
    getItem: key => map.get(key) ?? null,
    setItem(key, value) { map.set(key, value); writes.push([key, JSON.parse(value)]); },
    writes,
  };
}

// Uma fila controlada imita a exclusão por origem e permite ordenar duas abas sem usar navegador.
function lockQueue() {
  const jobs = [];
  const names = [];
  return {
    jobs, names,
    request(name, run) {
      names.push(name);
      return new Promise((resolve, reject) => jobs.push(() => {
        try { resolve(run()); } catch (err) { reject(err); }
      }));
    },
    drain() { while (jobs.length) jobs.shift()(); },
  };
}

// Executa os controladores reais em duas instâncias isoladas, com DOM/áudio mínimos.
// Não são implementações alternativas: o teste importa o save e lê o corpo dos controladores.
const main = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
const block = (from, to) => {
  const a = main.indexOf(from), b = main.indexOf(to, a);
  assert(a >= 0 && b > a, 'controller interval');
  return main.slice(a, b);
};
const controller = [
  block('const refresh = ()', 'let scene ='),
  block('function changeSetting(', 'function applySettings('),
  block('function syncCampaignAfterReset(', 'function prepareMatch('),
  block('function toMenu(', 'function pause('),
  block('function commitResult(', 'function setLanguage('),
  block('function requestNewCampaign(', 'const ACTIONS ='),
].join('\n');

const LEVELS = ['feira', 'porto', 'rio', 'paris', 'berlim'].map(id => ({ id }));
const result = { status: 'won', stars: 1, converted: 30, money: 60 };
const initial = () => ({
  ...defaultSave(), money: 500, upgrades: { ...defaultSave().upgrades, dose: 2 },
  best: { feira: { stars: 2, converted: 36 } },
  specials: { unlocked: ['touro'], equipped: 'touro' },
  settings: { sound: false, motion: false, musicVolume: 42, effectsVolume: 26 },
});

function tab(storage, locks, mode = 'configuracoes') {
  const save = loadSave(storage);
  const ctx = {
    ...persist, missionStatus, missionsDone, recordId, nightmareOpen, positionOf: entry => LEVELS.findIndex(({ id }) => id === entry.id),
    storage, navigator: { locks }, save, campaignGeneration: save.campaignGeneration, resetPending: false,
    LEVELS, level: LEVELS[1], replaying: false, app: { mode, back: 'menu', game: null, screenEpoch: 1, gained: 0, matchGeneration: save.campaignGeneration, resultCommit: null },
    confirmCalls: 0, confirm: true, settingsUpdates: 0, renderedResults: [], notices: [],
    t: key => key, $: () => ({}), change: fn => fn(),
    synth: { unlock() {}, play() {} },
  };
  ctx.window = { confirm() { ctx.confirmCalls++; return ctx.confirm; } };
  ctx.applySettings = () => { ctx.settingsUpdates++; };
  ctx.say = value => ctx.notices.push(value);
  ctx.enter = mode => { ctx.app.mode = mode; ctx.app.screenEpoch++; };
  ctx.screens = { menu() {}, result(data) { ctx.renderedResults.push(data); } };
  ctx.updateCampaign = () => {};
  ctx.unfinished = () => LEVELS.find(entry => !(ctx.save.best[entry.id]?.stars > 0));
  ctx.changeCampaignLevel = next => { ctx.level = next; };
  ctx.newDemo = () => ({});
  ctx.nextCampaignLevel = game => LEVELS[LEVELS.indexOf(game?.level ?? ctx.app.game?.level) + 1];
  vm.createContext(ctx);
  vm.runInContext(controller, ctx);
  return ctx;
}
function oldGame(ctx) {
  ctx.app.mode = 'jogando';
  ctx.app.game = { ...result, level: LEVELS[1], totalCivilians: 53, alert: .5 };
}

test('save v1-v3 sem geração migra para zero, reset incrementa e recarrega sem mudar preferências', () => {
  for (const version of [1, 2, 3]) {
    const storage = sharedStorage({ version, [version === 1 ? 'samples' : 'money']: 100, settings: { sound: false } });
    assert.equal(loadSave(storage).campaignGeneration, 0);
    const reset = transactResetCampaign(storage, loadSave(storage));
    assert.equal(reset.ok, true);
    assert.equal(loadSave(storage).campaignGeneration, 1);
    assert.equal(loadSave(storage).settings.sound, false);
    transactResetCampaign(storage, loadSave(storage));
    assert.equal(loadSave(storage).campaignGeneration, 2);
  }
  assert.equal(readSave({ getItem() { throw Error('block'); } }), null);
});

test('reset antes da recompensa antiga: fila real dos controladores recusa crédito, volta à primeira fase', () => {
  const storage = sharedStorage(initial()), locks = lockQueue();
  const a = tab(storage, locks), b = tab(storage, locks);
  oldGame(a);
  b.requestNewCampaign();
  b.requestNewCampaign(); // botão clicado duas vezes enquanto o lock aguarda
  a.commitResult();
  a.commitResult();
  assert.equal(b.confirmCalls, 1);
  assert.equal(locks.jobs.length, 2);
  assert.equal(a.app.resultCommit.pending, true);
  locks.drain();
  assert.equal(a.app.resultCommit.pending, false);
  assert.equal(a.app.resultCommit.stale, true);
  assert.equal(a.app.gained, 0);
  assert.equal(storage.writes.length, 1);
  assert.equal(loadSave(storage).money, 0);
  assert.equal(loadSave(storage).campaignGeneration, 1);
  assert.deepEqual(loadSave(storage).best, {});
  a.finishMatch();
  assert.equal(a.app.mode, 'menu');
  assert.equal(a.level.id, 'feira');
  assert.equal(a.renderedResults.length, 0);
  assert.equal(new Set(locks.names).size, 1);
});

test('settings e prêmio de geração atual compartilham fila e preservam reset; cada fim rende uma vez', () => {
  const storage = sharedStorage(initial()), locks = lockQueue();
  const a = tab(storage, locks), b = tab(storage, locks);
  b.requestNewCampaign();
  a.changeSetting('musicVolume', () => 19);
  locks.drain();
  assert.equal(loadSave(storage).campaignGeneration, 1);
  assert.equal(loadSave(storage).money, 0);
  assert.deepEqual(loadSave(storage).best, {});
  assert.deepEqual(loadSave(storage).settings, { ...initial().settings, musicVolume: 19 });
  const c = tab(storage, locks);
  oldGame(c);
  c.app.game.level = LEVELS[0];
  c.commitResult(); c.commitResult();
  a.changeSetting('motion', value => !value);
  assert.equal(locks.jobs.length, 2);
  locks.drain();
  const final = loadSave(storage);
  assert.equal(final.money, 80);
  assert.equal(final.campaignGeneration, 1);
  assert.equal(final.best.feira.stars, 1);
  assert.equal(final.settings.motion, true);
  assert.equal(final.settings.musicVolume, 19);
  assert.equal(c.app.gained, 80);
  c.finishMatch();
  assert.equal(c.renderedResults[0].saved, true);
  assert.equal(c.renderedResults[0].gained, 80);
  assert.equal(storage.writes.length, 4);
  assert.equal(new Set(locks.names).size, 1);
});

test('reset cancelado por saída/reentrada; prêmio confirmado ainda grava, mas callback velho não altera nova partida', () => {
  const storage = sharedStorage(initial()), locks = lockQueue();
  const a = tab(storage, locks), b = tab(storage, locks);
  b.requestNewCampaign();
  b.enter('menu'); b.enter('configuracoes');
  locks.drain();
  assert.equal(storage.writes.length, 0);
  assert.equal(loadSave(storage).campaignGeneration, 0);
  oldGame(a);
  a.commitResult();
  a.app.game = { status: 'playing', level: LEVELS[1] };
  a.app.gained = 0; a.app.resultCommit = null;
  locks.drain();
  assert.equal(loadSave(storage).money, 580);
  assert.equal(a.app.gained, 0);
  assert.equal(a.app.resultCommit, null);
});

test('compras, ajustes, reset e resultados serializados no mesmo lock também no meio de uma fila', () => {
  const storage = sharedStorage(initial()), locks = lockQueue();
  const a = tab(storage, locks), b = tab(storage, locks);
  withSaveLock(locks, () => transactUpgrade(storage, loadSave(storage), 'olfato'), assert.fail);
  withSaveLock(locks, () => transactSpecial(storage, loadSave(storage), 'buy', 'sino'), assert.fail);
  b.requestNewCampaign();
  a.changeSetting('sound', value => !value);
  locks.drain();
  const final = loadSave(storage);
  assert.equal(final.campaignGeneration, 1);
  assert.equal(final.money, 0);
  assert.equal(final.upgrades.olfato, 0);
  assert.deepEqual(final.specials, { unlocked: [], equipped: null });
  assert.equal(final.settings.sound, true);
  assert.equal(locks.names.length, 4);
  assert.equal(new Set(locks.names).size, 1);
});

test('sem Web Locks, leitura imediata ainda impede geração velha determinística; falha de escrita não restaura progresso', () => {
  const storage = sharedStorage(initial());
  const a = tab(storage), b = tab(storage);
  oldGame(a);
  b.requestNewCampaign();
  a.changeSetting('effectsVolume', () => 9);
  a.commitResult();
  assert.equal(a.app.resultCommit.stale, true);
  assert.equal(loadSave(storage).money, 0);
  assert.equal(loadSave(storage).campaignGeneration, 1);
  assert.equal(loadSave(storage).settings.effectsVolume, 9);
  const before = loadSave(storage);
  assert.equal(transactResult(storage, before, 0, 'porto', result).reason, 'stale');
  const failed = { getItem: key => storage.getItem(key), setItem() { throw Error('quota'); } };
  assert.equal(transactResult(failed, before, 1, 'feira', result).ok, false);
  assert.equal(transactSetting(failed, before, 'musicVolume', 66).ok, false);
  assert.deepEqual(loadSave(storage), before);
});
