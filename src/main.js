// Liga tudo: telas (máquina de estados), passo fixo de 60 Hz e a passagem de eventos para som e imagem.
import { createGame, step, sectorAt, TICK_RATE } from './sim/index.js';
import { specialAvailable } from './sim/infection.js';
import { ABILITIES, EVOLUTIONS, SPECIALS } from './sim/catalogo.js';
import { LEVELS } from './levels/index.js';
import { nightmareOf, recordId } from './levels/pesadelo.js';
import { missionStatus, missionsDone } from './sim/missoes.js';
import { loadSave, readSave, withSaveLock, transactResult, transactSetting, transactUpgrade, transactSpecial, transactResetCampaign, UPGRADES, normalizeVolume } from './persist/save.js';
import { createScene } from './render/scene.js';
import { layoutView, clampCenter, clientToWorld, worldToClient } from './render/camera.js';
import { iconURL } from './render/sprites.js';
import { findTarget, commandFor, listTargets, refreshTarget, sameTarget, nearestActor } from './input/target.js';
import { bindPointer } from './input/pointer.js';
import { bindKeyboard } from './input/keyboard.js';
import { createSynth } from './audio/synth.js';
import { installFont } from './ui/fontface.js';
import { createHud } from './ui/hud.js';
import { createPowers, abilityName, evolutionName } from './ui/powers.js';
import { createNews } from './ui/news.js';
import { civilKind, inspectable, personKind, personStatus } from './ui/people.js';
import { coachText } from './ui/coach.js';
import { createScreens } from './ui/screens.js';
import { campaignStages, nightmareOpen } from './ui/stages.js';
import { createTransition } from './ui/transition.js';
import { t, td, applyDom, detectLang, setLang, storeLang, getLang } from './ui/i18n.js';

const STEP = 1000 / TICK_RATE;
const MAX_STEPS = 12; // teto do acumulador: uma aba engasgada não dispara uma avalanche de ticks
const CURSOR_SPEED = 92; // pixels do mundo por segundo
/** Golpe seco: o jogo inteiro para por alguns milissegundos. Desligado com movimento reduzido. */
const HITSTOP = { 'guard-converted': 70, 'boss-converted': 130, ability: 60 };
const NIGHTMARE = LEVELS.map(nightmareOf);
const positionOf = (entry) => LEVELS.findIndex(({ id }) => id === entry.id);

const doc = document;
const $ = (id) => doc.getElementById(id);
const canvas = $('tela');
const screenCtx = canvas.getContext('2d', { alpha: false });
let level = LEVELS[0];
const synth = createSynth();
const reducedQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
const coarse = window.matchMedia('(pointer: coarse)');

// O próprio acesso a localStorage pode lançar (bloqueio de dados do site).
const storage = (() => {
  try {
    return window.localStorage;
  } catch {
    // ler também falha: um null aqui pareceria save novo e apagaria o progresso da sessão
    const blocked = () => { throw new Error('armazenamento bloqueado'); };
    return { getItem: blocked, setItem: blocked };
  }
})();

// o idioma vale antes de desenhar a cidade: as placas pintadas dependem dele
setLang(detectLang(storage, location.search, navigator.language));
applyDom(doc);

const hud = createHud(doc);
const powers = createPowers(doc);
const news = createNews($('manchete'));
const transition = createTransition($('queda'));

let save = loadSave(storage);
const beaten = (entry) => (save.best[recordId(entry)]?.stars ?? 0) > 0;
const unfinished = () => LEVELS.find(entry => !beaten(entry));
// Recordes antigos com uma estrela já representam vitória no contrato da simulação.
level = unfinished() ?? LEVELS[0];
let replaying = !unfinished();
let campaignGeneration = save.campaignGeneration;
let resetPending = false;
// Preferência separada: o mute geral continua silenciando música e efeitos.
const MUSIC_KEY = 'bioheart.music.v1';
let musicEnabled = true;
try { musicEnabled = storage.getItem(MUSIC_KEY) !== 'off'; } catch { /* sessão sem armazenamento */ }
// Dados persistidos são autoritativos. Só usa a memória quando nem a leitura é possível.
const refresh = () => {
  const latest = readSave(storage);
  if (latest === null) return false;
  save = latest;
  return true;
};
const locked = (run, refuse) => withSaveLock(navigator.locks, run, refuse);

let scene = createScene(level);
const app = {
  mode: 'menu', // menu | fases | como | melhorias | jogando | evoluir | pausa | resultado
  back: 'menu',
  game: null,
  gained: 0,
  matchGeneration: null,
  resultCommit: null,
  screenEpoch: 0,
  commands: [],
  prev: new Map(),
  acc: 0,
  freeze: 0, // ms de golpe seco que ainda faltam
  stages: 'campanha', // lista aberta na tela Fases: 'campanha' | 'pesadelo'
  speed: 1,
  endsIn: null,
  pointer: null, // posição do mouse em coordenadas de cliente
  cursor: { x: level.w / 2, y: level.h / 2, on: false, target: null },
  center: { x: level.w / 2, y: level.h / 2 },
  aim: null, // habilidade esperando o alvo: 'isca' | 'estouro' | 'rastro' | 'special'
  keyboard: false, // o último gesto veio do teclado
  memo: { cuts: 0, collected: false, spent: false, text: '', since: 0 },
  note: null, // aviso curto que passa na frente da dica
  demo: null,
};

let view = layoutView(window.innerWidth, window.innerHeight, window.devicePixelRatio || 1, level);
let origin = clampCenter(view, level, app.center).origin;
let box = $('palco').getBoundingClientRect();

const still = () => reducedQuery.matches || !save.settings.motion;
const levelName = () => td('levels', level.id, 'name', level.name);
const sectorName = (i) => (level.sectors[i] ? td(level.id === 'feira' ? 'sectors' : 'sectors_' + level.id, level.sectors[i].id, 'name', level.sectors[i].name) : levelName());
const placeAt = (x, y) => sectorName(sectorAt(level, x, y));

