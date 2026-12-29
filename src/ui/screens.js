// Telas sobre a cidade: menu, como jogar, melhorias, pausa, resultado e a gaveta de evoluções.
import { implantIcon } from '../render/implants.js';
import { specialPortrait } from '../render/specimens.js';
import { paintFeed, FEED_W, FEED_H } from '../render/stage-feed.js';
import { createTitle, TITLE_W, TITLE_H } from './title.js';
import { createCameraFeed } from './camera-feed.js';
import { drawRule, drawCitizen } from './demos.js';
import { t, td } from './i18n.js';
import { abilityName, powerIconURL, ABILITY_KEYS } from './powers.js';
import { ABILITIES, SPECIALS } from '../sim/catalogo.js';
import { RULES, ZOMBIE } from '../sim/config.js';
import { LEVELS } from '../levels/index.js';

const NAMES = ['menu', 'fases', 'como', 'melhorias', 'configuracoes', 'pausa', 'resultado', 'evoluir'];

export function createScreens(doc, { onAction }) {
  const $ = (id) => doc.getElementById(id);
  const sections = Object.fromEntries(NAMES.map((n) => [n, $(n)]));
  const title = createTitle($('letreiro'));
  const camera = createCameraFeed($('camera-original'), $('camera-specimen'), $('camera-number'));
  const citizens = [...doc.querySelectorAll('[data-tipo]')];
  const permanentHeading = doc.createElement('h3');
  permanentHeading.className = 'loja-secao';
  $('lista-melhorias').before(permanentHeading);
  const specialLead = doc.createElement('p');
  specialLead.className = 'loja-especial-intro';
  $('lista-especiais')?.before(specialLead);
  // O antigo placar por estrelas não é mais exibido: a campanha é a progressão pública.
  if ($('postes')) $('postes').hidden = true;
  const progress = doc.createElement('ol');
  progress.className = 'resultado-campanha';
  progress.setAttribute('aria-hidden', 'true');
  $('resultado-texto').after(progress);
  let open = null;
  let result = null;
  let time = 0;
  /** Lista de missões com marca de cumprida; o estado também vai em texto para leitor de tela. */
  const paintMissions = (box, missions) => {
    if (!box) return;
    box.replaceChildren(...missions.map(({ id, n, done }) => {
      const li = doc.createElement('li');
      li.className = done ? 'cumprida' : '';
      li.textContent = t(`mission.${id}`, n);
      const status = doc.createElement('span');
      status.className = 'so-leitor';
      status.textContent = ', ' + t(done ? 'mission.done' : 'mission.open');
      li.append(status);
      return li;
    }));
  };
  let feeds = []; // imagens da tela Fases à espera de pintura, uma por quadro

  doc.addEventListener('click', (e) => {
    const button = e.target.closest('[data-acao]');
    if (button && !button.disabled) onAction(button.dataset.acao, button.dataset.id, button.dataset);
  });
  // setas também percorrem as opções da tela aberta
  doc.addEventListener('keydown', (e) => {
    if (!open) return;
    const forward = e.code === 'ArrowDown' || (open === 'fases' && e.code === 'ArrowRight');
    if (!forward && e.code !== 'ArrowUp' && !(open === 'fases' && e.code === 'ArrowLeft')) return;
    if (open === 'como' || e.target?.matches?.('input[type=range]')) return; // texto e sliders usam setas nativas
    const list = [...sections[open].querySelectorAll('button:not(:disabled)')].filter((b) => b.getClientRects().length);
    if (!list.length) return;
    const step = forward ? 1 : -1;
    const at = list.indexOf(doc.activeElement);
    list[(at + step + list.length) % list.length].focus();
    e.preventDefault();
  });

  function fitTitle() {
    const landscape = window.innerWidth > window.innerHeight;
    const short = window.innerHeight <= 520;
    const share = landscape ? (short ? 0.46 : 0.5) : 0.58;
    const k = Math.min((window.innerWidth * share) / TITLE_W, (window.innerHeight * (short ? 0.34 : 0.28)) / TITLE_H);
    // passo inteiro em pixels do aparelho: segue nítido e não pula de 40% para 60% no celular
    const dpr = window.devicePixelRatio || 1;
    title.resize(Math.max(1, Math.floor(k * dpr) / dpr));
  }
  window.addEventListener('resize', fitTitle);
  fitTitle();

  return {
    get open() { return open; },
    show(name) {
      open = name;
      time = 0;
      for (const [key, el] of Object.entries(sections)) el.hidden = key !== name;
      if (!name) return;
      if (name === 'menu') camera.reset();
      sections[name].scrollTop = 0;
      sections[name].querySelector('[data-foco]')?.focus({ preventScroll: true });
    },
    settings({ sound, motion, systemReduced }) {
      for (const el of doc.querySelectorAll('[data-rotulo="som"]')) el.textContent = t(sound ? 'sound.off' : 'sound.on');
      for (const el of doc.querySelectorAll('[data-rotulo="movimento"]')) {
        el.textContent = t(systemReduced ? 'motion.system' : motion ? 'motion.reduce' : 'motion.restore');
        el.disabled = systemReduced;
      }
    },
    menu(save, level) {
      const name = td('levels', level.id, 'name', level.name);
      if ($('recorde')) $('recorde').textContent = name;
    },
    missions(list) { paintMissions($('pausa-missoes'), list); },
    stages(list, mode = 'campanha', nightmare = false) {
      $('modos-fases').hidden = !nightmare;
      sections.fases.classList.toggle('pesadelo', mode === 'pesadelo');
      for (const button of $('modos-fases').querySelectorAll('button')) button.setAttribute('aria-pressed', String(button.dataset.id === mode));
      const done = list.filter((stage) => stage.state === 'vencida').length;
      $('fases-progresso').textContent = t('stages.progress', done, list.length);
      const focus = list.find((stage) => stage.state === 'atual') ?? list[0];
      feeds = [];
      $('lista-fases').replaceChildren(...list.map((stage, i) => {
        const { level, state, record } = stage;
        const text = (className, content) => {
          const span = doc.createElement('span');
          span.className = className;
          span.textContent = content;
          return span;
        };
        const button = doc.createElement('button');
        button.type = 'button';
        button.className = `fase ${state}`;
        button.dataset.acao = 'jogar-fase';
        button.dataset.id = level.id;
        button.disabled = state === 'fechada';
        button.toggleAttribute('data-foco', stage === focus);
        const feed = doc.createElement('canvas');
        feed.width = FEED_W;
        feed.height = FEED_H;
        feed.setAttribute('aria-hidden', 'true');
        feeds.push(() => paintFeed(feed, stage));
        const total = level.civilians.reduce((sum, group) => sum + group.count, 0);
        button.append(
          feed,
          text('fase-numero', String(i + 1).padStart(2, '0')),
          text('fase-estado', t(`stages.${state}`)),
          text('fase-nome', td('levels', level.id, 'name', level.name)),
          text('fase-dado', state === 'fechada' ? t('stages.unlock') : t('stages.goal', level.stars[0], total)),
        );
        if (state !== 'fechada') button.append(text('fase-dado', t('stages.boss', t(`boss.${level.boss.id}`))));
        if (record) button.append(text('fase-dado fase-recorde', t('stages.record', record)));
        if (state !== 'fechada') {
          for (const { id, n } of level.missions) {
            const done = stage.missions.includes(id);
            const line = text(`fase-dado fase-missao${done ? ' cumprida' : ''}`, t(`mission.${id}`, n));
            line.append(text('so-leitor', ', ' + t(done ? 'mission.done' : 'mission.open')));
            button.append(line);
          }
        }
        const item = doc.createElement('li');
        item.append(button);
        return item;
      }));
    },
    how(level, back) {
      // Apagões são instruções de mapas que ainda permitem cortes.
      for (const el of sections.como.querySelectorAll('.regra-central, [data-t="how.cut"], [data-t="how.cutText"]')) {
        el.hidden = !!level.noBlackout;
      }
      $('como-meta').textContent = t('how.goalText', level.stars[0], level.refundEvery);
      $('como-dinheiro').textContent = t('how.moneyText', RULES.dropValue, RULES.dropSeconds);
      $('como-poderes').replaceChildren(...ABILITIES.map((ability) => {
        const line = doc.createElement('div');
        line.className = 'tutorial-poder';
        const image = doc.createElement('img');
        image.alt = '';
        image.src = powerIconURL(ability.id);
        const copy = doc.createElement('div');
        const name = doc.createElement('strong');
        name.textContent = abilityName(ability.id);
        const detail = doc.createElement('p');
        detail.textContent = td('abilities', ability.id, 'text', ability.text);
        copy.append(name, detail);
        const cost = doc.createElement('span');
        cost.className = 'tutorial-custo';
        cost.textContent = `R$ ${ability.cost}`;
        const key = doc.createElement('kbd');
        key.textContent = ABILITY_KEYS[ability.id];
        cost.append(key);
        line.append(image, copy, cost);
        return line;
      }));
      // Dados base, antes de uma mutação ou melhoria. Mantém o catálogo em sincronia com a simulação.
      for (const row of sections.como.querySelectorAll('.elenco li')) {
        const kind = ZOMBIE[row.querySelector('canvas:last-of-type')?.dataset.tipo];
        const copy = row.querySelector('p');
        if (!kind || !copy) continue;
        let stats = copy.querySelector('.tipo-status');
        if (!stats) {
          stats = doc.createElement('span');
          stats.className = 'tipo-status';
          copy.append(doc.createElement('br'), stats);
        }
        stats.textContent = t('how.typeStats', kind.speed, Math.round(kind.life / RULES.fatigue * 10) / 10);
      }
      sections.como.querySelector('[data-acao="voltar"]').textContent = t(back === 'pausa' ? 'how.backPause' : 'how.backMenu');
      sections.como.querySelector('[data-acao="jogar"]').hidden = back === 'pausa';
    },
    upgrades(save, list, back, message = '') {
      $('caixa').textContent = `R$ ${save.money}`;
      permanentHeading.textContent = t('upgrades.permanentTitle');
      specialLead.textContent = t('special.lead');
      $('aviso-melhorias').textContent = message;
      sections.melhorias.querySelector('[data-acao="voltar"]').textContent = t(back === 'resultado' ? 'upgrades.backResult' : 'upgrades.backMenu');
      $('lista-melhorias').replaceChildren(...list.map((upgrade) => {
        const level = save.upgrades[upgrade.id];
        const upgradeName = td('upgrades', upgrade.id, 'name', upgrade.name);
        const li = doc.createElement('li');
        const info = doc.createElement('div');
        const h = doc.createElement('h3');
        h.textContent = upgradeName;
        const p = doc.createElement('p');
        p.textContent = td('upgrades', upgrade.id, 'text', upgrade.text);
        const icon = doc.createElement('img');
        icon.src = implantIcon(upgrade.id);
        icon.alt = '';
        info.className = 'implante';
        info.append(icon, h, p);
        li.classList.toggle('completo', level === upgrade.cost.length);
        const fuses = doc.createElement('span');
        fuses.className = 'fusiveis';
        const rank = doc.createElement('small');
        rank.textContent = level + '/' + upgrade.cost.length;
        fuses.append(rank);
        fuses.setAttribute('role', 'img');
        fuses.setAttribute('aria-label', t('upgrades.level', level, upgrade.cost.length));
        for (let i = 0; i < upgrade.cost.length; i++) {
          const step = doc.createElement('i');
          step.className = i < level ? 'nivel-ativo' : 'nivel-vazio';
          fuses.append(step);
        }
        const button = doc.createElement('button');
        button.type = 'button';
        button.className = 'botao';
        button.dataset.acao = 'comprar';
        button.dataset.id = upgrade.id;
        button.dataset.rank = String(level);
        button.dataset.generation = String(save.campaignGeneration);
        const cost = upgrade.cost[level];
        if (cost === undefined) {
          button.textContent = t('upgrades.max');
          button.disabled = true;
        } else if (cost > save.money) {
          button.textContent = t('upgrades.missing', cost - save.money);
          const price = doc.createElement('small');
          price.textContent = 'R$ ' + cost;
          h.append(price);
          button.disabled = true;
          button.setAttribute('aria-label', t('upgrades.missingLabel', cost - save.money, upgradeName));
        } else {
          button.textContent = t('upgrades.buy', cost);
          button.setAttribute('aria-label', t('upgrades.buyLabel', upgradeName, cost));
        }
        li.append(info, fuses, button);
        return li;
      }));

      const specialList = $('lista-especiais');
      if (!specialList) return;
      const { unlocked = [], equipped = null } = save.specials ?? {};
      specialList.replaceChildren(...SPECIALS.map((entry) => {
        const owned = unlocked.includes(entry.id);
        const selected = owned && equipped === entry.id;
        const name = td('specials', entry.id, 'name', entry.name);
        const item = doc.createElement('li');
        item.className = 'loja-especial';
        item.classList.toggle('equipado', selected);
        item.classList.toggle('liberado', owned);
        item.dataset.special = entry.id;

        const portrait = doc.createElement('div');
        portrait.className = 'especial-retrato';
        const img = doc.createElement('img');
        img.alt = ''; // nome e descrição visíveis ao lado retratam a mesma unidade
        img.src = specialPortrait(entry.id);
        portrait.append(img);

        const info = doc.createElement('div');
        info.className = 'especial-info';
        const badge = doc.createElement('span');
        badge.className = 'especial-estado';
        badge.textContent = t(selected ? 'special.equipped' : owned ? 'special.unlocked' : 'special.locked');
        const heading = doc.createElement('h4');
        heading.textContent = name;
        const description = doc.createElement('p');
        description.textContent = td('specials', entry.id, 'text', entry.text);
        info.append(badge, heading, description);
        if (!owned) {
          const price = doc.createElement('strong');
          price.className = 'especial-preco';
          price.textContent = entry.boss ? t('special.fromBoss', td('levels', entry.boss, 'name', LEVELS.find((l) => l.id === entry.boss).name)) : `R$ ${entry.cost}`;
          info.append(price);
        }

        const action = doc.createElement('button');
        action.type = 'button';
        action.className = 'botao especial-acao';
        action.dataset.acao = owned ? 'equipar-especial' : 'comprar-especial';
        action.dataset.generation = String(save.campaignGeneration);
        action.dataset.id = selected ? 'normal' : entry.id;
        const missing = !owned && (!!entry.boss || save.money < entry.cost);
        action.disabled = missing;
        action.textContent = selected ? t('special.unequip') : owned ? t('special.equip')
          : entry.boss ? t('special.locked') : missing ? t('upgrades.missing', entry.cost - save.money) : t('special.buy', entry.cost);
        action.setAttribute('aria-label', `${name}: ${action.textContent}`);
        item.append(portrait, info, action);
        return item;
      }));
    },
    result(data) {
      result = { ...data };
      time = 0;
      this.retell();
    },
    /** Reescreve o resultado no idioma atual. */
    retell() {
      if (!result) return;
      const { status, gained, money, saved, cordon, nextLevel, campaignFinished } = result;
      const won = status === 'won';
      const position = result.campaignPosition ?? 1;
      const total = result.campaignTotal ?? 1;
      sections.resultado.classList.toggle('resultado-vitoria', won);
      sections.resultado.classList.toggle('resultado-derrota', !won);
      $('resultado-titulo').textContent = t(won ? campaignFinished ? result.level?.nightmare ? 'nightmare.complete' : 'result.complete' : 'result.won' : 'result.lost');
      $('resultado-texto').textContent = t('result.campaign', position, total);
      progress.replaceChildren(...Array.from({ length: total }, (_, i) => {
        const stage = doc.createElement('li');
        stage.textContent = String(i + 1).padStart(2, '0');
        stage.className = i < position - 1 || (i === position - 1 && won) ? 'feito' : i === position - 1 ? 'atual' : 'pendente';
        return stage;
      }));
      $('resultado-dica').hidden = won;
      $('resultado-dica').textContent = won ? '' : t(cordon ? 'result.tipCordon' : 'result.tipLost');
      paintMissions($('resultado-missoes'), won ? result.missions ?? [] : []);
      const prize = $('resultado-premio');
      if (prize) {
        const news = [result.recruit && t('result.recruit', t(`boss.${result.recruit}`)), result.nightmareUnlocked && t('result.nightmare')].filter(Boolean);
        prize.hidden = !news.length;
        prize.textContent = news.join(' ');
      }
      this.balance(gained, money);
      $('resultado-aviso').textContent = saved ? '' : t('result.refused');

      const repeat = $('b-denovo');
      const next = $('b-proxima');
      const advance = !!(won && nextLevel && next);
      repeat.textContent = t(won ? 'result.again' : 'result.retry');
      repeat.classList.toggle('principal', !advance);
      repeat.toggleAttribute('data-foco', !advance);
      if (next) {
        next.hidden = !advance;
        next.toggleAttribute('data-foco', advance);
        if (advance) next.textContent = t('result.next', td('levels', nextLevel.id, 'name', nextLevel.name));
      }
    },
    balance(gained, money) {
      if (result) Object.assign(result, { gained, money });
      const amount = (key, value) => {
        const entry = doc.createElement('span');
        entry.className = 'resultado-valor';
        const label = doc.createElement('span');
        label.textContent = t(key);
        const strong = doc.createElement('strong');
        strong.textContent = value;
        entry.append(label, strong);
        return entry;
      };
      $('resultado-dinheiro').replaceChildren(
        amount('result.rewardLabel', `+R$ ${gained}`),
        amount('result.bankLabel', `R$ ${money}`),
      );
    },
    /** Animações das telas; dt em ms. */
    update(dt, still) {
      if (!open) return;
      time += dt;
      if (open === 'menu') {
        title.update(dt, still);
        camera.update(dt, still);
      }
      else if (open === 'fases') feeds.shift()?.();
      else if (open === 'como') {
        const t = still ? 900 : time;
        if (!sections.como.querySelector('.regra-central').hidden) {
          drawRule($('demo-aceso'), false, t);
          drawRule($('demo-breu'), true, t);
        }
        citizens.forEach((c, i) => drawCitizen(c, c.dataset.tipo, i >> 1, still ? 0 : time));
      }
    },
  };
}
