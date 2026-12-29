// Barra de habilidades e gaveta de evoluções. Só mostram o estado; quem compra é a simulação.
import { ABILITIES, EVOLUTIONS } from '../sim/catalogo.js';
import { TICK_RATE } from '../sim/index.js';
import { specialAvailable } from '../sim/infection.js';
import { t, td } from './i18n.js';
import { drawCitizen } from './demos.js';

export const ABILITY_KEYS = { isca: 'Z', estouro: 'X', pane: 'C', rastro: 'B' };
const BRANCHES = ['contagio', 'corpo', 'rua'];

// Original 12 px field-stamps: howling skull, rupturing skull, horde in motion and culture dish.
// The few filled cells keep their outlines even on the 18 px touch controls.
const INK = { v: '#b52e42', r: '#ff7770', b: '#f5d6a6', m: '#bc8056', g: '#c5d98d', d: '#59765b', y: '#f5bc65' };
const PLATES = {
  isca:     ['..ggg.......', '.ggggd...y..', 'gggggdd...y.', 'ggbb.dd.yy..', 'ggbbdgd.....', '.gggddbby...', '.ggddbbbyyy.', '.ddggdd.....', '..dggdbbyy..', '..ddgd...y..', '...ddd......', '............'],
  estouro:  ['.r.......v..', '..v..rr...r.', '...rrbbrr...', '..rbbbrbrr..', 'v.bbbbrbbb.v', '..bb..rb.b..', '..rb..rv.b..', '...rrbmrb...', '.r..b.b.b.r.', '...v.....v..', '.v........r.', '......v.....'],
  pane:     ['......gg....', 'y....gggd...', '.y...gbgdd..', '..y..ggrgd..', '...y..gdgd..', '..yy..ddd...', '.yyy..vvv...', '..yy.vvvvr..', '...y.vrvv.r.', '..y.vv.vv...', '.y..v..vv...', 'y......vv...'],
  rastro:   ['............','...gg..g....','..ggddg.....','..dgddg.....','...ddg..gg..','........gdg.','..g.....gdd.','.gdg.....dd.','.ddg.gg.....','..ddgddg....','....gdg.....','............'],
  special:  ['....bbbb....','...b....b...','..b.gggg.b..','..bgddggdb..','..bgdgggdb..','..bggggddb..','..bgvvggdb..','..bgvvggdb..','..bgdddddb..','..b.gggg.b..','...bbbbbb...','....dddd....'],
  evoluir:  ['....gggg....', '..ggddddgg..', '.gdggggdddg.', '.dggddrggdg.', 'gddggrrgdddg', 'gdggrrrrggdg', 'gddggrrggddg', 'gdddggrggddg', '.gdggddggdg.', '.gddggggddg.', '..ggddddgg..', '....gggg....'],
  contagio: ['............', '..bb...bb...', '.bbbbbbbbb..', 'bbmbbmbbmmb.', '.b..b...b...', '.b..b.......', '.........b..', '..b...b..b..', '..bbmbbmmb..', '...rbbbrr...', '....rvrr....', '......v.....'],
  corpo:    ['.....gg..g..', '..g..dg.dg.g', '..dg.dg.dgdg', '..dg.dg.dgdg', '..dg.gg.dgdd', '...ggggggdd.', '.g.dgggggdd.', '.dggggvggdd.', '..dggvrgdd..', '...ddggddd..', '....dggdd...', '....dddd....'],
  rua:      ['....yyyyyy..', '...ymmyyym..', '...ym..yb...', '...ym.......', '...ym...r...', '...ym..vvv..', '...ym..vrv..', '...ym.bbmbb.', '...ym.bbmbb.', '..myym......', '.mmmmmm.....', '............'],
};
const plateURL = (id) => {
  const paths = {};
  PLATES[id].forEach((row,y) => [...row].forEach((ink,x) => {
    if (INK[ink]) paths[ink] = (paths[ink] || '') + `M${x} ${y}h1v1h-1z`;
  }));
  const shapes = Object.entries(paths).map(([ink,d]) => `<path fill="${INK[ink]}" d="${d}"/>`).join('');
  return 'data:image/svg+xml,' + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 12 12" shape-rendering="crispEdges">${shapes}</svg>`);
};
const plates = Object.fromEntries(Object.keys(PLATES).map(id => [id,plateURL(id)]));
export const powerIconURL = id => plates[id];


