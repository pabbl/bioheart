// Personagens como mapas de pixels. A rasterização aplica a mesma luz em todos.
// LUZ: uma direção só, do alto à esquerda. Borda voltada para ela clareia, a borda oposta escurece
// (três tons por peça). O contorno de 1 px é gerado.
// Letras: h cabelo/chapéu, H detalhe do chapéu, s pele, x pele na sombra, e olho, c camisa, C sombra,
// p calça, b sapato, a acessório, A sombra do acessório, w claro, y amarelo, r sirene, g metal, m hematoma.
import { PAL, mix, makeCanvas } from './palette.js';

const WALK = {
  d: [
    ['..pp.pp..', '..pp.pp..', '..bb.bb..'],
    ['..pp.pp..', '..pp..bb.', '..bb.....'],
    ['..pp.pp..', '.bb..pp..', '.....bb..'],
  ],
  s: [
    ['...pp....', '...pp....', '...bbb...'],
    ['..pp.pp..', '.pp...pp.', '.bb...bbb'],
    ['...ppp...', '...pp.p..', '...bb.b..'],
  ],
};

// Cada tipo: d (de frente), u (de costas), s (de lado, olhando para a direita): 9 fileiras de tronco.
const BODIES = {
  morador: {
    d: ['...hhh...', '..hhhhh..', '..hsssh..', '..seses..', '..sssss..', '..ccccc..', '.ccccccc.', '.sCcccCs.', '..pppPp..'],
    u: ['...hhh...', '..hhhhh..', '..hhhhh..', '..hhhhh..', '..shhhs..', '..ccccc..', '.ccccccc.', '.sCcccCs.', '..pppPp..'],
    s: ['...hhh...', '..hhhhh..', '..hhsss..', '..hhses..', '...ssss..', '...ccc...', '...ccC...', '...csC...', '...ppp...'],
  },
  // Silhueta: caixa de entrega larga nas costas.
  entregador: {
    d: ['...HHH...', 'aaHHHHHaa', 'aaHsssHaa', 'aaseseSaa', 'aasssssaa', 'aacccccaa', 'AAcccccAA', '.sCcccCs.', '..pppPp..'],
    u: ['...HHH...', 'aaaaaaaaa', 'aaaaaaaaa', 'aayyyyyaa', 'aaayyyaaa', 'aaaaaaaaa', 'AAAAAAAAA', 's.ccccc.s', '..pppPp..'],
    s: ['....HHH..', 'aaaHHHHH.', 'aaaaHsss.', 'aayaaseH.', 'ayyaasss.', 'aaaaacc..', 'AAAAAcC..', '.....sC..', '...ppp...'],
  },
  // Silhueta: chapéu de palha de aba larga e avental.
  feirante: {
    d: ['...yyy...', '..yHHHy..', 'yyyyyyyyy', '..seses..', '..sxxxs..', '.ccwwwcc.', 'ccwwwwwcc', 's.wwAww.s', '..wwwww..'],
    u: ['...yyy...', '..yHHHy..', 'yyyyyyyyy', '..hhhhh..', '..shhhs..', '.cccwccc.', 'ccccwcccc', 's.cwwwc.s', '..ccccc..'],
    s: ['...yyy...', '..yHHHy..', 'yyyyyyyyy', '..hhses..', '...ssxx..', '..cccww..', '..ccCwww.', '..ccsCww.', '...pwww..'],
  },
  // Silhueta: quepe de copa chata e casaco comprido que abre embaixo.
  guarda: {
    d: ['.hhhhhhh.', '.hhhyhhh.', 'HHHHHHHHH', '..seses..', '..sssss..', '..cyccc..', '.cccCccc.', '.sccCccs.', 'cccCcCccc'],
    u: ['.hhhhhhh.', '.hhhhhhh.', 'HHHHHHHHH', '..hhhhh..', '..shhhs..', '..ccccc..', '.cccCccc.', '.sccCccs.', 'cccCcCccc'],
    s: ['..hhhhh..', '..hhhhhy.', '..HHHHHHH', '..hhses..', '...ssss..', '...cccw..', '...ccCy..', '..ccsCcc.', '.cccccc..'],
  },
  // Silhueta: capacete justo e a arma atravessada, com o cano acima do ombro.
  vigia: {
    d: ['....hhh...g', '...hhhhh.g.', '...hhhhh.g.', '...seses.g.', '...AAAAAg..', '..caaaagg..', '.rcaaaggc..', '.gs.aggc.s.', 'g..ggppp...'],
    u: ['g...hhh....', '.g.hhhhh...', '.g.hhhhh...', '.g.hhhhh...', '..gAAAAA...', '..ggaaaac..', '..cggaaacr.', '.s.caggc.g.', '...pppgg..g'],
    s: ['....hhh....', '...hhhhh...', '...hhhhhh..', '...hhses...', '....AAAA...', '....aaa....', '..ggaaggggg', '..g.asg....', '....ppp....'],
    legs: {
      d: WALK.d.map((frame) => frame.map((row) => `.${row}.`)),
      s: WALK.s.map((frame) => frame.map((row) => `.${row}.`)),
    },
  },
  // Silhueta: escudo claro do ombro ao joelho.
  choque: {
    d: ['...hhhhh...', '..hhhhhhh..', '..hAAAAAh..', '..xsssssx..', '.ggggggggg.', '.gwaaaaaAg.', '.gaaaaaaAg.', '.gayyyyyAg.', '.ggggggggg.'],
    u: ['...hhhhh...', '..hhhhhhh..', '..hhhhhhh..', '..hhhhhhh..', '..ccccccc..', '.gcaaaaacg.', '.gcaaaaacg.', '.gcccccccg.', '..ccpppcc..'],
    s: ['...hhhh....', '..hhhhhh.gg', '..hhhAAA.gw', '..hhsss..ga', '...cccc..ga', '..cccccssga', '..caacc..ga', '..ccccc..ga', '...ppp...gg'],
    legs: {
      d: WALK.d.map((frame) => frame.map((row) => `.${row}.`)),
      s: WALK.s.map((frame) => frame.map((row) => `.${row}.`)),
    },
  },
  // Silhueta: chapéu de aba, casaco comprido e o cano bem acima da cabeça.
  atirador: {
    d: ['...hhhhh..g', '...hhhhh..g', '.HHHHHHHHHg', '...seses..g', '..AAAAAAA.g', '..cccccccgg', '.cccaaccsgg', '.sccaaccc.g', '..ccccccc..'],
    u: ['g..hhhhh...', 'g..hhhhh...', 'gHHHHHHHHH.', 'g..hhhhh...', 'g.AAAAAAA..', 'ggccccccc..', 'ggsccaaccc.', 'g.cccaaccs.', '..ccccccc..'],
    s: ['...hhhh....', '...hhhhh...', '..HHHHHHHH.', '...hhses...', '...AAAAA...', '...cccc....', '..ccagggggg', '..ccsgs....', '..ccccc....'],
    legs: {
      d: WALK.d.map((frame) => frame.map((row) => `.${row}.`)),
      s: WALK.s.map((frame) => frame.map((row) => `.${row}.`)),
    },
  },
  // Defensor caído: capacete rachado, colete aberto e braços soltos.
  blindado: {
    d: ['...hhh.h...', '..hhhh.hh..', '..hsssssh..', '..xesxesx..', '..skqkqks..', '.saaamaaas.', 'sxaAammaAxs', 't.aaaAaaa.t', '..aa.pp.a..'],
    u: ['...h.hhh...', '..hh.hhhh..', '..hhhhhhh..', '..xhhhhhx..', '..ssssss...', '.saaaaaaas.', 'sxaaAAAaaxs', 't.aaaaaaa.t', '..a.ppp.a..'],
    s: ['...hhhh....', '..hhh.hh...', '..hhssss...', '..hxsesx...', '...sqkqk...', '..aaaasssst', '..aAammsst.', '..aaaaa....', '...app.....'],
    legs: {
      d: WALK.d.map((frame) => frame.map((row) => `.${row}.`)),
      s: WALK.s.map((frame) => frame.map((row) => `.${row}.`)),
    },
  },
  // Silhueta: capacete redondo e vara de manobra mais alta que a cabeça.
  tecnico: {
    d: ['...yyy..g', '..yyyyy.g', '.yyyyyyyg', '..seses.g', '..sssss.g', '..awwwa.g', '.caaaaacs', '.swwwwwsg', '..pppPp.g'],
    u: ['g..yyy...', 'g.yyyyy..', 'gyyyyyyy.', 'g.hhhhh..', 'g.shhhs..', 'g.awwwa..', 'scaaaaac.', 'gswwwwws.', 'g.pppPp..'],
    s: ['...yyy..g', '..yyyyy.g', '..yyyyyyg', '..hhses.g', '...ssss.g', '...wwws.g', '...aaa..g', '...wsw...', '...ppp...'],
  },
  // Silhueta: touca alta e quadrada, maleta de socorro na mão e jaleco que abre embaixo.
  enfermeiro: {
    d: ['...wwwww...', '...wwrww...', '...seses...', '...sssss...', '...wwwww...', '..wwwrwww..', 'aawwrrrwws.', 'aawwwrwwws.', '..wwwwwww..'],
    u: ['...wwwww...', '...wwwww...', '...hhhhh...', '...shhhs...', '...wwwww...', '..wwwwwww..', '.swwwwwwwaa', '.swwwwwwwaa', '..wwwwwww..'],
    s: ['....wwww...', '....wwrw...', '....hses...', '....ssss...', '....www....', '...wwwww...', '...wwrswaaa', '...wwwwwaaa', '..wwwwww...'],
    legs: {
      d: WALK.d.map((frame) => frame.map((row) => `.${row}.`)),
      s: WALK.s.map((frame) => frame.map((row) => `.${row}.`)),
    },
  },
  // Silhueta: ombros largos, braços cruzados e óculos escuros.
  seguranca: {
    d: ['....hhhhh....', '....sssss....', '....AAAAA....', '....sssss....', '.cccccwccccc.', 'ccccccrcccccc', 'ccssssssssscc', 'cc.ccccccc.cc', '...ccccccc...'],
    u: ['....hhhhh....', '....hhhhh....', '....hhhhh....', '....shhhs....', '.ccccccccccc.', 'ccccyyyyycccc', 'ccccccccccccc', 'cc.ccccccc.cc', '...ccccccc...'],
    s: ['....hhhh.....', '....ssss.....', '....sAAA.....', '....ssss.....', '...cccccc....', '..cccccccc...', '..cccssssc...', '..ccccccc....', '...cccccc....'],
    legs: {
      d: WALK.d.map((frame) => frame.map((row) => `..${row}..`)),
      s: WALK.s.map((frame) => frame.map((row) => `..${row}..`)),
    },
  },
  // Silhueta: livro erguido acima da cabeça e túnica até o chão.
  pregador: {
    d: ['........AAA', '...hhh..AwA', '..hhhhh..s.', '..seses..c.', '..hsssh..c.', '..chhhc.cc.', '.cccycccc..', '.scccycc...', '..ccccccc..'],
    u: ['AAA........', 'AAA..hhh...', '.s..hhhhh..', '.c..hhhhh..', '.c..shhhs..', '.cc.ccccc..', '..ccccccccc', '...cccccccs', '..ccccccc..'],
    s: ['........AAA', '...hhh..AwA', '..hhhhh..s.', '..hhses.cc.', '...hsssccc.', '...chhccc..', '...ccyc....', '...cccc....', '...ccccc...'],
    legs: {
      d: [['..ccccccc..', '.ccccccccc.', '..bb...bb..'], ['..ccccccc..', '.ccccccccc.', '..bb..bb...'], ['..ccccccc..', '.ccccccccc.', '...bb..bb..']],
      s: [['...ccccc...', '..ccccccc..', '....bbb....'], ['...ccccc...', '..ccccccc..', '..bb...bb..'], ['...ccccc...', '..ccccccc..', '.....bbb...']],
    },
  },
  // Infectados: corpos deformados, reconhecíveis preenchidos de preto.
  arrastado: {
    d: ['.........', '....hh...', '...hstt..', '...eses..', '...sqkq..', '.ccCksc..', 'sscscccCs', '.t.cmCc.s', '..pppPp.t'],
    u: ['.........', '....hh...', '...xhhs..', '...xhhx..', '...xxsx..', '.ccxsCc..', 'ssccmccCs', '.t.ccCc.s', '..pppPp.t'],
    s: ['.........', '.....hh..', '....hsst.', '....hsse.', '..cccsqk.', '.ccmcckq.', '.cCcsssst', '.cCx...t.', '..pPp....'],
    legs: {
      d: [['..pp.pp..', '..pp.pp..', '..bb..bb.'], ['..pp.pp..', '..pp..pp.', '..bb...bb'], ['..pp.pp..', '...pp.pp.', '...bb.bb.']],
    },
  },
  disparado: {
    d: ['....hh...', '...hhss..', '...sees..', '...skkt..', 't.cssq..x', '.sscCcsss', '..cCmc..t', '...cCc...', '...ppp...'],
    u: ['.h.h.h.h.', '..hhhhh..', '..hhhhh..', '..hhhhh..', 's.shhhs.s', '.sccccccs', '..cccmc..', '...ccc...', '...ppp...'],
    s: ['......hh.', '.....xsst', '.....sse.', '....csqkt', 't..cCcsq.', '.ssccCc..', '..cCmc...', '..cCc....', '..ppp....'],
  },
  estufado: {
    d: ['...........', '....sst....', '...seses...', '..csskqsc..', '.cCddsmCcc.', 'CccdttdddCc', 'sCddmddtdcs', 'sCcdtdmdcCs', '.cCcddmCcc.'],
    u: ['...........', '....hhh....', '...hhhhh...', '..cshhhsc..', '.ccccccccc.', 'ccccmmccccc', 'sccccccccms', 'scmcccccmms', '.ccccccccc.'],
    s: ['...........', '....hh.....', '...hhsts...', '..cChses...', '.ccCcsqk...', 'Cccdmddddd.', 'cCddtdmdddc', 'cCmcxstdddc', '.cCCdddCcc.'],
    legs: {
      d: [['...pp.pp...', '...pp.pp...', '..bbb.bbb..'], ['...pp.pp...', '..pp...bb..', '.bbb.......'], ['...pp.pp...', '..bb...pp..', '.......bbb.']],
      s: [['....pp.....', '....pp.....', '....bbb....'], ['...pp.pp...', '..pp...pp..', '..bb...bbb.'], ['....ppp....', '....pp.p...', '....bb.b...']],
    },
  },
  // Silhueta: cabeça jogada para trás, boca enorme e braços abertos.
  berrante: {
    d: ['...xhh...', '..sssts..', '..seses..', '..sqqqs..', 't.skkks.t', 's.cmmkc.s', '.sccCsCs.', '...cCc...', '...ppp...'],
    u: ['...hhh...', '..hhhhh..', '..hhhhh..', '..hhhhh..', 's.shhhs.s', 's.ccccc.s', '.sccccCs.', '...ccc...', '...ppp...'],
    s: ['..xhh....', '.hhssst..', '.hsesqs..', '..ssqkkk.', '...skqm..', '...ccssst', '...cCC...', '...cCc...', '...ppp...'],
  },
  // Silhueta: papo inchado maior que o corpo e baba escorrendo para a frente.
  cuspidor: {
    d: ['...........', '...wwmww...', '...seses...', '.ddsqkqsdd.', 'dtdsdddsdtd', '.ddmdddtdm.', '.sccmddccs.', 't..wwdww..t', '...CwwCw...'],
    u: ['...........', '...wwwww...', '...hhhhh...', '.mmhhhhhmm.', 'mmmshhhsmmm', '.mmwwwwwmm.', '.sccwwwccs.', 's..wwwww..s', '...wwwww...'],
    s: ['...........', '..wmw......', '.hsset.....', '.sssqkddd..', '..ssdddtdd.', '..wwwmddd.d', '.wCwwss...d', '..wCw.....m', '..www......'],
    legs: {
      d: WALK.d.map((frame) => frame.map((row) => `.${row}.`)),
      s: WALK.s.map((frame) => frame.map((row) => `.${row}.`)),
    },
  },
  // Silhueta: cabeça miúda num tronco enorme e punhos arrastando no chão.
  brutamontes: {
    d: ['......hhs......', '.....seses.....', '...cCcsqkcCc...', '.ccCccskssCcCc.', 'cCccccmmCccCccc', 'sxs.cCctCcC.sxs', 'sss.ccccCcc.sss', 'xss..cCccc..ssx', 'tst..ppppp..tst'],
    u: ['......hhh......', '.....hhhhh.....', '...ccshhhscc...', '.ccccccccccccc.', 'cccccccmmcccccc', 'sss.ccccmcc.sss', 'sss.ccccccc.sss', 'sss..ccccc..sss', 'sss..ppppp..sss'],
    s: ['.......hhh.....', '......hhses....', '...cccccsss....', '..cccccccc.....', '.ccccccmmccc...', '.cccccmccccc...', '.ccccccc..sss..', '..ccccc...sss..', '..ppppp...sss..'],
    legs: {
      d: [
        ['ss..ppp.ppp..ss', '....ppp.ppp....', '...bbbb.bbbb...'],
        ['ss..ppp.ppp..ss', '...ppp...ppp...', '..bbbb....bbbb.'],
        ['ss..ppp.ppp..ss', '....ppp.ppp....', '....bbbb.bbbb..'],
      ],
      s: [
        ['....ppp...ss...', '....ppp........', '....bbbb.......'],
        ['...pp..pp.ss...', '..pp....pp.....', '..bb....bbb....'],
        ['.....ppp..ss...', '.....pp.p......', '.....bb.bb.....'],
      ],
    },
  },
  // Silhueta: alto e fino, os dois braços erguidos em V, boca aberta.
  chamador: {
    d: ['st.......ts', 'ss.......ss', '.s..hhs..s.', '.c.hssts.c.', '.cc.ees.cc.', '..cc.k.cc..', '...cqmqc...', '....cCc....', '....cmc....', '....cCc....', '....ppp....'],
    u: ['ss.......ss', 'ss.......ss', '.s..hhh..s.', '.c.hhhhh.c.', '.cc.hhh.cc.', '..cc.s.cc..', '...ccccc...', '....ccc....', '....ccc....', '....ccc....', '....ppp....'],
    s: ['......ss...', '......ss...', '..hhh.s....', '.hhses.c...', '..hsssc....', '...smmc....', '...ccc.....', '...ccc.....', '...cmc.....', '...ccc.....', '...ppp.....'],
    legs: {
      d: WALK.d.map((frame) => frame.map((row) => `.${row}.`)),
      s: WALK.s.map((frame) => frame.map((row) => `.${row}.`)),
    },
  },
};

