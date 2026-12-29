import test from 'node:test';
import assert from 'node:assert/strict';
import { createPowers, evolutionName, abilityName, ABILITY_KEYS } from '../src/ui/powers.js';
import { DICTS, setLang, t as translate } from '../src/ui/i18n.js';
import { ABILITIES, EVOLUTIONS, SPECIALS } from '../src/sim/catalogo.js';
import { createScreens } from '../src/ui/screens.js';
import { createCameraFeed } from '../src/ui/camera-feed.js';
import { drawLetter } from '../src/ui/title.js';
import { createHud } from '../src/ui/hud.js';
import { defaultSave, UPGRADES } from '../src/persist/save.js';

class Element {
  children = [];
  dataset = {};
  style = {};
  attrs = {};
  textContent = '';
  classes = new Set();
  classList = {toggle:(name,on)=>{ if(on)this.classes.add(name);else this.classes.delete(name); },add:name=>this.classes.add(name),remove:name=>this.classes.delete(name)};
  append(...nodes) { for(const n of nodes){if(n.parent)n.parent.children=n.parent.children.filter(c=>c!==n);n.parent=this;this.children.push(n);} }
  before(node) { const p=this.parent;node.parent=p;p.children.splice(p.children.indexOf(this),0,node); }
  after(node) { const p=this.parent;node.parent=p;p.children.splice(p.children.indexOf(this)+1,0,node); }
  replaceChildren(...nodes) { for(const n of this.children)n.parent=null;this.children=[];this.append(...nodes); }
  setAttribute(k,v) { this.attrs[k]=v; }
  toggleAttribute(k,on) { if(on)this.attrs[k]='';else delete this.attrs[k]; return on; }
  get lastChild() { return this.children.at(-1); }
  remove() { if(this.parent) this.parent.children=this.parent.children.filter(c=>c!==this); this.parent=null; }
  querySelectorAll(selector) {
    if(selector==='.elenco li') return [];
    const candidates=selector.split(', ');
    return all(this).filter(n=>candidates.some(s=>s==='.regra-central'?n.className==='regra-central':s===`[data-t="${n.dataset.t}"]`));
  }
  querySelector(selector) {
    const match = /^\[data-acao="([^"]+)"\]$/.exec(selector);
    return match ? all(this).find(n=>n.dataset.acao===match[1]) ?? null : null;
  }
}

// Spy do Canvas 2D: o código real de rasterização/desenho roda e registra as operações.
// Não pretende codificar PNG ou testar aparência pixel a pixel.
class Canvas extends Element {
  width = 300;
  height = 150;
  fills = 0;
  colors = [];
  drawings = [];
  context = {
    canvas: this,
    clearRect() {},
    fillRect: () => { this.fills++; this.colors.push(this.context.fillStyle); },
    drawImage: (source, ...args) => { this.drawings.push({ source, args }); },
  };
  getContext(kind) { assert.equal(kind,'2d'); return this.context; }
  toDataURL(kind='image/png') {
    assert.equal(kind,'image/png');
    assert.ok(this.fills>0, 'o retrato realmente fez operações de pintura');
    return 'data:image/png;base64,MOCK';
  }
}
const all = root => [...root.children, ...root.children.flatMap(all)];
const one = (root, id) => all(root).find(n=>n.dataset.id===id);
const value = (node,cls) => all(node).find(n=>n.className===cls)?.textContent;

function mockDOM(t, names) {
  const ids=Object.fromEntries(names.map(id=>[id,new Element()]));
  const doc = {
    createElement: tag => tag==='canvas' ? new Canvas() : new Element(),
    getElementById: id => ids[id],
    querySelectorAll: () => [],
    addEventListener() {},
  };
  const previousDoc=globalThis.document, previousWindow=globalThis.window;
  globalThis.document=doc;
  globalThis.window={innerWidth:1200,innerHeight:800,devicePixelRatio:1,addEventListener(){}};
  t.after(()=>{
    if(previousDoc===undefined) delete globalThis.document;else globalThis.document=previousDoc;
    if(previousWindow===undefined) delete globalThis.window;else globalThis.window=previousWindow;
  });
  return {ids,doc};
}

