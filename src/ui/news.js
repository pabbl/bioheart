// Faixa de manchetes. Uma por vez; a mais importante não é atropelada logo em seguida.
const HOLD = 2600;
const READ_TIME = 1500;

// Varia o boletim sem puxar aleatoriedade da simulação nem mudar o texto ao redesenhar.
export function localReport(seed, reports) {
  let hash = 0;
  for (const letter of String(seed)) hash = (hash * 31 + letter.charCodeAt(0)) >>> 0;
  return reports[hash % reports.length];
}

// O setor ou a cidade vêm do mapa ativo, nunca de uma etiqueta genérica.
export function cityReport(place, report) {
  return typeof place === 'string' && place.length > 0 ? `${place}: ${report}` : report;
}

export function createNews(box) {
  const text = box.querySelector('p');
  let weight = 0;
  let since = -Infinity;

  const show = (message) => {
    text.textContent = message;
    box.classList.remove('nova');
    void box.offsetWidth;
    box.classList.add('nova');
  };

  return {
    push(message, level = 1) {
      const now = performance.now();
      const age = now - since;
      if (level < weight && age < HOLD) return;
      if (level === weight && level < 3 && age < READ_TIME) return;
      weight = level;
      since = now;
      show(message);
    },
    reset(message) {
      weight = 0;
      since = -Infinity;
      show(message);
    },
  };
}