// Roupa de passeio e comércio, pintada por tema. As variantes não têm
// relação com força, velocidade, tom de pele nem qualquer regra da partida.
const SHORTS = {
  d: WALK.d.map(frame => frame.map((row, i) => i === 1 ? row.replaceAll('p', 's') : row)),
  s: WALK.s.map(frame => frame.map((row, i) => i === 1 ? row.replaceAll('p', 's') : row)),
};

const LOCAL_RESIDENTS = {
  porto: [
    // Camisa de linho com gola e chapéu de tecido leve.
    {
      d: ['...yyy...', '..yyyyy..', '.yyyyyyy.', '..seses..', '..sssss..', '..wwcww..', '.ccwcwcc.', '.sccwCcs.', '..pppPp..'],
      u: ['...yyy...', '..yyyyy..', '.yyyyyyy.', '..hhhhh..', '..shhhs..', '..wwwww..', '.ccccccc.', '.sCcccCs.', '..pppPp..'],
      s: ['...yyy...', '..yyyyyy.', '.yyyyyyyy', '..hhses..', '...ssss..', '...wwc...', '...ccC...', '...csC...', '...ppp...'],
    },
    {
      d: ['...hhh...', '..hhhhh..', '..hsssh..', '..seses..', '..sssss..', '..wcwcw..', '.ccccccc.', '.sccwCcs.', '..pppPp..'],
      u: ['...hhh...', '..hhhhh..', '..hhhhh..', '..hhhhh..', '..shhhs..', '..wwwww..', '.ccccccc.', '.sCcccCs.', '..pppPp..'],
      s: ['...hhh...', '..hhhhh..', '..hhsss..', '..hhses..', '...ssss..', '...wcw...', '...ccC...', '...csC...', '...ppp...'],
    },
  ],
  rio: [
    // Regata e bermuda: silhueta leve, com boné de aba.
    {
      d: ['...HHH...', '..HHHHH..', '..HsssHH.', '..seses..', '..sssss..', '..ccccc..', '.sscccCs.', '.s.ccC.s.', '..pppPp..'],
      u: ['...HHH...', '..HHHHH..', '..HHHHH..', '..hhhhh..', '..shhhs..', '..ccccc..', '.sscccCs.', '.s.ccC.s.', '..pppPp..'],
      s: ['...HHH...', '..HHHHHH.', '..hhsss..', '..hhses..', '...ssss..', '...csC...', '...csC...', '...ccC...', '...ppp...'],
      legs: SHORTS,
    },
    // Camiseta com listras esportivas e bermuda, sem boné.
    {
      d: ['...hhh...', '..hhhhh..', '..hsssh..', '..seses..', '..sssss..', '..ccccc..', '.cwwwwwc.', '.sCcccCs.', '..pppPp..'],
      u: ['...hhh...', '..hhhhh..', '..hhhhh..', '..hhhhh..', '..shhhs..', '..ccccc..', '.cwwwwwc.', '.sCcccCs.', '..pppPp..'],
      s: ['...hhh...', '..hhhhh..', '..hhsss..', '..hhses..', '...ssss..', '...ccc...', '...wwC...', '...csC...', '...ppp...'],
      legs: SHORTS,
    },
  ],
  paris: [
    // Casaco longo e boina: uma opção entre os três figurinos.
    {
      d: ['.HHHHHH..','..HHHHH..','..hsssh..','..seses..','..sssss..','..cwcwc..','.ccccccc.','.sccCccs.','.cccCccc.'],
      u: ['.HHHHHH..','..HHHHH..','..hhhhh..','..hhhhh..','..shhhs..','..ccccc..','.ccccccc.','.sccCccs.','.ccccccc.'],
      s: ['..HHHHHH.','..HHHHH..','..hhsss..','..hhses..','...ssss..','...cwc...','...ccC...','...csC...','..cccc...'],
    },
    {
      d: ['...hhh...','..hhhhh..','..hsssh..','..seses..','..sssss..','..caacc..','.caaaCcc.','.sCacccs.','..pppPp..'],
      u: ['...hhh...','..hhhhh..','..hhhhh..','..hhhhh..','..shhhs..','..caacc..','.ccccccc.','.sCcccCs.','..pppPp..'],
      s: ['...hhh...','..hhhhh..','..hhsss..','..hhses..','...ssss..','...caa...','...caC...','...csC...','...ppp...'],
    },
    {
      d: ['...hhh...','..hhhhh..','..hsssh..','..seses..','..sssss..','..wcwcw..','.ccwcwcc.','.sCcccCs.','.cccCccc.'],
      u: ['...hhh...','..hhhhh..','..hhhhh..','..hhhhh..','..shhhs..','..wwwww..','.ccccccc.','.sCcccCs.','.ccccccc.'],
      s: ['...hhh...','..hhhhh..','..hhsss..','..hhses..','...ssss..','...wcw...','...ccC...','...csC...','..cccc...'],
    },
  ],
  berlim: [
    // Gorro e jaqueta com zíper.
    {
      d: ['...HHH...','..HHHHH..','..HHHHH..','..seses..','..sssss..','..ccwcc..','.cccwccc.','.sCcwCcs.','..pppPp..'],
      u: ['...HHH...','..HHHHH..','..HHHHH..','..hhhhh..','..shhhs..','..ccccc..','.ccccccc.','.sCcccCs.','..pppPp..'],
      s: ['...HHH...','..HHHHH..','..HHHsss.','..hhses..','...ssss..','...ccw...','...ccC...','...csC...','...ppp...'],
    },
    // Jaqueta e bolsa transversal.
    {
      d: ['...hhh...','..hhhhh..','..hsssh..','..seses..','..sssss..','..acccc..','.ccacccc.','.sCcacAs.','..pppaa..'],
      u: ['...hhh...','..hhhhh..','..hhhhh..','..hhhhh..','..shhhs..','..ccccA..','.ccccAcc.','.sCaaccs.','..pppPp..'],
      s: ['...hhh...','..hhhhh..','..hhsss..','..hhses..','...ssss..','...cac...','...ccC...','...csaA..','...ppa...'],
    },
    // Camiseta urbana sob jaqueta aberta, sem chapéu.
    {
      d: ['...hhh...','..hhhhh..','..hsssh..','..seses..','..sssss..','..cwcwc..','.ccwwwcc.','.sCwwCcs.','..pppPp..'],
      u: ['...hhh...','..hhhhh..','..hhhhh..','..hhhhh..','..shhhs..','..ccccc..','.ccccccc.','.sCcccCs.','..pppPp..'],
      s: ['...hhh...','..hhhhh..','..hhsss..','..hhses..','...ssss..','...cwc...','...wcC...','...csC...','...ppp...'],
    },
  ],
};