function resize() {
  box = $('palco').getBoundingClientRect();
  const dpr = Math.min(3, window.devicePixelRatio || 1);
  view = layoutView(box.width, box.height, dpr, level);
  // O compositor amplia a grade de pixels para o tamanho do palco.
  if (canvas.width !== view.viewW) canvas.width = view.viewW;
  if (canvas.height !== view.viewH) canvas.height = view.viewH;
}

const VOLUMES = [
  { key: 'musicVolume', input: $('volume-musica'), output: $('valor-musica') },
  { key: 'effectsVolume', input: $('volume-efeitos'), output: $('valor-efeitos') },
];
function showVolume(control, value) {
  control.input.value = String(value);
  control.output.value = value + '%';
  control.input.setAttribute('aria-valuetext', value + '%');
}
for (const control of VOLUMES) {
  // Arrasta com prévia contínua, grava apenas ao confirmar/soltar o controle.
  control.input.addEventListener('input', () => {
    if (app.mode !== 'configuracoes') return;
    const value = normalizeVolume(control.input.valueAsNumber, save.settings[control.key]);
    synth[control.key] = value;
    showVolume(control, value);
  });
  control.input.addEventListener('change', () => {
    if (app.mode !== 'configuracoes') return;
    const value = normalizeVolume(control.input.valueAsNumber, save.settings[control.key]);
    changeSetting(control.key, () => value, control.key === 'effectsVolume');
  });
}

function changeSetting(key, nextValue, playSound = false) {
  const refuse = () => {
    applySettings();
    if (app.mode === 'configuracoes') $('aviso-configuracoes').textContent = t('upgrades.refused');
  };
  locked(() => {
    const readable = refresh();
    const result = transactSetting(readable ? storage : null, save, key, nextValue(save.settings[key]));
    save = result.data;
    applySettings();
    if (app.mode === 'configuracoes') $('aviso-configuracoes').textContent = result.ok ? '' : t('upgrades.refused');
    if (playSound) { synth.unlock(); synth.play('ui'); }
  }, refuse);
}

function applySettings() {
  synth.enabled = save.settings.sound;
  for (const control of VOLUMES) {
    const value = save.settings[control.key];
    synth[control.key] = value;
    showVolume(control, value);
  }
  synth.musicEnabled = musicEnabled;
  synth.visible = !doc.hidden;
  const pt = getLang() === 'pt';
  for (const button of doc.querySelectorAll('[data-acao="musica"]')) {
    button.textContent = pt ? 'Música: ' + (musicEnabled ? 'ligada' : 'desligada') : 'Music: ' + (musicEnabled ? 'on' : 'off');
    button.setAttribute('aria-pressed', String(musicEnabled));
  }
  doc.documentElement.classList.toggle('sem-movimento', !save.settings.motion);
  screens.settings({ sound: save.settings.sound, motion: save.settings.motion, systemReduced: reducedQuery.matches });
  const sound = $('b-som');
  sound.firstElementChild.src = iconURL(save.settings.sound ? 'soundOn' : 'soundOff');
  sound.setAttribute('aria-pressed', String(save.settings.sound));
  const speed = $('b-velocidade');
  speed.firstElementChild.src = iconURL(app.speed === 1 ? 'speed1' : 'speed2');
  speed.setAttribute('aria-pressed', String(app.speed > 1));
}

const say = (text) => { $('voz').textContent = text; };

/** Aviso visível e falado: por que uma ação não aconteceu. */
function warn(text) {
  app.note = { text, until: performance.now() + 2600 };
  say(text);
}

// --- telas ---

function enter(mode) {
  app.mode = mode;
  app.screenEpoch++;
  clearPress();
  const playing = mode === 'jogando';
  synth.musicScene = playing ? 'street' : !app.game ? 'menu' : 'off';
  synth.threat = playing && !!app.game && threatActive(app.game);
  $('painel').hidden = $('manchete').hidden = !app.game;
  $('painel').classList.toggle('sem-cortes', !!level.noBlackout);
  $('grupo-cortes').hidden = !!level.noBlackout;
  $('jogo').classList.toggle('sem-painel', !app.game);
  $('jogo').inert = !playing; // com uma tela aberta, o painel atrás não recebe foco
  $('dica').hidden = true;
  $('encerrar').hidden = true;
  app.aim = null;
  app.cursor.target = null;
  app.note = null;
  canvas.tabIndex = playing ? 0 : -1;
  keys.clear();
  screens.show(playing ? null : mode);
  resize();
  if (playing) canvas.focus({ preventScroll: true });
}

// A troca acontece no escuro da transição (ou na hora, com movimento reduzido).
function change(swap) {
  if (app.mode === 'trocando') return;
  app.mode = 'trocando';
  transition.run(swap, still());
}

// Cada partida sorteia a sua seed, para um roteiro decorado de cliques não vencer sempre.
// ?seed=N na URL fixa a seed e reproduz a partida.
const urlSeed = new URLSearchParams(location.search).get('seed');
const fixedSeed = /^\d{1,10}$/.test(urlSeed ?? '') ? Number(urlSeed) >>> 0 : null;
const matchSeed = () => fixedSeed ?? crypto.getRandomValues(new Uint32Array(1))[0];

function newDemo() {
  const round = (app.demo?.round ?? 0) + 1;
  const state = createGame(level, {}, (level.seed + 10 + round) >>> 0);
  scene.reset();
  app.prev = new Map();
  return { state, round, ticks: 0, dark: level.sectors.map(() => 0), next: 100 };
}

function updateCampaign() {
  const badge = $('mapas');
  badge.textContent = t('campaign.level', positionOf(level) + 1, LEVELS.length)
    + (level.nightmare ? ' · ' + t('nightmare.title') : replaying ? ' · ' + t('campaign.replay') : '');
}

function nextCampaignLevel(game = app.game) {
  if (game?.status !== 'won') return null;
  if (game.level.nightmare) return NIGHTMARE[positionOf(game.level) + 1] ?? null;
  const later = LEVELS.slice(LEVELS.indexOf(game.level) + 1);
  // Se havia vitórias antigas (seletor livre), preserva-as. Nova campanha percorre todas as fases.
  return (replaying ? later[0] : later.find(entry => !beaten(entry)) ?? unfinished()) ?? null;
}