test('loja distingue compra, bloqueio, falta de saldo, ativa e feedback sem alterar estado',t=>{
  setLang('pt');
  assert.equal(DICTS.pt['evo.buy'],'Comprar');
  const {ids,doc}=mockDOM(t,['poderes','abas','ramos','evo-saldo','evo-aviso']);
  const header=new Element();header.append(ids['evo-saldo']);
  const shop=new Element();shop.append(ids.abas,ids.ramos,ids['evo-aviso']);
  const ui=createPowers(doc);
  ui.relabel();
  const specimen=all(shop).find(n=>n.className==='evo-amostra');
  const sample=all(specimen).find(n=>n instanceof Canvas);
  assert.equal(sample.width,21);
  assert.equal(sample.height,24);
  assert.ok(sample.fills>0,'amostra desenha sombra');
  assert.equal(sample.drawings.length,1,'amostra desenha um sprite');
  assert.ok(sample.drawings[0].source.fills>0,'sprite do zumbi foi rasterizado');
  const catalog=all(shop).find(n=>n.className==='evo-poder-catalogo');
  assert.equal(catalog.children[1].children.length,ABILITIES.length);
  const state={money:12,evolved:{}};
  const before=structuredClone(state);
  ui.sheet(state);
  assert.deepEqual(state,before);
  assert.equal(ids['evo-saldo'].textContent,'R$ 12');
  const basic=one(ids.ramos,'incubacao'),locked=one(ids.ramos,'mordida'),poor=one(ids.ramos,'vida');
  assert.equal(value(basic,'evo-estado'),'Comprar');
  assert.equal(value(locked,'evo-estado'),translate('evo.locked',evolutionName('incubacao')));
  assert.ok(value(locked,'evo-texto').length);
  assert.equal(locked.attrs['aria-disabled'],'true');
  assert.equal(value(poor,'evo-estado'),translate('upgrades.missing',EVOLUTIONS.find(e=>e.id==='vida').cost-state.money));
  const cost=EVOLUTIONS.find(e=>e.id==='incubacao').cost;
  state.money-=cost;state.evolved.incubacao=true;
  ui.sheet(state);
  assert.equal(ids['evo-aviso'].textContent,translate('evo.purchased',evolutionName('incubacao')));
  assert.ok(ids['evo-aviso'].classes.has('compra-ok'));
  assert.equal(one(ids.ramos,'incubacao').attrs['aria-disabled'],'true');
  assert.equal(ids['evo-saldo'].textContent,'R$ '+state.money);
  ui.sheet(state,'erro');
  assert.equal(ids['evo-aviso'].textContent,'erro');
  assert.ok(!ids['evo-aviso'].classes.has('compra-ok'));
  ui.sheet({...state,evolved:{incubacao:true,vida:true}});
  assert.equal(ids['evo-aviso'].textContent,'');
  assert.equal(header.children.length,1);
  assert.equal(header.children[0].className,'evo-carteira');
});


test('loja permanente mostra desbloqueio, equipamento, retratos e preços reais sem mutar save', t => {
  setLang('pt');
  const {ids,doc}=mockDOM(t,['menu','como','melhorias','pausa','resultado','evoluir','letreiro','camera-original','camera-specimen','camera-number','postes','resultado-texto','lista-melhorias','lista-especiais','caixa','aviso-melhorias']);
  const back=new Element();back.dataset.acao='voltar';
  ids.melhorias.append(ids.caixa,ids['lista-melhorias'],ids['lista-especiais'],ids['aviso-melhorias'],back);
  ids.resultado.append(ids.postes,ids['resultado-texto']);
  const ui=createScreens(doc,{onAction(){}});
  const save=defaultSave();
  save.money=150;
  const before=structuredClone(save);
  ui.upgrades(save,UPGRADES,'menu');
  assert.deepEqual(save,before);
  const cards=()=>ids['lista-especiais'].children;
  assert.equal(cards().length,SPECIALS.length);
  for(const entry of SPECIALS){
    const card=cards().find(n=>n.dataset.special===entry.id);
    if(entry.boss) assert.match(value(card,'especial-preco'),/chefe/);
    else assert.equal(value(card,'especial-preco'),`R$ ${entry.cost}`);
    const action=card.children[2];
    assert.equal(action.dataset.acao,'comprar-especial');
    assert.equal(action.dataset.id,entry.id);
    assert.equal(action.disabled,!!entry.boss||save.money<entry.cost);
    assert.match(card.children[0].children[0].src,/^data:image\/png;base64,/);
  }

  save.specials={unlocked:[SPECIALS[0].id,SPECIALS[1].id],equipped:SPECIALS[0].id};
  save.money=0;
  const secondBefore=structuredClone(save);
  ui.upgrades(save,UPGRADES,'menu');
  assert.deepEqual(save,secondBefore);
  const selected=cards().find(n=>n.dataset.special===SPECIALS[0].id);
  const other=cards().find(n=>n.dataset.special===SPECIALS[1].id);
  assert.ok(selected.classes.has('equipado'));
  assert.equal(selected.children[2].dataset.id,'normal');
  assert.equal(selected.children[2].dataset.acao,'equipar-especial');
  assert.equal(other.children[2].dataset.id,SPECIALS[1].id);
  assert.equal(other.children[2].dataset.acao,'equipar-especial');
  assert.equal(other.children[2].disabled,false);
});