export const abilityName = (id) => td('abilities', id, 'name', ABILITIES.find((a) => a.id === id).name);
export const evolutionName = (id) => td('evolutions', id, 'name', EVOLUTIONS.find((e) => e.id === id).name);

export function canEvolve(state, evolution) {
  return !state.evolved[evolution.id] && (!evolution.requires || state.evolved[evolution.requires]) && state.money >= evolution.cost;
}

/** O saldo já paga alguma coisa? */
export const affordable = (state) => EVOLUTIONS.some((e) => canEvolve(state, e))
  || ABILITIES.some((a) => state.money >= a.cost && !state.cooldown[a.id]);

export function createPowers(doc) {
  const $ = (id) => doc.getElementById(id);
  const el = (tag, className, text) => {
    const node = doc.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  };
  const button = (className, action, id) => {
    const node = el('button', className);
    node.type = 'button';
    node.dataset.acao = action;
    if (id) node.dataset.id = id;
    return node;
  };
  const icon = (name) => {
    const img = el('img');
    img.alt = '';
    img.src = powerIconURL(name);
    return img;
  };

  const bar = $('poderes');
  const slots = ABILITIES.map((ability) => {
    const node = button('poder', 'poder', ability.id);
    const name = el('span', 'nome');
    const price = el('span', 'preco', `R$ ${ability.cost}`);
    const veil = el('i', 'recarga');
    const wait = el('b', 'espera');
    node.dataset.atalho = ABILITY_KEYS[ability.id];
    node.append(icon(ability.id), name, price, veil, wait);
    bar.append(node);
    return { ability, node, name, veil, wait, shown: '' };
  });
  const special = button('poder especial', 'especial');
  const specialName = el('span', 'nome');
  const specialStatus = el('span', 'preco');
  special.dataset.atalho = 'G';
  special.hidden = true;
  special.append(icon('special'), specialName, specialStatus);
  bar.append(special);
  let specialShown = '';
  const evolve = button('poder evoluir', 'evoluir');
  const evolveName = el('span', 'nome');
  evolve.dataset.atalho = 'V';
  evolve.append(icon('evoluir'), evolveName);
  bar.append(evolve);

  // A loja mostra um único caixa, independente dos quatro poderes no HUD.
  const balanceNode = $('evo-saldo');
  const wallet = el('div', 'evo-carteira');
  const walletLabel = el('span', 'evo-carteira-rotulo');
  balanceNode.before(wallet);
  wallet.append(walletLabel, balanceNode);
  let lastShopState = null;
  let previousOwned = new Set();

  // Amostra visual genérica: não expõe nomes/especiais compráveis durante a partida.
  const specimen = el('aside', 'evo-amostra');
  const tube = el('div', 'evo-capsula');
  const sample = el('canvas');
  sample.width = 21; sample.height = 24;
  sample.setAttribute('aria-hidden', 'true');
  drawCitizen(sample, 'arrastado', 1, 0);
  tube.append(sample);
  const specimenInfo = el('div', 'evo-amostra-info');
  const specimenTitle = el('h3');
  const specimenLead = el('p');
  specimenInfo.append(specimenTitle, specimenLead);
  specimen.append(tube, specimenInfo);
  $('abas').before(specimen);

  // Poderes ficam nos atalhos do jogo; no laboratório o catálogo é somente consulta.
  const reference = el('details', 'evo-poder-catalogo');
  const referenceTitle = el('summary');
  const referenceList = el('ul');
  reference.append(referenceTitle, referenceList);
  $('ramos').after(reference);

  let branch = BRANCHES[0];
  let evolveShown = null;
  const tabs = BRANCHES.map((id) => {
    const tab = button('aba', 'ramo', id);
    tab.setAttribute('role', 'tab');
    $('abas').append(tab);
    return tab;
  });

  const showBranch = () => {
    for (const tab of tabs) tab.setAttribute('aria-selected', String(tab.dataset.id === branch));
    for (const column of $('ramos').children) column.classList.toggle('atual', column.dataset.ramo === branch);
  };

  return {
    /** @param {string|null} aim habilidade esperando o alvo */
    update(state, aim) {
      for (const slot of slots) {
        const { ability, node, veil, wait } = slot;
        const left = state.cooldown[ability.id] ?? 0;
        const secs = Math.ceil(left / TICK_RATE);
        const frenzy = ability.id === 'pane' ? Math.ceil((state.frenzyTicks ?? 0) / TICK_RATE) : 0;
        const poor = state.money < ability.cost;
        const picked = aim === ability.id;
        veil.style.transform = `scaleY(${left / (ability.cooldownSeconds * TICK_RATE)})`;
        const key = `${secs}|${poor}|${picked}|${frenzy}`;
        if (key === slot.shown) continue;
        slot.shown = key;
        wait.textContent = secs || frenzy ? `${frenzy || secs}s` : '';
        node.classList.toggle('frenesi-ativo', frenzy > 0);
        node.classList.toggle('sem-saldo', poor);
        node.classList.toggle('esperando', secs > 0);
        node.setAttribute('aria-pressed', String(picked));
        const status = frenzy ? t('power.frenzy', frenzy) : picked ? t('power.aiming') : secs ? t('power.cooling', secs) : poor ? t('power.poor') : t('power.ready');
        node.setAttribute('aria-label', t('power.label', abilityName(ability.id), ABILITY_KEYS[ability.id], ability.cost, status));
      }
      const equipped = !!state.specialId;
      const pending = (state.actors ?? []).some(a => a.role === 'civil' && a.specialCandidate && a.mode === 'incubating');
      const usable = equipped && specialAvailable(state);
      const aiming = aim === 'special';
      const specialKey = `${equipped}|${usable}|${pending}|${state.specialUsed}|${state.doses > 0}|${aiming}`;
      if (specialKey !== specialShown) {
        specialShown = specialKey;
        special.hidden = !equipped;
        special.disabled = !usable;
        special.classList.toggle('pronto', usable);
        special.setAttribute('aria-pressed', String(aiming));
        specialStatus.textContent = state.specialUsed ? t('special.spent') : pending ? t('special.pending')
          : state.doses <= 0 ? t('special.noDose') : t('special.readyShort');
        const status = aiming ? t('special.aim') : usable ? t('special.ready')
          : state.specialUsed ? t('special.spent') : pending ? t('special.pending') : t('special.noDose');
        special.setAttribute('aria-label', usable && !aiming ? status : `${t('special.activate')} (G). ${status}`);
        special.title = status;
      }
      const ready = EVOLUTIONS.some((e) => canEvolve(state, e));
      if (ready !== evolveShown) {
        evolveShown = ready;
        evolve.classList.toggle('pronto', ready);
        evolve.setAttribute('aria-label', t('hud.evolveLabel', ready));
      }
    },
    /** Nomes no idioma atual. */
    relabel() {
      for (const slot of slots) {
        slot.name.textContent = abilityName(slot.ability.id);
        slot.node.title = `${slot.name.textContent} [${ABILITY_KEYS[slot.ability.id]}] · ${td('abilities', slot.ability.id, 'text', slot.ability.text)}`;
        slot.shown = '';
      }
      specialName.textContent = t('special.activate');
      specialShown = '';
      evolveName.textContent = t('hud.evolve');
      walletLabel.textContent = t('hud.money');
      specimenTitle.textContent = t('evo.specimenTitle');
      specimenLead.textContent = t('evo.specimenLead');
      referenceTitle.textContent = t('evo.abilityCatalog');
      referenceList.replaceChildren(...ABILITIES.map(ability => {
        const row = el('li');
        const info = el('div');
        info.append(el('strong', '', abilityName(ability.id)), el('p', '', td('abilities', ability.id, 'text', ability.text)));
        row.append(icon(ability.id), info, el('span', 'evo-referencia-preco', `R$ ${ability.cost}`));
        return row;
      }));
      evolve.title = `${evolveName.textContent} [V] · ${t('evo.lead')}`;
      evolveShown = null;
      for (const tab of tabs) tab.textContent = t(`branch.${tab.dataset.id}`);
    },
    branch(id) {
      branch = id;
      showBranch();
    },
    /** Monta a gaveta de evoluções a partir do estado. */
    sheet(state, message = '') {
      balanceNode.textContent = `R$ ${state.money}`;
      const ownedNow = new Set(EVOLUTIONS.filter(e => state.evolved[e.id]).map(e => e.id));
      const sameMatch = state === lastShopState;
      const acquired = sameMatch ? [...ownedNow].filter(id => !previousOwned.has(id)) : [];
      if (!sameMatch) branch = BRANCHES.find(id => EVOLUTIONS.some(e => e.branch === id && canEvolve(state, e))) ?? BRANCHES[0];
      lastShopState = state;
      previousOwned = ownedNow;

      const note = $('evo-aviso');
      note.textContent = message || (acquired.length ? t('evo.purchased', acquired.map(evolutionName).join(', ')) : '');
      note.classList.toggle('compra-ok', !message && acquired.length > 0);
      $('ramos').replaceChildren(...BRANCHES.map((id) => {
        const column = el('div', 'ramo');
        column.dataset.ramo = id;
        const list = el('ol');
        const inBranch = EVOLUTIONS.filter((e) => e.branch === id);
        for (const evolution of inBranch) {
          const item = button('evo', 'evo', evolution.id);
          const owned = !!state.evolved[evolution.id];
          const locked = !owned && !!evolution.requires && !state.evolved[evolution.requires];
          const poor = !owned && !locked && state.money < evolution.cost;
          item.classList.toggle('ativa', owned);
          item.classList.toggle('travada', locked);
          item.classList.toggle('sem-saldo', poor);
          if (owned || locked || poor) item.setAttribute('aria-disabled', 'true');
          const status = owned ? t('evo.owned') : locked ? t('evo.locked', evolutionName(evolution.requires))
            : poor ? t('upgrades.missing', evolution.cost - state.money) : t('evo.buy');
          const extra = evolution.id === 'rastroDenso' && state.trailBonus === 1 ? 1
            : evolution.id === 'olfato' && state.senseBonus === 6 ? 6 : 0;
          item.append(
            el('span', 'evo-nome', evolutionName(evolution.id)),
            el('span', 'evo-preco', owned ? '' : t('evo.cost', evolution.cost)),
            el('span', 'evo-texto', extra ? t('evo.delta', extra) : td('evolutions', evolution.id, 'text', evolution.text)),
            el('span', 'evo-estado', status),
          );
          const li = el('li');
          li.append(item);
          list.append(li);
        }
        const header = el('h3', 'ramo-titulo');
        const count = inBranch.filter(e => state.evolved[e.id]).length;
        const level = el('small', 'ramo-registro', `${count}/${inBranch.length}`);
        level.setAttribute('aria-label', t('upgrades.level', count, inBranch.length));
        header.append(icon(id), el('span', '', t(`branch.${id}`)), level);
        column.append(header, list);
        return column;
      }));
      showBranch();
    },
  };
}