// Chamado apenas entre partidas. Não troca o bairro que ainda está sendo jogado.
function changeCampaignLevel(next) {
  if (!next || next === level) return;
  const newScene = createScene(next);
  level = next;
  scene = newScene;
  app.center = { x: next.w / 2, y: next.h / 2 };
  app.cursor = { ...app.center, on: false, target: null };
  app.pointer = app.aim = app.note = null;
  app.acc = 0;
  app.commands = [];
  app.demo = null;
  keys.clear();
  resize();
  origin = clampCenter(view, level, app.center).origin;
}

// Uma aba pode reiniciar toda a campanha entre duas partidas da outra aba.
function syncCampaignAfterReset() {
  if (campaignGeneration === save.campaignGeneration) return false;
  campaignGeneration = save.campaignGeneration;
  replaying = !unfinished();
  changeCampaignLevel(unfinished() ?? LEVELS[0]);
  return true;
}

function prepareMatch() {
  app.matchGeneration = save.campaignGeneration;
  app.resultCommit = null;
  app.gained = 0;
  app.seed = matchSeed();
  app.game = createGame(level, save.upgrades, app.seed, save.specials.equipped);
  app.demo = null;
  app.commands = [];
  app.prev = new Map();
  app.acc = app.freeze = 0;
  app.speed = 1;
  app.endsIn = null;
  app.back = 'menu';
  app.cursor = { x: level.w / 2, y: level.h / 2, on: false, target: null };
  app.center = { x: level.w / 2, y: level.h / 2 };
  app.memo = { cuts: 0, collected: false, spent: false, text: '', since: 0 };
  scene.reset();
  hud.setup(app.game);
  powers.update(app.game, null);
  news.reset(t('news.start', levelName()));
  applySettings();
}

function beginMatch(next = level) {
  synth.unlock();
  change(() => {
    refresh();
    if (!syncCampaignAfterReset()) changeCampaignLevel(next);
    prepareMatch();
    enter('jogando');
    if (doc.hidden) pause(); // a aba sumiu durante a troca de tela
  });
}

function startMatch() {
  beginMatch(); // tentar novamente nunca muda a fase
}

function advanceMatch() {
  if (app.mode !== 'resultado') return;
  const next = nextCampaignLevel();
  if (next) beginMatch(next);
}

function toMenu() {
  change(() => {
    refresh();
    if (!syncCampaignAfterReset()) {
      const won = app.game?.status === 'won';
      // desistir ou perder numa fase repetida também volta à campanha
      const next = won ? nextCampaignLevel() : !replaying && beaten(level) ? unfinished() : level;
      if (!next) replaying = true; // campanha concluída; o próximo ciclo preserva dinheiro, melhorias e recordes
      changeCampaignLevel(next ?? LEVELS[0]);
    }
    app.game = null;
    app.back = 'menu';
    app.demo = newDemo();
    screens.menu(save, level);
    updateCampaign();
    enter('menu');
  });
}

function pause() {
  if (app.mode !== 'jogando') return;
  synth.play('ui');
  screens.missions(missionStatus(app.game));
  enter('pausa');
  say(t('voice.paused'));
}

function resume() {
  if (app.mode !== 'pausa' && app.mode !== 'evoluir') return;
  app.acc = 0;
  enter('jogando');
}

// A recompensa é gravada no instante em que a partida acaba: reiniciar durante o desfecho não a perde.
function commitResult() {
  const { game, matchGeneration } = app;
  if (app.resultCommit || !game || !['won', 'lost'].includes(game.status)) return;
  const receipt = app.resultCommit = { pending: true, stale: false, saved: false };
  const result = {
    status: game.status, stars: game.stars, converted: game.converted, money: game.money, missions: missionsDone(game),
    recruit: game.stats?.boss ? game.level.boss.id : null, nightmare: !!game.level.nightmare,
  };
  const nightmareWas = nightmareOpen(LEVELS, save.best);
  const settle = (award) => {
    receipt.pending = false;
    receipt.stale = award.reason === 'stale';
    receipt.saved = award.ok;
    // Reiniciar/voltar enquanto espera o lock não altera os dados da nova partida na UI.
    if (app.game !== game) return;
    app.gained = award.gained;
    receipt.recruit = award.recruit ?? null;
    receipt.nightmare = !nightmareWas && nightmareOpen(LEVELS, save.best);
  };
  locked(() => {
    const readable = refresh();
    const award = transactResult(readable ? storage : null, save, matchGeneration, recordId(game.level), result);
    save = award.data;
    settle(award);
  }, () => settle({ ok: false, gained: 0 }));
}

function finishMatch() {
  const { game, gained, resultCommit } = app;
  const latest = readSave(storage);
  if (resultCommit?.stale || (latest && latest.campaignGeneration !== app.matchGeneration)) {
    toMenu();
    return;
  }
  // Num resultado confirmado, outra aba pode ter aumentado o saldo enquanto a animação terminava.
  if (latest && resultCommit?.saved) save = latest;
  screens.result({
    level: game.level, status: game.status, stars: game.stars, converted: game.converted, total: game.totalCivilians,
    nextLevel: nextCampaignLevel(game), campaignPosition: positionOf(game.level) + 1, campaignTotal: LEVELS.length,
    campaignFinished: game.status === 'won' && !nextCampaignLevel(game),
    missions: missionStatus(game), recruit: resultCommit?.recruit, nightmareUnlocked: resultCommit?.nightmare,
    cordon: game.alert >= 1, gained, money: save.money, saved: !!resultCommit?.saved,
  });
  synth.play(game.status);
  change(() => enter('resultado'));
}

function setLanguage(code) {
  setLang(code);
  storeLang(storage);
  applyDom(doc);
  scene.rebuild();
  updateCampaign();
  powers.relabel();
  applySettings();
  screens.menu(save, level);
  if (app.game) {
    hud.refresh(app.game);
    powers.update(app.game, null);
    news.reset(t('news.start', levelName()));
    screens.missions(missionStatus(app.game));
    app.memo.text = '';
  }
  say(t('voice.language'));
}

// --- habilidades e evoluções ---

function send(command) {
  if (command.type === 'ability' || command.type === 'evolve') app.memo.spent = true;
  app.commands.push(command);
}