const SKIN = ['#d9a07a', '#b97e5c', '#8c5a41', '#e6bc98'];
const HAIR = ['#2c2434', '#5a382a', '#77707c', '#262b4a'];
const SHIRTS = {
  morador: ['#7385b8', '#b06d64', '#73a38d', '#bd9e66', '#9270ad'],
  entregador: ['#5c648f', '#70607e', '#54777e'],
  feirante: ['#b0585e', '#659372', '#916fa2'],
  guarda: ['#46548a', '#4e5a8c'],
  vigia: ['#646b50', '#586076'],
  tecnico: ['#515a7e'],
  seguranca: ['#4a5072', '#525a6c'],
  pregador: ['#7a5f94', '#80604f'],
};

const LOCAL_SHIRTS = {
  porto: {
    morador: ['#e5b285','#e9dac0','#80b8a9','#d8a9ab','#94b6cb'],
    entregador: ['#719bab','#c98063','#c9ad72'],
    feirante: ['#d6886e','#8fb9a0','#9aabc6'],
    guarda: ['#54747f','#687b86'], vigia: ['#727c60','#647b78'],
    tecnico: ['#92856b'], seguranca: ['#536c77','#637477'],
    pregador: ['#ab8d7b','#a5a290'],
  },
  rio: {
    morador: ['#f0b547','#45b4b7','#dc715f','#aabf65','#e6e1b6'],
    entregador: ['#46a3a7','#e29d4d','#8b9e64'],
    feirante: ['#ec9351','#56aa9b','#cb7e9c'],
    guarda: ['#45778d','#5b7b95'], vigia: ['#5c8285','#64716e'],
    tecnico: ['#628c9b'], seguranca: ['#4c7182','#527085'],
    pregador: ['#6b9a92','#a6b5b8'],
  },
  paris: {
    morador:['#748ba5','#d0bfaa','#827b93','#526e91','#bf8283'],
    entregador:['#58788a','#a5917b','#728b9c'],
    feirante:['#b28c79','#718b98','#a4a79d'],
    guarda:['#536b89','#667d90'],vigia:['#64798a','#566b7a'],
    tecnico:['#847862'],seguranca:['#54667d','#687480'],
    pregador:['#aca28c','#797d92'],
  },
  berlim: {
    morador:['#515f6c','#ad617c','#6c8dab','#7c7776','#596e91'],
    entregador:['#70899c','#b5788c','#8b9695'],
    feirante:['#ac775d','#7891a2','#a16f85'],
    guarda:['#4e6375','#637a85'],vigia:['#646c73','#5f7c83'],
    tecnico:['#75848a'],seguranca:['#4e626d','#586b81'],
    pregador:['#807c8d','#a88d8c'],
  },
};

