// Defensores: o vigia atira no que enxerga; o técnico religa quadros cortados.
import { CELL, GUARD, TECH, TICK_RATE, seconds } from './config.js';
import { canSee } from './geometry.js';
import { followPath, goTo } from './nav.js';
import { isDark, kill } from './infection.js';

/** Aceso: longe, em qualquer direção. No breu: só dentro do cone curto da lanterna. */
export function guardSees(state, guard, zombie) {
  const dx = zombie.x - guard.x;
  const dy = zombie.y - guard.y;
  const d = Math.hypot(dx, dy);
  const dark = isDark(state, guard.x, guard.y) || isDark(state, zombie.x, zombie.y);
  if (d > (dark ? GUARD.rangeDark : GUARD.rangeLit)) return false;
  if (dark && d > 0 && (guard.dirX * dx + guard.dirY * dy) / d < GUARD.cone) return false;
  return canSee(state.level, guard.x, guard.y, zombie.x, zombie.y);
}

export function updateGuard(state, guard, zombies, events) {
  guard.moving = false;
  if (guard.mode === 'reload') {
    if (--guard.t <= 0) guard.mode = 'patrol';
    return;
  }
  if (guard.mode === 'aim') {
    aim(state, guard, zombies, events);
    return;
  }

  if ((state.tick + guard.id) % 4 === 0) {
    let target = null;
    let best = Infinity;
    for (const z of zombies) {
      const d = Math.hypot(z.x - guard.x, z.y - guard.y);
      if (!z.dead && d < best && guardSees(state, guard, z)) {
        target = z;
        best = d;
      }
    }
    if (target) {
      guard.mode = 'aim';
      guard.target = target.id;
      guard.t = seconds((state.level.guardAim ?? GUARD.aim) * (state.level.noBlackout && state.evolved.apagao ? 1.2 : 1));
      return;
    }
  }

  const route = state.level.guards[guard.route].path;
  if (!guard.path.length) {
    guard.wp = (guard.wp + 1) % route.length;
    goTo(state.level, guard, route[guard.wp].x, route[guard.wp].y);
  }
  followPath(state.level, guard, GUARD.speed / TICK_RATE);
}

function aim(state, guard, zombies, events) {
  const zombie = zombies.find((z) => z.id === guard.target && !z.dead);
  if (!zombie || !guardSees(state, guard, zombie)) {
    guard.mode = 'patrol';
    return;
  }
  const d = Math.hypot(zombie.x - guard.x, zombie.y - guard.y) || 1;
  guard.dirX = (zombie.x - guard.x) / d;
  guard.dirY = (zombie.y - guard.y) / d;
  if (--guard.t > 0) return;
  events.push({ type: 'shot', actorId: guard.id, x: guard.x, y: guard.y, tx: zombie.x, ty: zombie.y });
  if (state.evolved.resistencia && !zombie.spentArmor) zombie.spentArmor = true;
  else kill(state, zombie, events);
  guard.mode = 'reload';
  guard.t = seconds(state.level.guardReload ?? GUARD.reload);
}

export function updateTechnician(state, tech, events) {
  const { level, dark } = state;
  tech.moving = false;
  const speed = TECH.speed * (state.evolved.tecnico ? 0.65 : 1) / TICK_RATE;
  if (tech.target < 0 || !dark[tech.target]) {
    tech.target = nearestDark(state, tech);
    tech.mode = 'walk';
    tech.path.length = 0;
  }

  if (tech.target < 0) {
    const home = level.technicianSpawn;
    if (!tech.path.length) goTo(level, tech, home.x, home.y);
    if (followPath(level, tech, speed) && Math.hypot(home.x - tech.x, home.y - tech.y) <= CELL) {
      tech.dead = true;
    }
    return;
  }

  const sector = tech.target;
  const { breaker } = level.sectors[sector];
  if (tech.mode === 'repair') {
    if (--tech.t <= 0) {
      dark[sector] = 0;
      tech.target = -1; // um corte novo exige outro reparo inteiro
      events.push({ type: 'restored', sector, actorId: tech.id, x: breaker.x, y: breaker.y });
    }
    return;
  }
  if (!tech.path.length) goTo(level, tech, breaker.x, breaker.y);
  if (followPath(level, tech, speed) && Math.hypot(breaker.x - tech.x, breaker.y - tech.y) <= CELL) {
    tech.mode = 'repair';
    tech.t = seconds(TECH.repair);
  }
}

function nearestDark(state, tech) {
  let best = -1;
  let bestD = Infinity;
  state.level.sectors.forEach(({ breaker }, i) => {
    const d = Math.hypot(breaker.x - tech.x, breaker.y - tech.y);
    if (state.dark[i] > 0 && d < bestD) {
      best = i;
      bestD = d;
    }
  });
  return best;
}
