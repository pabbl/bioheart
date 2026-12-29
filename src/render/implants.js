import { rasterize } from './sprites.js';

// Selos de 12 px. O mesmo contorno de aço em todas as gavetas da Loja.
const plates = {
  fuse: [
    '...rrrrrr...', '.rrpppppprr.', 'rppwwwwwwppr', 'rpwwwwwwwwpr',
    '.rww.ww.wwr.', '..wx....xw..', '..w......w..', '...ww..ww...',
    '..rwwwwwwr..', '.rrpppppprr.', '..rrrrrrrr..', '............',
  ],
  strain: [
    '..g......g..', '..gg....gg..', '...gyyyyg...', '....gggg....',
    '.....gg.....', '....wggw....', '...w....w...', '..wppppppw..',
    '..ww....ww..', '...ww..ww...', '....wwww....', '.....ww.....',
  ],
  longdark: [
    '.......ww...', '......wwww..', '.....wwww...', '...g.wwww...',
    '..gg.ggg....', '.gg..gg.....', '....gg...yy.', '...ggg..yy..',
    '..gggg.yy...', '.gggg.......', '.gg.........', '............',
  ],
  dose: [
    '........ww..', '.......wwww.', '......w..ww.', '....w..ww...',
    '...www.w....', '...wppww....', '..wpprw.....', '.wpprw......',
    '.wwrw.......', '..ww........', '.w....r.....', 'w....rr.....',
  ],
  rastroDenso: [
    '......w.....', '.....gg.....', '....gggg....', '...gwggg....',
    '...gwgggg...', '...ggggy....', '....gyy.....', '............',
    '..gg....gg..', '.gyyggggygg.', '...gggggg...', '............',
  ],
  olfato: [
    '.....gg.....', '...gg..gg...', '..g..ww..g..', '.g..wwww..g.',
    '...ww..ww...', '..ww.gg.ww..', '.ww..gg..ww.', '..ww....ww..',
    '...wwwwww...', '.....ww.....', '...g....g...', '..g......g..',
  ],
  presa: [
    '............', '.gggggggggg.', 'gggggggggggg', '.wwg.gg.gww.',
    '.www....www.', '.wwx....xww.', '..ww....ww..', '..ww....ww..',
    '...w....w...', '...w....w...', '....r..r....', '.....rr.....',
  ],
  saque: [
    '....yyyy....', '.....yy.....', '....wwww....', '...gggggg...',
    '..gggyyggg..', '.gggyggyggg.', '.gggyyggggg.', '.ggggyyyggg.',
    '.gggyggyggg.', '.ggggyygggg.', '..gggggggg..', '............',
  ],
};
const icons = new Map();
export function implantIcon(id) {
  if (!icons.has(id)) {
    const ink = { w:'#f8ebcd', g:'#a9df94', y:'#e5bc67', r:'#bc324d', p:'#ff7970' };
    icons.set(id, rasterize(plates[id], ink).toDataURL());
  }
  return icons.get(id);
}