// A roupa sofre mutação com o portador. O mapa não muda o tipo do zumbi.
const BECOMES_FROM = { brutamontes: 'seguranca', chamador: 'pregador', choque: 'vigia', atirador: 'vigia', blindado: 'vigia' };
const ARMED = new Set(['vigia', 'choque', 'atirador', 'blindado']);
const LOCAL_ORIGIN = { ...BECOMES_FROM, arrastado:'morador', disparado:'entregador', estufado:'feirante', berrante:'guarda', cuspidor:'enfermeiro' };

function palette(type, variant, infected, theme) {
  const localPalette = LOCAL_SHIRTS[theme];
  const origin = (localPalette ? LOCAL_ORIGIN[type] : BECOMES_FROM[type]) ?? type;
  const shirtSet = (localPalette?.[origin] ?? SHIRTS[origin]) ?? SHIRTS.morador;
  // Grupo de roupa independente da variante de pele (resto de divisão por 4).
  const wardrobe = localPalette ? Math.floor(variant / SKIN.length) : variant;
  const skin = SKIN[variant % SKIN.length];
  const pal = {
    h: HAIR[variant % HAIR.length],
    H: mix(PAL.sirene, PAL.breu, 0.2),
    s: skin,
    x: mix(skin, PAL.breu, 0.4),
    e: PAL.breu,
    c: shirtSet[wardrobe % shirtSet.length],
    p: ['#3d436b', '#54475c', '#34505a'][variant % 3],
    b: '#222540',
    a: mix(PAL.sirene, PAL.asfalto, 0.2),
    A: mix(PAL.sirene, PAL.breu, 0.5),
    w: PAL.cal,
    y: PAL.sodio,
    r: PAL.sirene,
    g: '#a6acc8',
    m: PAL.hematoma,
  };
  if (type === 'feirante') { pal.y = '#d8b06c'; pal.A = mix(PAL.cal, PAL.asfalto, 0.4); }
  if (type === 'guarda') { pal.h = '#34407a'; pal.H = '#1f2444'; }
  if (ARMED.has(type)) { pal.h = '#575d42'; pal.a = '#747a58'; pal.A = '#2a2e4a'; }
  if (type === 'choque') { pal.a = '#5d78a6'; pal.A = '#33456c'; pal.g = '#cdd8ec'; }
  if (type === 'enfermeiro' || type === 'cuspidor') { pal.w = '#e4e8f0'; pal.a = '#b8404c'; pal.p = '#c9ccda'; pal.b = '#8b8fa8'; }
  if (type === 'seguranca') { pal.r = '#d85058'; pal.p = '#2f3352'; pal.A = '#14162c'; }
  if (type === 'tecnico') { pal.a = mix(PAL.sodio, PAL.breu, 0.2); pal.y = '#ffd25e'; }
  if (theme === 'porto' || theme === 'rio') {
    const porto = theme === 'porto';
    if (type === 'morador') {
      pal.w = porto ? '#f4e9cd' : '#f4f1da';
      pal.y = '#d9b77f';
      pal.H = ['#dd785f','#55aaaa','#d3aa52','#68939d','#e4d8ba'][wardrobe % 5];
      pal.p = (porto ? ['#877e6d','#9a8e78','#78909a'] : ['#638496','#b5a57a','#678f84'])[wardrobe % 3];
      pal.b = porto ? '#574d48' : '#46535c';
    }
    if (type === 'entregador') {
      pal.a = porto ? '#709ba1' : '#e6a749'; // mochila
      pal.A = porto ? '#405b65' : '#a56c38';
      pal.H = porto ? '#e1cfaf' : '#d59657';
    }
    if (type === 'feirante') {
      pal.w = porto ? '#ead6ba' : '#c9e2bb';
      pal.y = porto ? '#c8a775' : '#e3bc67';
      pal.A = porto ? '#b39a75' : '#6d9b82';
    }
    if (type === 'guarda' || ARMED.has(type) || type === 'seguranca') {
      pal.h = porto ? '#5d7778' : '#486d83';
      pal.H = mix(pal.h, PAL.breu, 0.35);
    }
  }
  if (theme === 'paris' || theme === 'berlim') {
    const paris = theme === 'paris';
    if (type === 'morador') {
      pal.H = (paris ? ['#62839d','#a58c86','#465b78','#b5a38c','#839797'] : ['#636e7c','#a45a77','#728ca4','#8b827e','#57687a'])[wardrobe % 5];
      pal.w = paris ? '#e4d8c1' : '#a8beca';
      pal.a = paris ? '#b38879' : '#9a6b6e';
      pal.A = mix(pal.a, PAL.breu, 0.37);
      pal.p = (paris ? ['#596b7d','#8d8279','#6c737e'] : ['#475864','#526f80','#6e6874'])[wardrobe % 3];
      pal.b = '#303641';
    }
    if (type === 'entregador') {
      pal.H = paris ? '#9e9686' : '#7b899c';
      pal.a = paris ? '#748b94' : '#a86e7e';
      pal.A = mix(pal.a, PAL.breu, 0.4);
    }
    if (type === 'feirante') {
      pal.y = paris ? '#b7a88f' : '#ad9c84';
      pal.w = paris ? '#e3d6be' : '#c7c9bc';
      pal.A = '#867b75';
    }
    if (type === 'guarda' || ARMED.has(type) || type === 'seguranca') {
      pal.h = paris ? '#4f6983' : '#505f6d';
      pal.H = mix(pal.h, PAL.breu, 0.3);
    }
  }
  if (type === 'choque') pal.h = '#34466e';
  if (type === 'atirador') { pal.h = '#6b5a3f'; pal.H = '#43382a'; }
  if (infected) {
    // A roupa ainda pertence ao morador; mãos e rosto já não têm o calor da pele viva.
    pal.s = ['#b7c68a', '#9eb977', '#a8c39a', '#c7cd9c'][variant % 4];
    pal.x = '#617a5b'; // bochecha funda
    pal.t = '#d5dab1'; // osso sob a pele, unhas
    pal.q = '#d4c6a3'; // dente quebrado
    pal.k = '#382c37'; // mandíbula aberta
    pal.d = '#829668'; // pele distendida
    pal.h = mix(pal.h, '#394c3d', 0.58);
    pal.c = mix(pal.c, '#424a43', localPalette ? 0.30 : 0.52);
    pal.p = mix(pal.p, PAL.breu, 0.15);
    pal.e = '#f0f8af';
  }
  pal.C = mix(pal.c, PAL.breu, 0.3);
  pal.P = mix(pal.p, PAL.breu, 0.3);
  return pal;
}

