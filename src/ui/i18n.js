// Idioma da interface. Padrão: o do navegador (pt* é português, o resto inglês);
// ?lang=pt|en força; a escolha no botão fica guardada numa chave só dela.
import pt from './strings/pt.js';
import en from './strings/en.js';

export const DICTS = { pt, en };
export const LANG_KEY = 'bioheart.lang';

let lang = 'pt';
export const getLang = () => lang;
export function setLang(code) {
  if (Object.hasOwn(DICTS, code)) lang = code;
}

export function detectLang(storage, search, browserLang) {
  const forced = new URLSearchParams(search).get('lang');
  if (Object.hasOwn(DICTS, forced)) return forced;
  try {
    const stored = storage.getItem(LANG_KEY);
    if (Object.hasOwn(DICTS, stored)) return stored;
  } catch { /* armazenamento bloqueado: segue o navegador */ }
  return /^pt\b/i.test(browserLang ?? '') ? 'pt' : 'en';
}

export function storeLang(storage) {
  try {
    storage.setItem(LANG_KEY, lang);
  } catch { /* sem armazenamento, vale só nesta visita */ }
}

/** Texto da interface. Entradas que são funções recebem os argumentos. */
export function t(key, ...args) {
  const entry = DICTS[lang][key] ?? DICTS.pt[key] ?? key;
  return typeof entry === 'function' ? entry(...args) : entry;
}

/** Texto que vem dos dados do jogo (em português): devolve a tradução por id, ou o original. */
export function td(table, id, field, original) {
  const text = DICTS[lang].data[table]?.[id]?.[field];
  if (text === undefined) return original;
  // os números ({}) saem do original, que é quem acompanha o equilíbrio do jogo
  const numbers = original.match(/\d+/g) ?? [];
  let i = 0;
  return text.replace(/\{\}/g, () => numbers[i++]);
}

/** Textos fixos do HTML. O conteúdo é nosso, por isso data-t-html pode trazer marcação. */
export function applyDom(doc) {
  doc.documentElement.lang = t('htmlLang');
  doc.querySelector('meta[name="description"]').content = t('meta.description');
  for (const el of doc.querySelectorAll('[data-t]')) el.textContent = t(el.dataset.t);
  for (const el of doc.querySelectorAll('[data-t-html]')) el.innerHTML = t(el.dataset.tHtml);
  for (const el of doc.querySelectorAll('[data-t-aria]')) el.setAttribute('aria-label', t(el.dataset.tAria));
}