function disarm() {
  if (!app.aim) return false;
  app.aim = null;
  app.cursor.target = null;
  app.memo.text = '';
  say(t('voice.aimCancel'));
  return true;
}

function useAbility(id) {
  const { game } = app;
  if (app.mode !== 'jogando' || app.endsIn !== null) return;
  if (app.aim === id) {
    disarm();
    return;
  }
  const { cost } = ABILITIES.find((a) => a.id === id);
  if (game.cooldown[id] > 0 || game.money < cost) {
    hud.refuse('poderes');
    synth.play('denied');
    warn(game.cooldown[id] > 0 ? t('refuse.cooldown', abilityName(id)) : t('refuse.money', abilityName(id), cost));
    return;
  }
  app.note = null;
  canvas.focus({ preventScroll: true });
  if (id === 'pane') {
    app.aim = null;
    app.cursor.target = null;
    send({ type: 'ability', id });
    return;
  }
  app.aim = id;
  app.cursor.target = null;
  if (app.keyboard) app.cursor.on = true;
  say(t(id === 'isca' ? 'coach.aimIsca' : id === 'rastro' ? 'coach.aimRastro' : 'coach.aimEstouro', coarse.matches));
}

function useSpecial() {
  const { game } = app;
  if (app.mode !== 'jogando' || app.endsIn !== null) return;
  if (app.aim === 'special') {
    disarm();
    return;
  }
  if (!specialAvailable(game) || app.commands.some(c => c.type === 'dose' && c.special)) {
    const key = !game.specialId ? 'special.unavailable' : game.specialUsed ? 'special.spent'
      : game.doses <= 0 ? 'refuse.noDoses' : 'special.pending';
    warn(t(key));
    synth.play('denied');
    return;
  }
  app.note = null;
  app.aim = 'special';
  app.cursor.target = null;
  if (app.keyboard) app.cursor.on = true;
  canvas.focus({ preventScroll: true });
  say(t('special.aim'));
}

function openEvolutions() {
  if (app.mode !== 'jogando' || app.endsIn !== null) return;
  synth.play('ui');
  powers.sheet(app.game);
  enter('evoluir');
  doc.querySelector('#ramos .ramo.atual .evo:not([aria-disabled])')?.focus({ preventScroll: true });
}

function buyEvolution(id) {
  const { game } = app;
  if (app.mode !== 'evoluir') return;
  const evolution = EVOLUTIONS.find((e) => e.id === id);
  let refusal = '';
  if (game.evolved[id]) refusal = t('voice.evolved', evolutionName(id));
  else if (evolution.requires && !game.evolved[evolution.requires]) refusal = t('refuse.requires');
  else if (game.money < evolution.cost) refusal = t('refuse.money', evolutionName(id), evolution.cost);
  if (refusal) {
    synth.play('denied');
    powers.sheet(game, refusal);
  } else {
    // a gaveta pausa o jogo: um tick avulso aplica a compra
    send({ type: 'evolve', id });
    tickMatch();
    powers.sheet(game);
  }
  doc.querySelector(`#ramos [data-id="${id}"]`)?.focus({ preventScroll: true });
}

function specialAction(operation, id, offer) {
  const epoch = app.screenEpoch;
  if (app.mode !== 'melhorias') return;
  const selected = operation === 'equip' && id === 'normal' ? null : id;
  const render = (message = '') => screens.upgrades(save, UPGRADES, app.back, message);
  const refuse = (key) => {
    synth.play('denied');
    render(t(key));
    say(t(key));
  };
  const run = () => {
    // A tela pode ter sido fechada enquanto outra aba mantinha o bloqueio.
    if (app.mode !== 'melhorias' || epoch !== app.screenEpoch) return;
    if (!refresh()) { refuse('upgrades.refused'); return; }
    if (Number(offer.generation) !== save.campaignGeneration) return refuse('upgrades.changed');
    const result = transactSpecial(storage, save, operation, selected);
    if (!result.ok) {
      refuse(result.reason === 'storage' ? 'upgrades.refused' : 'special.invalid');
      return;
    }
    save = result.data;
    synth.play(operation === 'buy' ? 'refund' : 'ui');
    render();
    const entry = SPECIALS.find(item => item.id === selected);
    const name = entry ? td('specials', entry.id, 'name', entry.name) : t('special.standard');
    say(t(operation === 'buy' ? 'special.bought' : 'special.selected', name));
    const controls = [...$('lista-especiais').querySelectorAll('button:not(:disabled)')];
    (controls.find(button => button.dataset.id === id) ?? controls[0]
      ?? doc.querySelector('#melhorias [data-foco]'))?.focus({ preventScroll: true });
  };
  locked(run, () => {
    if (app.mode === 'melhorias') refuse('upgrades.refused');
  });
}

function requestNewCampaign() {
  const epoch = app.screenEpoch;
  const eligible = () => app.mode === 'configuracoes' && app.back === 'menu' && !app.game && app.screenEpoch === epoch;
  if (resetPending || !eligible() || !window.confirm(t('campaign.resetConfirm'))) return;
  resetPending = true;
  const refuse = () => {
    resetPending = false;
    if (!eligible()) return;
    $('aviso-configuracoes').textContent = t('campaign.resetFailed');
    say(t('campaign.resetFailed'));
  };
  const run = () => {
    resetPending = false;
    if (!eligible()) return;
    if (!refresh()) { refuse(); return; }
    // Uma única gravação substitui o progresso; idioma e escolhas em outras chaves não são tocados.
    const result = transactResetCampaign(storage, save);
    if (!result.ok) { refuse(); return; }
    save = result.data;
    campaignGeneration = save.campaignGeneration;
    replaying = false;
    changeCampaignLevel(LEVELS[0]);
    app.game = null;
    app.gained = 0;
    app.matchGeneration = app.resultCommit = null;
    app.endsIn = null;
    app.commands = [];
    app.acc = 0;
    app.pointer = null;
    app.back = 'menu';
    app.demo = newDemo();
    screens.menu(save, level);
    updateCampaign();
    applySettings();
    enter('menu');
    say(t('campaign.resetDone'));
  };
  locked(run, refuse);
}