const FLAT = new Set(['e', 'm', 'k', 'q']); // olhos e marca não recebem sombreado

/** Converte fileiras de letras em canvas, com a luz do alto à esquerda e contorno de 1 px. */
export function rasterize(rows, pal, outline = PAL.breu, shade = true) {
  const w = Math.max(...rows.map((r) => r.length));
  const h = rows.length;
  const c = makeCanvas(w + 2, h + 2);
  const ctx = c.getContext('2d');
  const at = (x, y) => (y >= 0 && y < h && rows[y][x] && rows[y][x] !== '.' ? rows[y][x] : null);
  for (let y = -1; y <= h; y++) {
    for (let x = -1; x <= w; x++) {
      const ch = at(x, y);
      if (ch) {
        let color = pal[ch] ?? PAL.sirene;
        if (shade && !FLAT.has(ch)) {
          const lit = !at(x - 1, y) || !at(x, y - 1);
          const far = !at(x + 1, y) || !at(x, y + 1);
          if (lit && !far) color = mix(color, PAL.cal, 0.22);
          else if (far && !lit) color = mix(color, PAL.breu, 0.28);
        }
        ctx.fillStyle = color;
      } else if (outline && (at(x - 1, y) || at(x + 1, y) || at(x, y - 1) || at(x, y + 1))) {
        ctx.fillStyle = outline;
      } else continue;
      ctx.fillRect(x + 1, y + 1, 1, 1);
    }
  }
  // posições para a cena acender olhos e marca no escuro
  const where = (letter) => rows.flatMap((row, y) => [...row].flatMap((ch, x) => (ch === letter ? [[x + 1, y + 1]] : [])));
  c.eyes = where('e');
  c.marks = where('m');
  return c;
}