test('Especial é uma ação genérica, somente disponível com equip, dose e conversão livre', t=>{
  setLang('pt');
  const {ids,doc}=mockDOM(t,['poderes','abas','ramos','evo-saldo','evo-aviso']);
  const header=new Element();header.append(ids['evo-saldo']);
  const shop=new Element();shop.append(ids.abas,ids.ramos,ids['evo-aviso']);
  const ui=createPowers(doc);
  ui.relabel();
  const field=all(ids.poderes).find(e=>e.dataset.acao==='especial');
  const state={money:0,evolved:{},cooldown:{},actors:[],doses:2,specialId:null,specialUsed:false};
  ui.update(state,null);
  assert.equal(field.hidden,true);
  state.specialId='touro';
  const before=structuredClone(state);
  ui.update(state,null);
  assert.deepEqual(state,before);
  assert.equal(field.hidden,false);
  assert.equal(field.disabled,false);
  assert.equal(field.dataset.atalho,'G');
  assert.equal(value(field,'nome'),translate('special.activate'));
  assert.equal(value(field,'preco'),translate('special.readyShort'));
  assert.equal(field.attrs['aria-label'],translate('special.ready'));
  assert.ok(!field.attrs['aria-label'].includes('Touro'));
  ui.update(state,'special');
  assert.equal(field.attrs['aria-pressed'],'true');
  state.actors=[{role:'civil',mode:'incubating',specialCandidate:true}];
  ui.update(state,null);
  assert.equal(field.disabled,true);
  assert.equal(value(field,'preco'),translate('special.pending'));
  state.actors=[];state.specialUsed=true;
  ui.update(state,null);
  assert.equal(field.disabled,true);
  assert.equal(value(field,'preco'),translate('special.spent'));
  state.specialUsed=false;state.doses=0;
  ui.update(state,null);
  assert.equal(field.disabled,true);
  assert.equal(value(field,'preco'),translate('special.noDose'));
});


test('camera alterna as quatro vistas e volta à original com movimento reduzido',t=>{
  const {ids}=mockDOM(t,['camera-original','camera-specimen','camera-number']);
  const original=ids['camera-original'],specimen=ids['camera-specimen'],number=ids['camera-number'];
  const ui=createCameraFeed(original,specimen,number);
  assert.equal(specimen.hidden,true);
  assert.equal(number.textContent,'CAM 01');
  ui.update(5300,false);
  assert.equal(number.textContent,'CAM 01');
  ui.update(100,false);
  assert.equal(original.attrs.hidden,'');
  assert.equal(specimen.hidden,false);
  assert.equal(number.textContent,'CAM 02');
  assert.match(specimen.src,/^data:image\/png;base64,/);
  ui.update(5400,false);
  assert.equal(number.textContent,'CAM 03');
  ui.update(5400,false);
  assert.equal(number.textContent,'CAM 04');
  ui.update(5400,false);
  assert.equal(number.textContent,'CAM 01');
  assert.equal(original.attrs.hidden,undefined);
  ui.update(5400,false);
  ui.update(1000,true);
  assert.equal(number.textContent,'CAM 01');
  assert.equal(specimen.hidden,true);
  ui.update(5399,false);
  assert.equal(number.textContent,'CAM 01');
  ui.update(1,false);
  assert.equal(number.textContent,'CAM 02');
  ui.reset();
  assert.equal(number.textContent,'CAM 01');
});