const stageList = () => {
  if (!nightmareOpen(LEVELS, save.best)) app.stages = 'campanha';
  return campaignStages(app.stages === 'pesadelo' ? NIGHTMARE : LEVELS, save.best);
};
const showStages = () => {
  const list = stageList();
  screens.stages(list, app.stages, nightmareOpen(LEVELS, save.best));
};

const ACTIONS = {
  jogar: startMatch,
  fases() {
    if (app.mode !== 'menu') return;
    refresh();
    if (syncCampaignAfterReset()) app.demo = newDemo();
    app.back = 'menu';
    if (level.nightmare) app.stages = 'pesadelo';
    showStages();
    enter('fases');
  },
  'modo-fases'(id) {
    if (app.mode !== 'fases' || (id === 'pesadelo' && !nightmareOpen(LEVELS, save.best))) return;
    app.stages = id;
    showStages();
    doc.querySelector('#fases [data-acao="modo-fases"][aria-pressed="true"]')?.focus({ preventScroll: true });
  },
  'jogar-fase'(id) {
    if (app.mode !== 'fases') return;
    const stage = stageList().find(({ level: entry }) => entry.id === id);
    if (stage && stage.state !== 'fechada') beginMatch(stage.level);
  },
  reiniciar: startMatch,
  continuar: resume,
  encerrar() {
    if (app.mode !== 'jogando' || !canFinish()) return;
    send({ type: 'finish' });
    canvas.focus({ preventScroll: true });
  },
  pausar: pause,
  menu: toMenu,
  proxima: advanceMatch,
  como() {
    app.back = app.mode === 'pausa' ? 'pausa' : 'menu';
    screens.how(level, app.back);
    enter('como');
  },
  configuracoes() {
    if (!['menu', 'pausa'].includes(app.mode)) return;
    app.back = app.mode;
    refresh();
    applySettings();
    $('aviso-configuracoes').textContent = '';
    const resetBlock = $('nova-campanha-bloco');
    if (resetBlock) resetBlock.hidden = app.back !== 'menu';
    enter('configuracoes');
  },
  'nova-campanha': requestNewCampaign,
  melhorias() {
    refresh();
    app.back = app.mode === 'resultado' ? 'resultado' : 'menu';
    screens.upgrades(save, UPGRADES, app.back);
    change(() => enter('melhorias'));
  },
  voltar() {
    if (app.mode === 'evoluir') {
      resume();
      return;
    }
    if (app.back === 'menu') {
      refresh();
      if (syncCampaignAfterReset() && !app.game) app.demo = newDemo();
      screens.menu(save, level);
      updateCampaign();
    }
    if (app.back === 'resultado') screens.balance(app.gained, save.money);
    enter(app.back);
  },
  comprar(id, offer) {
    const epoch = app.screenEpoch;
    if (app.mode !== 'melhorias') return;
    const refuse = () => {
      if (app.mode !== 'melhorias') return;
      screens.upgrades(save, UPGRADES, app.back, t('upgrades.refused'));
      say(t('upgrades.refused'));
    };
    const run = () => {
      if (app.mode !== 'melhorias' || epoch !== app.screenEpoch) return;
      if (!refresh()) { refuse(); return; }
      if (Number(offer.generation) !== save.campaignGeneration || Number(offer.rank) !== save.upgrades[id]) {
        const message = t('upgrades.changed');
        screens.upgrades(save, UPGRADES, app.back, message);
        say(message);
        return;
      }
      const result = transactUpgrade(storage, save, id);
      if (!result.ok) {
        if (result.reason === 'storage') refuse();
        else screens.upgrades(save, UPGRADES, app.back);
        return;
      }
      save = result.data;
      synth.play('refund');
      const bought = UPGRADES.find(u => u.id === id);
      screens.upgrades(save, UPGRADES, app.back);
      say(t('voice.bought', td('upgrades', id, 'name', bought.name)));
      const controls = [...$('lista-melhorias').querySelectorAll('button:not(:disabled)')];
      (controls.find(button => button.dataset.id === id) ?? controls[0]
        ?? doc.querySelector('#melhorias [data-foco]'))?.focus({ preventScroll: true });
    };
    locked(run, refuse);
  },
  'comprar-especial': (id, offer) => specialAction('buy', id, offer),
  'equipar-especial': (id, offer) => specialAction('equip', id, offer),
  poder: useAbility,
  especial: useSpecial,
  evoluir: openEvolutions,
  evo: buyEvolution,
  ramo: (id) => powers.branch(id),
  idioma() {
    setLanguage(getLang() === 'pt' ? 'en' : 'pt');
  },
  som() {
    changeSetting('sound', value => !value, true);
  },
  musica() {
    musicEnabled = !musicEnabled;
    try { storage.setItem(MUSIC_KEY, musicEnabled ? 'on' : 'off'); } catch { /* preferência da sessão */ }
    applySettings();
  },
  movimento() {
    changeSetting('motion', value => !value);
  },
  velocidade() {
    if (app.mode !== 'jogando') return;
    app.speed = app.speed === 1 ? 2 : 1;
    applySettings();
    canvas.focus({ preventScroll: true });
    say(t(app.speed === 2 ? 'voice.fast' : 'voice.normal'));
  },
};

const SILENT = new Set(['som', 'musica', 'comprar', 'comprar-especial', 'equipar-especial', 'velocidade', 'pausar', 'poder', 'especial', 'evoluir', 'evo']);

const screens = createScreens(doc, {
  onAction(name, id, offer) {
    if (app.mode === 'trocando') return; // o foco antigo pode receber Enter antes de a tela mudar
    synth.unlock();
    if (!SILENT.has(name)) synth.play('ui');
    ACTIONS[name]?.(id, offer);
  },
  onPost: () => synth.play('star'),
});

// --- ações da partida ---

const hitRadius = (pointerType) => {
  const cssPerWorld = view.scale / view.dpr;
  return Math.max(9, (pointerType === 'touch' ? 24 : 12) / cssPerWorld);
};

const actorOf = (actorId) => app.game.actors.find((a) => a.id === actorId);

function act(target) {
  const command = commandFor(target);
  if (!command) {
    if (app.aim) warn(t(app.aim === 'special' ? 'special.aim' : `refuse.${app.aim}`));
    return;
  }
  if (command.type === 'ability' || command.special) {
    app.aim = null;
  }
  send(command);
}