function mirror(source) {
  const c = makeCanvas(source.width, source.height);
  const ctx = c.getContext('2d');
  ctx.translate(source.width, 0);
  ctx.scale(-1, 1);
  ctx.drawImage(source, 0, 0);
  const flip = ([x, y]) => [source.width - 1 - x, y];
  c.eyes = source.eyes.map(flip);
  c.marks = source.marks.map(flip);
  return c;
}

const ZOMBIES = new Set(['arrastado', 'disparado', 'estufado', 'berrante', 'cuspidor', 'brutamontes', 'chamador', 'blindado']);
const cache = new Map();

export function facingOf(dirX, dirY) {
  if (Math.abs(dirX) > Math.abs(dirY)) return dirX < 0 ? 'l' : 's';
  return dirY < 0 ? 'u' : 'd';
}

// Acessórios presos ao corpo, com uma segunda pose durante o passo.
const REGALIA = {
  'fiscal-fantasma': [
    '....mmmmmmm....','...mwwwwwwwm...','...mwgggggwm...','...mwwwwwwwm...',
    '...mbbwwwbbm...','....wwbwbww....','....mwbbbwm....','.....wwwww.....',
  ],
  'capitao-cais': [
    '.....wwwww.....','...wwwwwwwww...','..wwwgggggwww..','..bbbbwgwbbbb..',
    '...bbgggggbb...','....bbbbbbb....',
  ],
  magnata: [
    '.....bbbbbb....','.....bggbbb....','.....bggbbb....','.....bggbbb....',
    '.....rrrrrr....','...bbbbbbbbbb..','....ggggggg....',
  ],
  maestro: [
    '...wwww.wwww...','..wwbbwgwbbww..','..ww.wwwww.ww..','..ww..www..ww..',
    '..ww.......ww..','..ww.......ww..','...w.......w...',
  ],
  sentinela: [
    '....ggggggg....','...gwwwwwwwg...','...gwwwrwwwg...','...gwwrrrwwg...',
    '...gwwwrwwwg...','...gbbbbbbbg...','....ccccccc....',
  ],
};
const uniform = { m:'#778b99', w:'#ffebc9', g:'#ffbf4f', b:'#271d2c', r:'#fc3e4b', c:'#71f5bc' };
function dressBoss(img, id, frame) {
  const crest = rasterize(REGALIA[id], uniform);
  const c = makeCanvas(19, img.height + 5);
  const ctx = c.getContext('2d');
  const hem = frame === 1 ? 2 : frame === 2 ? -2 : 0;
  const coat = id === 'sentinela' ? '#2b816c' : id === 'capitao-cais' ? '#26507c' : '#942639';
  for (let y = 8; y < c.height - 2; y++) {
    const x = 3 + Math.round(hem * (y - 8) / 9);
    ctx.fillStyle = PAL.breu;
    ctx.fillRect(x - 1, y, 15, 2);
    ctx.fillStyle = coat;
    ctx.fillRect(x, y, 13, 1);
    ctx.fillStyle = uniform.g;
    ctx.fillRect(x, y, 1, 1);
    ctx.fillRect(x + 12, y, 1, 1);
  }
  ctx.drawImage(img, (19 - img.width) >> 1, 5);
  ctx.drawImage(crest, 1, id === 'fiscal-fantasma' ? 4 : 1);
  c.eyes = [];
  c.marks = [];
  return c;
}

