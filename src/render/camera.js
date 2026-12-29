// Contas de tela, puras. "scale" é pixels do aparelho por pixel do mundo.

const MIN_CSS_PER_WORLD = 1.3; // abaixo disso um civil fica ilegível
const NARROW_ZOOM = 2.2;

export function layoutView(cssW, cssH, dpr, world) {
  const backW = Math.max(1, Math.round(cssW * dpr));
  const backH = Math.max(1, Math.round(cssH * dpr));
  const fit = Math.min(backW / world.w, backH / world.h);
  let scale;
  if (fit / dpr < MIN_CSS_PER_WORLD && backW / world.w < backH / world.h) {
    // tela estreita: aproxima e deixa arrastar
    scale = Math.max(fit, Math.min(NARROW_ZOOM * dpr, backH / world.h));
  } else {
    // escala inteira quando ela quase preenche o mesmo que a exata
    scale = Math.floor(fit) >= 1 && Math.floor(fit) / fit >= 0.85 ? Math.floor(fit) : fit;
  }
  const viewW = Math.ceil(backW / scale);
  const viewH = Math.ceil(backH / scale);
  return {
    dpr, backW, backH, scale, viewW, viewH,
    pans: viewW < world.w - 1 || viewH < world.h - 1,
  };
}

const axis = (center, view, size, pad) => (view >= size + pad * 2
  ? Math.round((size - view) / 2)
  : Math.round(Math.min(size + pad - view, Math.max(-pad, center - view / 2))));

/** Canto superior esquerdo da vista, em pixels do mundo. */
export function cameraOrigin(view, world, center) {
  return { x: axis(center.x, view.viewW, world.w, 6), y: axis(center.y, view.viewH, world.h, 6) };
}

/** Mantém o centro dentro do que a vista consegue mostrar, para o arrasto não "acumular". */
export function clampCenter(view, world, center) {
  const origin = cameraOrigin(view, world, center);
  return {
    x: view.viewW >= world.w + 12 ? world.w / 2 : Math.min(world.w + 6 - view.viewW / 2, Math.max(view.viewW / 2 - 6, center.x)),
    y: view.viewH >= world.h + 12 ? world.h / 2 : Math.min(world.h + 6 - view.viewH / 2, Math.max(view.viewH / 2 - 6, center.y)),
    origin,
  };
}

export function clientToWorld(view, origin, box, clientX, clientY) {
  return {
    x: (clientX - box.left) * view.viewW / box.width + origin.x,
    y: (clientY - box.top) * view.viewH / box.height + origin.y,
  };
}

export function worldToClient(view, origin, box, x, y) {
  return {
    x: box.left + (x - origin.x) * box.width / view.viewW,
    y: box.top + (y - origin.y) * box.height / view.viewH,
  };
}
