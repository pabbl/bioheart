// Troca de tela como queda de energia: apaga piscando, troca no escuro, volta piscando.

export function createTransition(overlay) {
  let timers = [];
  let pending = null;

  const finish = () => {
    timers.forEach(clearTimeout);
    timers = [];
    overlay.classList.remove('ativo');
    const swap = pending;
    pending = null;
    swap?.();
  };

  return {
    run(swap, still) {
      if (pending) return; // o usuário pode pressionar Enter duas vezes durante a transição
      finish(); // encerra apenas a animação de uma troca já executada
      if (still) {
        swap();
        return;
      }
      pending = swap;
      void overlay.offsetWidth; // reinicia a animação
      overlay.classList.add('ativo');
      timers = [
        setTimeout(() => {
          const now = pending;
          pending = null;
          now?.();
        }, 250),
        setTimeout(() => overlay.classList.remove('ativo'), 580),
      ];
    },
  };
}
