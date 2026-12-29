// Painel do quadro de força. Só escreve no DOM quando o número muda.
import { iconURL } from '../render/sprites.js';
import { t } from './i18n.js';

// Apenas faixas visuais de progresso (os valores reais continuam vindo da simulação).
const intensity = (percent) => percent >= 75 ? 'critica' : percent >= 50 ? 'alta' : percent >= 25 ? 'media' : 'baixa';

export function createHud(doc) {
  const $ = (id) => doc.getElementById(id);
  const cuts = $('disjuntores');
  const doses = $('ampolas');
  const fill = $('barra-cheia');
  const bar = $('barra');
  const marks = $('marcos');
  const contagionBox = $('grupo-contagio');
  const alertBox = $('grupo-alerta');
  const alertBar = $('alerta');
  let slots = { cuts: 0, doses: 0 };
  let shown = '';
  let money = null;
  let receiptTimer;
  const wallet = $('grupo-saldo');
  const receipt = doc.createElement('span');
  receipt.className = 'recibo';
  receipt.setAttribute('aria-hidden', 'true'); // o saldo abaixo já informa o total
  receipt.hidden = true;
  wallet.append(receipt);
  const clearReceipt = () => {
    clearTimeout(receiptTimer);
    receipt.hidden = true;
    wallet.classList.remove('ganhou');
  };

  const icons = (container, total, on, names) => {
    while (container.children.length < total) {
      const img = doc.createElement('img');
      img.alt = '';
      container.append(img);
    }
    while (container.children.length > total) container.lastChild.remove();
    [...container.children].forEach((img, i) => {
      const name = names[i < on ? 0 : 1];
      if (img.dataset.icon !== name) {
        img.dataset.icon = name;
        img.src = iconURL(name);
      }
    });
  };

  const bump = (el, cls) => {
    el.classList.remove(cls);
    void el.offsetWidth;
    el.classList.add(cls);
  };

  return {
    setup(state) {
      slots = { cuts: state.cuts, doses: state.doses };
      shown = '';
      money = null;
      clearReceipt();
      marks.replaceChildren(...state.level.stars.map((goal) => {
        const mark = doc.createElement('b');
        // A legenda CSS já usa data-goal; duplicar como texto transparente vazava da barra.
        mark.style.left = `clamp(1px, ${(goal / Math.max(1, state.totalCivilians)) * 100}%, calc(100% - 2px))`;
        mark.dataset.goal = goal;
        return mark;
      }));
      bar.setAttribute('aria-valuemax', state.totalCivilians);
      this.update(state);
    },
    /** Troca de idioma: força a reescrita dos textos. */
    refresh(state) {
      shown = '';
      this.update(state);
    },
    update(state) {
      const alert = Math.min(100, Math.floor(state.alert * 100));
      const key = `${state.cuts}|${state.doses}|${state.converted}|${state.money}|${alert}`;
      if (key === shown) return;
      shown = key;
      slots.cuts = Math.max(slots.cuts, state.cuts);
      slots.doses = Math.max(slots.doses, state.doses);
      icons(cuts, slots.cuts, state.cuts, ['breakerOn', 'breakerOff']);
      icons(doses, slots.doses, state.doses, ['doseFull', 'doseEmpty']);
      $('cortes-texto').textContent = `: ${state.cuts}`;
      $('doses-texto').textContent = `: ${state.doses}`;
      $('saldo').textContent = `R$ ${state.money}`;
      if (money !== null && state.money !== money) {
        clearReceipt();
        if (state.money > money) {
          receipt.textContent = `+R$ ${state.money - money}`;
          receipt.hidden = false;
          bump(wallet, 'ganhou');
          receiptTimer = setTimeout(clearReceipt, 1100);
        }
      }
      money = state.money;
      $('conta').textContent = t('hud.count', state.converted, state.totalCivilians);
      const convertedPercent = (state.converted / Math.max(1, state.totalCivilians)) * 100;
      fill.style.width = `${convertedPercent}%`;
      contagionBox.dataset.intensidade = intensity(convertedPercent);
      const met = state.converted >= state.level.stars[0];
      contagionBox.dataset.meta = met ? 'batida' : 'pendente';
      bar.dataset.metaLabel = met ? t('finish.goalReached') : '';
      alertBox.dataset.intensidade = intensity(alert);
      bar.setAttribute('aria-valuenow', state.converted);
      bar.setAttribute('aria-valuetext', t('hud.countText', state.converted, state.totalCivilians, state.level.stars[0])
        + (met ? ' · ' + bar.dataset.metaLabel : ''));
      for (const mark of marks.children) mark.classList.toggle('batido', state.converted >= Number(mark.dataset.goal));
      $('alerta-valor').textContent = `${alert}%`;
      $('alerta-cheio').style.width = `${alert}%`;
      alertBar.setAttribute('aria-valuenow', alert);
      alertBox.classList.toggle('alto', alert >= 75);
    },
    /** Balança o grupo que recusou a ação. */
    refuse(id) {
      bump($(id), 'recusa');
    },
  };
}
