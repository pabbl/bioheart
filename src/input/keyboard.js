// Teclado da partida. Com o bairro em foco, Tab troca de alvo e Shift+Tab vai para o painel; fora dele, navega como sempre.

const ABILITIES = { KeyZ: 'isca', KeyX: 'estouro', KeyC: 'pane', KeyB: 'rastro' };

const MOVES = {
  ArrowLeft: [-1, 0], KeyA: [-1, 0], ArrowRight: [1, 0], KeyD: [1, 0],
  ArrowUp: [0, -1], KeyW: [0, -1], ArrowDown: [0, 1], KeyS: [0, 1],
};

export function bindKeyboard(playfield, game) {
  const held = new Set();

  window.addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.code === 'KeyM' && !e.repeat) {
      game.mute();
      return;
    }
    if (!game.playing()) return;
    const onField = document.activeElement === playfield || document.activeElement === document.body;
    const digit = /^(?:Digit|Numpad)([1-9])$/.exec(e.code);
    if (MOVES[e.code]) {
      if (!e.repeat) game.nudge(...MOVES[e.code]);
      held.add(e.code);
    } else if ((e.code === 'Enter' || e.code === 'NumpadEnter' || e.code === 'Space') && onField) {
      if (!e.repeat) game.apply();
    } else if (e.code === 'Tab' && document.activeElement === playfield) {
      if (e.shiftKey) game.leave(); // Shift+Tab sai do bairro para os botões do painel
      else game.cycle(1);
    } else if (digit) {
      if (!e.repeat) game.cut(Number(digit[1]) - 1);
    } else if (e.code === 'KeyP') {
      if (!e.repeat) game.pause();
    } else if (e.code === 'Escape') {
      if (!e.repeat) game.escape();
    } else if (ABILITIES[e.code]) {
      if (!e.repeat) game.ability(ABILITIES[e.code]);
    } else if (e.code === 'KeyG') {
      if (!e.repeat) game.special();
    } else if (e.code === 'KeyV') {
      if (!e.repeat) game.evolutions();
    } else if (e.code === 'KeyR') {
      if (!e.repeat) game.restart();
    } else if (e.code === 'KeyF') {
      if (!e.repeat) game.speed();
    } else if (e.code === 'KeyE') {
      if (!e.repeat) game.finish();
    } else return;
    e.preventDefault();
  });

  window.addEventListener('keyup', (e) => held.delete(e.code));
  window.addEventListener('blur', () => held.clear());

  return {
    clear: () => held.clear(),
    /** Direção das setas seguradas, para o cursor andar a cada quadro. */
    direction() {
      let x = 0;
      let y = 0;
      for (const code of held) {
        x += MOVES[code][0];
        y += MOVES[code][1];
      }
      return { x: Math.sign(x), y: Math.sign(y) };
    },
  };
}
