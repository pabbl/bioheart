// Retratos exclusivos da loja. Pixel art original, não usa imagens nem rede.
import { makeCanvas } from './palette.js';
import { rasterize, spriteFor } from './sprites.js';
import { SPECIALS } from '../sim/catalogo.js';

const BASE = {
  h:'#344342', s:'#9dbb80', l:'#d7d6a4', x:'#63816b', e:'#edf6b4',
  k:'#2d2630', q:'#e0d3b3', m:'#a95166', c:'#566567', C:'#2c4044',
  a:'#819b74', b:'#475c56', f:'#b7d29a', v:'#738da1',
};

const PORTRAITS = {
  // Touro: testa baixa, punhos enormes e mandíbula cerrada.
  brutamontes: {
    glass:'#587988', liquid:'#263e48', glow:'#ddbd76',
    pal:{ c:'#77766b', C:'#4c544e', m:'#ad7062', s:'#9eae79' },
    rows:[
      '......hhhhhh......',
      '.....hssssssh.....',
      '....hllssssxsh....',
      '....sxxssxxsss....',
      '....seesskesss....',
      '....slssssxxxs....',
      '.....sqkqkqss.....',
      '.....sxxxxsss.....',
      '..ccccsssscccccc..',
      '.cccccccccccccccc.',
      'ccCCccccmccccCCccc',
      'cCccccccmmcccccccC',
      'sssx.cccccccc.xsss',
      'sslss.cccccc.sslss',
      'ssxss.ccccCc.ssxss',
      '.xxx..cccccc..xxx.',
    ],
  },
  // Azinhavre: jaleco rasgado, garganta enorme, baba fosforescente.
  cuspidor: {
    glass:'#579282', liquid:'#234640', glow:'#a5d479',
    pal:{ c:'#e1d8c0', C:'#8c9b83', m:'#99727a', s:'#93b780', f:'#cde88d' },
    rows:[
      '.......hhh.......',
      '......hssssh.....',
      '.....hllssxsh....',
      '.....ssessesk....',
      '.....sxxsxsss....',
      '.....sqkkkqss....',
      '....saaafaaass...',
      '...saffaaafaaas..',
      '..aaaffaaafaaaax.',
      '..aafaaaafaaabb..',
      '...aaaafaaaabb...',
      'ccC..aafaaab..Ccc',
      'cssCCCCaaCcccsssc',
      'cssccccmccccc.css',
      '.ccccccccccccccc.',
      '..CCcccCcccCCC...',
    ],
  },
  // Sino: rosto fino, grito aberto, braços erguidos.
  chamador: {
    glass:'#866d8f', liquid:'#3d304a', glow:'#e0a0b5',
    pal:{ c:'#71687f', C:'#4c425d', s:'#a3b69b', m:'#ba7080', f:'#d9cfad' },
    rows:[
      'll............ll',
      'ss....hhhhh...ss',
      '.ss..hsssssh.ss.',
      '..s..hlsesxh.s..',
      '..cs.ssese.s.cc.',
      '...cs.sqkqs.cc..',
      '....csskkkscc...',
      '.....sskkkss....',
      '.....sqkkqs.....',
      '......sxxs......',
      '.....ccmccc.....',
      '....cccmcccc....',
      '....cCCccCcc....',
      '.....CccccC.....',
      '.....ccmccc.....',
      '.....CcccCc.....',
    ],
  },
};

const ALIASES = {
  brutal:'brutamontes', touro:'brutamontes',
  azinhavre:'cuspidor', sino:'chamador',
};
const cache = new Map();
const fill = (ctx, color, x, y, w, h) => {
  ctx.fillStyle = color;
  ctx.fillRect(x, y, w, h);
};

/** Data URL PNG de 48x54; pode ser usada diretamente como src de uma imagem da loja. */
export function specialPortrait(type) {
  const key = Object.hasOwn(ALIASES, type) ? ALIASES[type] : type;
  const boss = SPECIALS.find((s) => s.boss && s.id === type);
  if (!boss && !Object.hasOwn(PORTRAITS, key)) return '';
  if (cache.has(key)) return cache.get(key);
  const { rows, pal, glass, liquid, glow } = PORTRAITS[boss ? 'cuspidor' : key];
  const canvas = makeCanvas(48, 54);
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingEnabled = false;

  // Vidro pesado da cápsula, encaixes e trilhos. Cantos transparentes.
  fill(ctx,'#131d25',3,4,42,46);
  fill(ctx,'#26353c',6,1,36,4);
  fill(ctx,'#26353c',6,50,36,4);
  fill(ctx,'#4d656a',5,5,38,44);
  fill(ctx,glass,7,6,34,42);
  fill(ctx,liquid,9,9,30,36);
  fill(ctx,glass,9,9,30,1);
  for(let y=12;y<42;y+=4) fill(ctx,'rgba(225,241,216,.08)',9,y,30,1);

  // Bolhas estilizadas atrás da amostra.
  for(const [x,y,size] of [[11,16,2],[35,13,2],[13,30,1],[34,36,2],[22,11,1],[31,21,1]]) {
    fill(ctx,glass,x,y,size,size);
    fill(ctx,'#b1c7b4',x,y,1,1);
  }

  // O chefe aparece na cápsula com a mesma roupa que usa na rua.
  const sprite = boss ? spriteFor(boss.type, 0, 'd', 0, 'feira', boss.id) : rasterize(rows, { ...BASE, ...pal }, '#19272a');
  ctx.drawImage(sprite, (48-sprite.width*2)>>1, boss ? 9 : 10, sprite.width*2, sprite.height*2);

  // Reflexo estreito, aro e indicador de contenção.
  fill(ctx,'rgba(214,235,224,.42)',8,11,1,26);
  fill(ctx,'rgba(214,235,224,.20)',10,12,1,8);
  fill(ctx,'#1d2c34',3,5,3,44);
  fill(ctx,'#2b3b40',42,5,3,44);
  fill(ctx,'#92a2a2',5,5,1,44);
  fill(ctx,'#304447',9,1,30,5);
  fill(ctx,'#839496',10,2,28,1);
  fill(ctx,'#35474c',9,47,30,6);
  fill(ctx,'#192931',13,49,22,2);
  fill(ctx,glow,14,49,6,2);
  fill(ctx,'#85978f',23,49,2,2);
  fill(ctx,'#506b69',29,49,4,2);
  fill(ctx,'#a8b2aa',7,4,2,2);
  fill(ctx,'#a8b2aa',39,4,2,2);

  const url = canvas.toDataURL('image/png');
  cache.set(key, url);
  return url;
}