/** Chefes têm acessórios próprios; um recruta usa os do chefe de onde veio. */
export const regaliaOf = (actor) => (actor.role === 'civil' ? actor.bossId
  : Object.hasOwn(REGALIA, actor.specialId ?? '') ? actor.specialId : undefined);

/** Sprite de um ator. frame 0 = parado; 1 e 2 = passos. */
export function spriteFor(type, variant, facing, frame, theme = 'feira', bossId = '') {
  const v = variant % 20;
  const local = Object.hasOwn(LOCAL_RESIDENTS, theme) ? theme : 'feira';
  const key = `${local}|${type}|${v}|${facing}|${frame}|${bossId}`;
  let hit = cache.get(key);
  if (hit) return hit;
  if (facing === 'l') {
    hit = mirror(spriteFor(type, variant, 's', frame, local, bossId));
  } else {
    const localResidents = LOCAL_RESIDENTS[local];
    const costume = localResidents && type === 'morador' ? localResidents[Math.floor(v / SKIN.length) % localResidents.length] : null;
    const body = costume ?? BODIES[type] ?? BODIES.morador;
    const legSet = body.legs?.[facing === 's' ? 's' : 'd'] ?? WALK[facing === 's' ? 's' : 'd'];
    const torso = [...body[facing]];
    if (type === 'arrastado' && frame === 1 && facing === 's') {
      torso[5] = '.ccmcckst';
      torso[6] = '.cCcssst.';
      torso[7] = '.cCx.....';
    }
    if (type === 'morador' && !costume && v % 3 === 0) {
      torso[0] = '..HHHHH..';
      torso[1] = facing === 's' ? '..HHHHHHH' : '.HHHHHHH.';
    }
    hit = rasterize([...torso, ...legSet[frame]], palette(type, v, ZOMBIES.has(type), local));
  }
  if (bossId && facing !== 'l') hit = dressBoss(hit, bossId, frame);
  cache.set(key, hit);
  return hit;
}

// Ícones do painel, mesmos pixels que o resto do jogo.
const ICON_PAL = {
  o: PAL.breu, k: '#171a33', g: '#7b81a6', G: '#4a5078', y: PAL.sodio, Y: '#ffd798', d: '#3a3f66',
  m: PAL.hematoma, M: '#7d2c5c', w: PAL.cal, r: PAL.sirene, n: '#2f6b55', N: '#7cc79a',
};