test('o letreiro usa uma face vermelha saturada mesmo sem piscar', t=>{
  mockDOM(t,[]);
  for(const on of [true,false]){
    const canvas=drawLetter('B',on);
    const red=canvas.colors.filter(c=>{
      const [r,g,b]=c.match(/\w{2}/g).map(n=>parseInt(n,16));
      return r>=128 && g<80 && b<96 && r>=g*2 && r>=b*2;
    });
    assert.ok(red.length>canvas.colors.length*.35, 'face vermelha deve dominar o contorno');
  }
});

test('tutorial usa os poderes, custos, atalhos e catálogo reais em ambos os idiomas',t=>{
  const idsList=['menu','como','melhorias','pausa','resultado','evoluir','letreiro','camera-original','camera-specimen','camera-number','postes','resultado-texto','lista-melhorias','lista-especiais','caixa','aviso-melhorias','como-meta','como-dinheiro','como-poderes'];
  const {ids,doc}=mockDOM(t,idsList);
  ids.melhorias.append(ids['lista-melhorias'],ids['lista-especiais']);
  ids.resultado.append(ids.postes,ids['resultado-texto']);
  const rule=new Element();rule.className='regra-central';
  const cut=new Element();cut.dataset.t='how.cut';
  const cutText=new Element();cutText.dataset.t='how.cutText';
  const back=new Element();back.dataset.acao='voltar';
  const play=new Element();play.dataset.acao='jogar';
  ids.como.append(rule,cut,cutText,back,play,ids['como-meta'],ids['como-dinheiro'],ids['como-poderes']);
  const ui=createScreens(doc,{onAction(){}});
  for(const language of ['pt','en']){
    setLang(language);
    ui.how({noBlackout:true,stars:[22,25,30],refundEvery:0},'pausa');
    assert.equal(rule.hidden,true);
    assert.equal(cut.hidden,true);
    assert.equal(cutText.hidden,true);
    assert.equal(play.hidden,true);
    assert.equal(ids['como-poderes'].children.length,ABILITIES.length);
    for(const [index,ability] of ABILITIES.entries()){
      const [icon,copy,cost]=ids['como-poderes'].children[index].children;
      assert.match(icon.src,/^data:image\/svg\+xml,/);
      assert.equal(copy.children[0].textContent,abilityName(ability.id));
      assert.equal(cost.textContent,`R$ ${ability.cost}`);
      assert.equal(cost.children[0].textContent,ABILITY_KEYS[ability.id]);
    }
  }
});

test('selo de meta marca somente conversões reais e reinicia na próxima fase',t=>{
  setLang('pt');
  const idList=['disjuntores','ampolas','barra-cheia','barra','marcos','grupo-contagio','grupo-alerta','alerta','grupo-saldo','cortes-texto','doses-texto','saldo','conta','alerta-valor','alerta-cheio'];
  const {ids,doc}=mockDOM(t,idList);
  const ui=createHud(doc);
  const state={cuts:0,doses:2,money:0,converted:9,totalCivilians:20,level:{stars:[10,15,20]},alert:0.25};
  const before=structuredClone(state);
  ui.setup(state);
  assert.deepEqual(state,before);
  assert.equal(ids['grupo-contagio'].dataset.meta,'pendente');
  assert.equal(ids.barra.dataset.metaLabel,'');
  state.converted=10;
  ui.update(state);
  assert.equal(ids['grupo-contagio'].dataset.meta,'batida');
  assert.equal(ids.barra.dataset.metaLabel,translate('finish.goalReached'));
  assert.ok(ids.barra.attrs['aria-valuetext'].includes(translate('finish.goalReached')));
  ui.setup({...state,converted:0});
  assert.equal(ids['grupo-contagio'].dataset.meta,'pendente');
  assert.equal(ids.barra.dataset.metaLabel,'');
  assert.ok(!ids.barra.attrs['aria-valuetext'].includes(translate('finish.goalReached')));
});