function follow(x, y) {
  if (!view.pans) return;
  // mantém o alvo longe das bordas sem sacudir a câmera a cada passo
  const mx = view.viewW * 0.3;
  const my = view.viewH * 0.3;
  app.center.x = Math.max(x - mx, Math.min(x + mx, app.center.x));
  app.center.y = Math.max(y - my, Math.min(y + my, app.center.y));
}

function describe(target) {
  if (target.kind === 'sector') return t('voice.breaker', sectorName(target.sector));
  if (target.kind === 'drop') return t('voice.drop', app.game.drops.find((d) => d.id === target.dropId)?.value ?? 0);
  if (['lure', 'trail'].includes(target.kind)) return t('voice.place', placeAt(target.x, target.y));
  const actor = actorOf(target.actorId);
  return t('voice.person', personKind(actor), personStatus(actor), placeAt(target.x, target.y));
}

const match = {
  playing: () => app.mode === 'jogando',
  pause,
  escape() {
    if (!disarm()) pause();
  },
  restart: startMatch,
  speed: () => ACTIONS.velocidade(),
  finish: () => ACTIONS.encerrar(),
  mute: () => ACTIONS.som(),
  ability: useAbility,
  special: useSpecial,
  evolutions: openEvolutions,
  nudge(dx, dy) {
    app.cursor.on = true;
    app.cursor.x = Math.max(2, Math.min(level.w - 2, app.cursor.x + dx * 4));
    app.cursor.y = Math.max(2, Math.min(level.h - 2, app.cursor.y + dy * 4));
    app.cursor.target = null;
    app.pointer = null;
    follow(app.cursor.x, app.cursor.y);
  },
  apply() {
    const { cursor, game } = app;
    if (!cursor.on) {
      cursor.on = true;
      return;
    }
    act(cursor.target ? refreshTarget(game, cursor.target) : findTarget(game, cursor.x, cursor.y, 11, app.aim));
    cursor.target = null;
  },
  leave: () => $('b-pausa').focus(),
  cycle(direction) {
    const list = listTargets(app.game, app.aim);
    if (!list.length) return;
    const { cursor } = app;
    let at = list.findIndex((target) => sameTarget(target, cursor.target));
    at = at < 0 ? (direction > 0 ? 0 : list.length - 1) : (at + direction + list.length) % list.length;
    cursor.target = list[at];
    cursor.on = true;
    cursor.x = cursor.target.x;
    cursor.y = cursor.target.y;
    app.pointer = null;
    follow(cursor.x, cursor.y);
    say(describe(cursor.target));
  },
  cut(sector) {
    if (!level.noBlackout && sector < level.sectors.length) send({ type: 'cut', sector });
  },
};

const keys = bindKeyboard(canvas, match);

const clearPress = bindPointer(canvas, {
  hover(x, y) {
    app.pointer = { x, y };
    app.cursor.on = false;
    app.cursor.target = null;
  },
  leave() { app.pointer = null; },
  cancel: disarm,
  pan(dx, dy) {
    if (app.mode !== 'jogando' || !view.pans) return;

    const { x, y } = clampCenter(view, level, app.center);
    app.center = { x: x - dx * view.viewW / box.width, y: y - dy * view.viewH / box.height };
  },
  tap(clientX, clientY, pointerType) {
    synth.unlock();
    if (app.mode !== 'jogando') return;
    const { game } = app;
    canvas.focus({ preventScroll: true });
    const at = clientToWorld(view, origin, box, clientX, clientY);
    app.cursor = { x: at.x, y: at.y, on: false, target: null };
    const radius = hitRadius(pointerType);
    const target = findTarget(game, at.x, at.y, radius, app.aim);
    if (pointerType !== 'mouse') app.pointer = null;
    // Nos cenários antigos, um toque sobre alguém sem dose nunca gasta um corte.
    if (!app.aim && pointerType === 'touch' && target?.kind === 'sector' && nearestActor(game, at.x, at.y, 7, inspectable)) return;
    act(target);
  },
});

// tocar no bairro escurecido, fora da gaveta, volta ao jogo
$('evoluir').addEventListener('click', (e) => { if (e.target === e.currentTarget) resume(); });

window.addEventListener('pointerdown', () => { app.keyboard = false; }, true);
window.addEventListener('keydown', (e) => {
  app.keyboard = true;
  synth.unlock();
  const plain = !e.repeat && !e.ctrlKey && !e.metaKey && !e.altKey;
  if (e.code === 'Escape' && !e.repeat) {
    if (app.mode === 'pausa' || app.mode === 'evoluir') resume();
    else if (['fases', 'como', 'melhorias', 'configuracoes'].includes(app.mode)) ACTIONS.voltar();
    else return;
    e.preventDefault();
    e.stopImmediatePropagation();
  } else if ((e.code === 'KeyP' && app.mode === 'pausa' || e.code === 'KeyV' && app.mode === 'evoluir') && plain) {
    resume();
    e.stopImmediatePropagation();
  } else if (e.code === 'KeyR' && plain && (app.mode === 'pausa' || app.mode === 'resultado')) {
    startMatch();
  } else if (e.repeat && (e.code === 'Enter' || e.code === 'Space') && app.mode !== 'jogando') {
    e.preventDefault(); // tecla segurada da partida não aciona o botão que acabou de ganhar foco
  }
}, true);

window.addEventListener('blur', pause);
doc.addEventListener('visibilitychange', () => {
  synth.visible = !doc.hidden;
  if (doc.hidden) pause();
});
window.addEventListener('pagehide', () => { synth.visible = false; });
window.addEventListener('pageshow', () => { synth.visible = !doc.hidden; });
new ResizeObserver(resize).observe($('palco'));
window.addEventListener('resize', resize);
reducedQuery.addEventListener('change', applySettings);

// --- simulação em passo fixo ---