const ICONS = {
  breakerOn: ['ggggggggg', 'gkkYYYkkg', 'gkkyyykkg', 'gkkyyykkg', 'gkkyyykkg', 'gkkkgkkkg', 'gkkkgkkkg', 'gkkkkkkkg', 'gkkkkkkkg', 'gkkGGGkkg', 'gkkkkkkkg', 'ggggggggg'],
  breakerOff: ['GGGGGGGGG', 'GkkkkkkkG', 'GkkdddkkG', 'GkkkkkkkG', 'GkkkkkkkG', 'GkkkGkkkG', 'GkkkGkkkG', 'GkkGGGkkG', 'GkkGGGkkG', 'GkkGGGkkG', 'GkkdddkkG', 'GGGGGGGGG'],
  doseFull: ['...www...', '...ggg...', '....w....', '...gwg...', '..gmmmg..', '..gwmmg..', '..gwmmg..', '..gmmmg..', '..gmmMg..', '..gmMMg..', '...gMg...', '....g....'],
  doseEmpty: ['...GGG...', '...GGG...', '....G....', '...GkG...', '..GkkkG..', '..GkkkG..', '..GkkkG..', '..GkkkG..', '..GkkkG..', '..GkkkG..', '...GkG...', '....G....'],
  pause: ['.........', '.ww...ww.', '.ww...ww.', '.ww...ww.', '.ww...ww.', '.ww...ww.', '.ww...ww.', '.ww...ww.', '.........'],
  speed1: ['.........', 'gg...gg..', 'gggg.gggg', 'ggggggggg', 'ggggggggg', 'gggg.gggg', 'gg...gg..', '.........', '.........'],
  speed2: ['.........', 'yy...yy..', 'yyyy.yyyy', 'yyyyyyyyy', 'yyyyyyyyy', 'yyyy.yyyy', 'yy...yy..', '.........', '.........'],
  soundOn: ['....w....', '...ww..w.', 'wwwww.w.w', 'wwwww.w.w', 'wwwww.w.w', 'wwwww.w.w', '...ww..w.', '....w....', '.........'],
  // fusível de cartucho: duas tampas de metal e o vidro com o filamento
  fuseOn: ['gg.....gg', 'ggwwwwwgg', 'ggyYyYygg', 'GGwwwwwGG', 'GG.....GG'],
  fuseOff: ['GG.....GG', 'GGGGGGGGG', 'GGkkkkkGG', 'GGGGGGGGG', 'GG.....GG'],
  sample: ['.wwwww.', '..g.g..', '..g.g..', '..gmg..', '.gmmmg.', 'gmmwmmg', 'gmmmmMg', '.gmMMg.', '..ggg..'],
  // nota de real: moldura, miolo claro e o selo no meio
  note: ['nnnnnnnnnnn', 'nwNNNNNNNwn', 'nNNNwwwNNNn', 'nNNwNNNwNNn', 'nNNNwwwNNNn', 'nwNNNNNNNwn', 'nnnnnnnnnnn'],
  // isca: rádio de pilha com antena
  isca: ['......g..', '.....g...', '....g....', 'yyyyyyyyy', 'ykkkyyyyy', 'ykgkyywyy', 'ykgkyyyyy', 'ykkkyywyy', 'yyyyyyyyy'],
  // estouro: clarão de contágio
  estouro: ['m...m...m', '.m..m..m.', '..m.M.m..', '...mmm...', 'mmMmwmMmm', '...mmm...', '..m.M.m..', '.m..m..m.', 'm...m...m'],
  // pane: lâmpada riscada
  pane: ['.....ggr.', '..gggrrg.', '.gkkrrkg.', '.gkrrkkg.', '..rrkkg..', '.rrgGg...', '...GgG...', '...ggg...'],
  // evoluir: hélice subindo
  evoluir: ['....w....', '...www...', '..wwwww..', '....w....', '.m.....y.', '..m...y..', '...mwy...', '...ywm...', '..y...m..', '.y.....m.'],
  soundOff: ['....g....', '...gg....', 'ggggg.r.r', 'ggggg..r.', 'ggggg..r.', 'ggggg.r.r', '...gg....', '....g....', '.........'],
};

const propCache = new Map();
/** Os mesmos desenhos dos ícones, como objeto no chão, com contorno escuro. */
export function propSprite(name) {
  let img = propCache.get(name);
  if (!img) {
    img = rasterize(ICONS[name], ICON_PAL, PAL.breu, false);
    propCache.set(name, img);
  }
  return img;
}

const iconCache = new Map();
export function iconURL(name) {
  let url = iconCache.get(name);
  if (!url) {
    url = rasterize(ICONS[name], ICON_PAL, null, false).toDataURL();
    iconCache.set(name, url);
  }
  return url;
}

// Uma caveira de 5 × 5 substitui a gota abstrata; legível mesmo sem distinguir as cores.
const MARK = ['.bbb.', 'bwbwb', 'bkbkb', '.bkb.', '.b.b.'];
let markImage;
export function infectionMark() {
  markImage ??= rasterize(MARK, { b: '#b9d594', w: '#dfebba', k: '#323b36' }, PAL.breu, false);
  return markImage;
}

/** Olho no escuro: ponto claro com brilho curto em cruz. Só existe na cidade, nunca na interface. */
export function drawEye(ctx, x, y) {
  ctx.fillStyle = 'rgba(138,240,196,.5)';
  ctx.fillRect(x - 1, y, 3, 1);
  ctx.fillStyle = 'rgba(138,240,196,.28)';
  ctx.fillRect(x, y - 1, 1, 3);
  ctx.fillStyle = '#c4ffe2';
  ctx.fillRect(x, y, 1, 1);
}

/** Folha de conferência: cada tipo de frente e de lado, colorido e preenchido de preto. */
export function contactSheet(scale = 6, theme = 'feira') {
  const types = Object.keys(BODIES);
  const sheet = makeCanvas(types.length * 19 * scale, 74 * scale);
  const ctx = sheet.getContext('2d');
  ctx.imageSmoothingEnabled = false;
  ctx.fillStyle = '#8d8a94';
  ctx.fillRect(0, 0, sheet.width, sheet.height);
  types.forEach((type, i) => {
    ['d', 's', 'u'].forEach((facing, row) => {
      const s = spriteFor(type, i, facing, 0, theme);
      ctx.drawImage(s, (i * 19 + 1) * scale, (row * 18 + 1) * scale, s.width * scale, s.height * scale);
    });
    const s = spriteFor(type, i, 'd', 0, theme);
    const black = makeCanvas(s.width, s.height);
    const b = black.getContext('2d');
    b.drawImage(s, 0, 0);
    b.globalCompositeOperation = 'source-in';
    b.fillStyle = '#000';
    b.fillRect(0, 0, s.width, s.height);
    ctx.drawImage(black, (i * 19 + 1) * scale, 55 * scale, s.width * scale, s.height * scale);
  });
  return sheet;
}
