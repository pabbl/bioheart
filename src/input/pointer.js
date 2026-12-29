// Toque e arrasto não se confundem: só vira arrasto depois de passar a folga, e arrasto nunca aciona.

const SLOP = { mouse: 5, pen: 8, touch: 12 };

export function bindPointer(el, { hover, tap, pan, leave, cancel }) {
  let press = null;

  el.addEventListener('pointerdown', (e) => {
    if (!e.isPrimary) {
      if (press) press.cancelled = true; // segundo dedo: não é toque
      return;
    }
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    press = { id: e.pointerId, x: e.clientX, y: e.clientY, lastX: e.clientX, lastY: e.clientY, dragging: false, cancelled: false };
    el.setPointerCapture(e.pointerId);
  });

  el.addEventListener('pointermove', (e) => {
    if (!press || e.pointerId !== press.id) {
      if (e.pointerType === 'mouse') hover(e.clientX, e.clientY);
      return;
    }
    if (press.cancelled) return;
    if (!press.dragging && Math.hypot(e.clientX - press.x, e.clientY - press.y) > SLOP[e.pointerType]) press.dragging = true;
    if (press.dragging) pan(e.clientX - press.lastX, e.clientY - press.lastY);
    else if (e.pointerType === 'mouse') hover(e.clientX, e.clientY);
    press.lastX = e.clientX;
    press.lastY = e.clientY;
  });

  el.addEventListener('pointerup', (e) => {
    if (!press || e.pointerId !== press.id) return;
    const { dragging, cancelled, x, y } = press;
    press = null;
    const moved = Math.hypot(e.clientX - x, e.clientY - y) > SLOP[e.pointerType];
    if (!dragging && !cancelled && !moved) tap(e.clientX, e.clientY, e.pointerType);
  });

  const clear = () => { press = null; };
  el.addEventListener('pointercancel', clear);
  el.addEventListener('lostpointercapture', e => {
    if (e.pointerId === press?.id) clear();
  });
  el.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse') leave(); });
  el.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    if (press) return; // toque longo no Android: o gesto ainda vai terminar no pointerup
    cancel(); // botão direito desarma a mira
  });
  return clear;
}