// o que cada evento da simulação faz na faixa de manchetes e na voz
const ON_EVENT = {
  dosed: (e) => say(t('voice.dosed', civilKind(actorOf(e.actorId)), placeAt(e.x, e.y))),
  cut(e) {
    app.memo.cuts++;
    say(t('voice.cut', sectorName(e.sector)));
    news.push(t('news.cut', sectorName(e.sector)));
  },
  restored: (e) => say(t('voice.restored', sectorName(e.sector))),
  refund: () => say(t('voice.refund')),
  converted(e) {
    const kind = e.civilType ? t(`type.${e.civilType}`) : civilKind(actorOf(e.actorId));
    const place = placeAt(e.x, e.y);
    if (app.game.converted === 1) news.push(t('news.first', kind, place), 2);
    else news.push(t('news.turned', kind, place, e.actorId));
  },
  'boss-arrival'(e) {
    const report = t('news.bossArrival', t(`boss.${e.bossId}`), placeAt(e.x, e.y));
    news.push(report, 4);
    say(report);
  },
  'containment-arrival'(e) {
    const report = t('news.containmentArrival', placeAt(e.x, e.y));
    news.push(report, 4);
    say(report);
  },
  'boss-converted'(e) {
    const report = t('news.bossConverted', t(`boss.${e.bossId}`), placeAt(e.x, e.y));
    news.push(report, 4);
    say(report);
  },
  'guard-converted'(e) {
    const report = t('news.guardDown', t(`type.${e.guardType}`), placeAt(e.x, e.y));
    news.push(report, 3);
    say(report);
  },
  cured(e) {
    const report = t('news.cured', civilKind(actorOf(e.actorId)), placeAt(e.x, e.y));
    news.push(report, 2);
    say(report);
  },
  alert(e) {
    news.push(t(`news.alert${e.level}`, levelName()), 3);
    say(t(`news.alert${e.level}`, levelName()));
  },
  star(e) {
    say(e.stars === 1 ? t('voice.goal') : t('voice.stars', e.stars));
    news.push(e.stars === 1 ? t('news.goal', levelName()) : t('news.stars', e.stars, levelName()), 3);
  },
  collected(e) {
    app.memo.collected = true;
    say(t('voice.collected', e.value, app.game.money));
  },
  evolved: (e) => say(t('voice.evolved', evolutionName(e.id))),
  ability(e) {
    say(t('voice.ability', abilityName(e.id)));
    if (e.id === 'isca') news.push(t('news.isca', placeAt(e.x, e.y)), 2);
    else if (e.id === 'pane') news.push(t('news.pane', levelName()), 2);
    else if (e.id === 'rastro') news.push(t('news.rastro', placeAt(e.x, e.y)), 2);
    else news.push(t('news.estouro', placeAt(e.x, e.y)), 2);
  },
  denied(e) {
    if (e.sector !== undefined) {
      hud.refuse('grupo-cortes');
      warn(t(app.game.dark[e.sector] > 0 ? 'refuse.dark' : 'refuse.noCuts'));
    } else if (e.actorId !== undefined) {
      hud.refuse('grupo-doses');
      warn(t(app.game.doses > 0 ? 'refuse.sick' : 'refuse.noDoses'));
    }
  },
};

const SOUND_OF = { converted: e => e.specialId ? 'recruit' : 'converted', ability: (e) => e.id, collected: () => 'collected', alert: () => 'alert' };

function snapshot(state) {
  for (const a of state.actors) {
    const p = app.prev.get(a.id);
    if (p) {
      p.x = a.x;
      p.y = a.y;
    } else app.prev.set(a.id, { x: a.x, y: a.y });
  }
}

const threatActive = game => game.status === 'playing' && (game.alert >= 0.75 || game.actors.some(a => a.bossId && a.role === 'civil' && !a.dead));

function tickMatch() {
  const { game } = app;
  snapshot(game);
  const events = step(game, app.commands.splice(0));
  scene.tick(game, events);
  synth.surge(scene.fx.combo.count);
  hud.update(game);
  synth.threat = threatActive(game);
  if (app.aim === 'special' && !specialAvailable(game)) {
    app.aim = null;
    app.cursor.target = null;
  }
  synth.hordeAmbience(game.status === 'playing' ? game.actors.filter(a => a.role === 'zombie' && !a.dead).length : 0);
  for (const event of events) {
    if (event.type !== 'won' && event.type !== 'lost') synth.play(SOUND_OF[event.type]?.(event) ?? event.type);
    ON_EVENT[event.type]?.(event);
    if (HITSTOP[event.type] && event.id !== 'isca' && event.id !== 'rastro' && !still()) app.freeze = Math.max(app.freeze, HITSTOP[event.type]);
    if (event.type === 'won' || event.type === 'lost') {
      commitResult();
      app.aim = null;
      app.endsIn = still() ? 500 : 1500;
    }
  }
}

// Menu: o bairro segue a vida e quarteirões apagam sozinhos. Uma dose dá o que ver no escuro.
function tickDemo() {
  const demo = app.demo;
  demo.ticks++;
  const commands = [];
  if (demo.ticks === 70) {
    const civil = demo.state.actors.filter((a) => a.role === 'civil')[20];
    if (civil) commands.push({ type: 'dose', actorId: civil.id });
  }
  snapshot(demo.state);
  // no menu não há cidade em alerta para avisar
  scene.tick(demo.state, step(demo.state, commands).filter((e) => e.type !== 'alert'));
  if (!level.noBlackout) {
    demo.dark = demo.dark.map((left) => Math.max(0, left - 1));
    if (--demo.next <= 0) {
      const sector = (demo.ticks * 7 + demo.round) % level.sectors.length;
      demo.dark[sector] = TICK_RATE * 4;
      demo.next = TICK_RATE * 2.6;
    }
  }
  if (demo.ticks > TICK_RATE * 45 || demo.state.status !== 'playing') app.demo = newDemo();
}

// --- encerrar ---

const spreading = (game) => game.actors.some((a) => a.role === 'zombie' || a.mode === 'incubating');

// Meta batida, cadeia parada e partida aberta: a pessoa escolhe gastar a dose que sobrou ou encerrar.
const canFinish = () => app.game?.status === 'playing' && app.game.stars > 0 && !spreading(app.game);

function offerFinish() {
  const button = $('encerrar');
  const show = canFinish();
  if (show === !button.hidden) return;
  if (show) say(t('voice.finish', app.game.doses));
  else if (doc.activeElement === button) canvas.focus({ preventScroll: true });
  button.hidden = !show;
}

