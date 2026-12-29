// Dica da vez, uma linha. O que a pessoa já fez fica em `memo`.
import { t } from './i18n.js';
import { affordable } from './powers.js';

export function coachText(game, memo, { touch, canFinish, aim }) {
  if (game.status !== 'playing') return '';
  if (aim === 'special') return t('special.aim');
  if (aim === 'isca') return t('coach.aimIsca', touch);
  if (aim === 'estouro') return t('coach.aimEstouro', touch);
  if (aim === 'rastro') return t('coach.aimRastro', touch);
  const sick = game.actors.some((a) => a.role === 'zombie' || a.mode === 'incubating');
  if (canFinish) return t('coach.finish', game.doses);
  if (game.converted === 0 && !sick) {
    if (game.level.id === 'porto' || game.level.id === 'berlim') return t('coach.' + game.level.id);
    return t('coach.firstDose', touch);
  }
  if (!memo.collected && game.drops.length) return t('coach.money', touch);
  if (!game.level.noBlackout && memo.cuts === 0 && sick) return t('coach.cut', touch);
  if (!sick && game.doses > 0) return t('coach.stalled', game.doses);
  if (!memo.spent && affordable(game)) return t('coach.powers');
  if (!game.level.noBlackout && memo.cuts === 1 && game.dark.some(Boolean)) return t('coach.dark');
  if (!game.level.noBlackout && game.cuts === 0 && sick && !game.dark.some(Boolean)) return t('coach.noCuts', game.level.refundEvery);
  return '';
}