// --- dica ---

function coach(now) {
  const { game, memo, note } = app;
  const hint = $('dica');
  if (note && now < note.until) {
    if (hint.textContent !== note.text) hint.textContent = note.text;
    hint.hidden = false;
    memo.text = '';
    return;
  }
  const text = coachText(game, memo, { touch: coarse.matches, canFinish: canFinish(), aim: app.aim });
  if (text !== memo.text) {
    memo.text = text;
    memo.since = now;
    hint.textContent = text;
  }
  // some sozinha para não tapar o bairro; a mira fica até ser usada ou cancelada
  hint.hidden = !text || (!app.aim && now - memo.since > 6500);
}

// --- quadro ---

const stats = { work: [], gap: [], ticks: 0 };
let lastTime = performance.now();

function frame(now) {
  requestAnimationFrame(frame);
  const elapsed = Math.max(0, now - lastTime);
  const dt = Math.min(100, elapsed);
  lastTime = now;
  const started = performance.now();

  const playing = app.mode === 'jogando';
  const attract = !app.game && app.demo;
  if (playing && app.freeze > 0) app.freeze -= dt;
  else if (playing || attract) {
    app.acc = Math.min(app.acc + dt * (playing ? app.speed : 1), STEP * MAX_STEPS);
    while (app.acc >= STEP) {
      app.acc -= STEP;
      stats.ticks++;
      if (playing) tickMatch();
      else tickDemo();
    }
    scene.update(dt * (playing ? app.speed : 1));
  }

  if (playing && app.endsIn !== null) {
    app.endsIn -= dt;
    if (app.endsIn <= 0 && !app.resultCommit?.pending) {
      app.endsIn = null;
      finishMatch();
    }
  }

  const state = app.game ?? app.demo?.state;
  if (state) draw(state, dt, now);
  screens.update(dt, still());

  stats.work.push(performance.now() - started);
  stats.gap.push(elapsed);
  if (stats.work.length > 900) {
    stats.work.shift();
    stats.gap.shift();
  }
}

function draw(state, dt, now) {
  const playing = app.mode === 'jogando';
  if (playing) {
    const dir = keys.direction();
    if ((dir.x || dir.y) && app.cursor.on) {
      app.cursor.x = Math.max(2, Math.min(level.w - 2, app.cursor.x + (dir.x * CURSOR_SPEED * dt) / 1000));
      app.cursor.y = Math.max(2, Math.min(level.h - 2, app.cursor.y + (dir.y * CURSOR_SPEED * dt) / 1000));
      app.cursor.target = null;
      follow(app.cursor.x, app.cursor.y);
    }
  }

  let center = app.center;
  if (!app.game && view.pans) {
    // no menu estreito a câmera passeia devagar pelo bairro
    center = still() ? center : { x: level.w / 2 + Math.sin(now / 9000) * (level.w / 3), y: level.h / 2 };
  }
  const clamped = clampCenter(view, level, center);
  origin = clamped.origin;

  let hover = null;
  let cursor = null;
  if (playing && app.endsIn === null) {
    if (app.cursor.on) {
      cursor = app.cursor;
      const selection = cursor.target;
      const refreshed = refreshTarget(state, selection);
      if (refreshed) {
        cursor.target = refreshed;
        if (refreshed.actorId !== undefined) {
          cursor.x = refreshed.x;
          cursor.y = refreshed.y;
          follow(cursor.x, cursor.y);
        }
      }
      // Alvo que sumiu continua cancelado até a próxima escolha explícita, não usa uma dose em outro civil.
      hover = selection ? refreshed : findTarget(state, cursor.x, cursor.y, 11, app.aim);
    } else if (app.pointer) {
      const at = clientToWorld(view, origin, box, app.pointer.x, app.pointer.y);
      hover = findTarget(state, at.x, at.y, hitRadius('mouse'), app.aim);
    }
  }
  const actionable = hover && (hover.kind === 'civil' ? state.doses > 0 : !['lure', 'trail'].includes(hover.kind) || hover.ok);
  canvas.style.cursor = actionable ? 'pointer' : app.aim && playing ? 'crosshair' : view.pans && playing ? 'grab' : 'default';

  const landscape = view.backW > view.backH;
  const scrim = landscape ? 'side' : 'bands';
  scene.draw(screenCtx, {
    view,
    origin,
    state,
    prev: app.prev,
    alpha: app.mode === 'jogando' || !app.game ? app.acc / STEP : 1,
    dark: state.dark.map((left, i) => !level.noBlackout && (left > 0 || (!app.game && app.demo.dark[i] > 0))),
    hover,
    cursor,
    reduced: still(),
    markOffscreen: playing,
    scrim: app.game ? null : scrim,
  });
  if (playing) {
    powers.update(state, app.aim);
    coach(now);
    offerFinish();
  }
}

// Gancho para o teste de fumaça, só com ?debug na URL. Lê o estado; não o altera.
if (new URLSearchParams(location.search).has('debug')) {
  window.__bio = {
    get mode() { return app.mode; },
    get game() { return app.game; },
    get seed() { return app.seed; },
    get view() { return view; },
    get center() { return app.center; },
    get save() { return save; },
    get gained() { return app.gained; },
    get speed() { return app.speed; },
    get aim() { return app.aim; },
    get lang() { return getLang(); },
    get tag() { return null; },
    get target() { return app.cursor.target; },
    stats,
    client: (x, y) => worldToClient(view, origin, box, x, y),
    sectorAt: (x, y) => sectorAt(level, x, y),
    /** acelera o relógio do mesmo laço, para o teste chegar ao fim da fase sem esperar */
    warp(speed) { app.speed = speed; },
    get scene() { return scene; },
    get level() { return level; },
  };
}

await installFont().catch((error) => console.warn('Pixel font unavailable:', error.message));
$('arranque').remove();
$('b-pausa').firstElementChild.src = iconURL('pause');
resize();
app.demo = newDemo();
updateCampaign();
powers.relabel();
applySettings();
screens.menu(save, level);
enter('menu');
requestAnimationFrame(frame);
