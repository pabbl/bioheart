import test from 'node:test';
import assert from 'node:assert/strict';
import { SPECIALS } from '../src/sim/catalogo.js';
import { applyResult, buyUpgrade, buySpecial, equipSpecial, defaultSave, loadSave, transactSpecial, SAVE_KEY, writeSave } from '../src/persist/save.js';

function storageFor(data) {
  let value = JSON.stringify(data); let writes = 0;
  return { getItem:()=>value, setItem:(_k,v)=>{ writes++; value=v; }, get writes(){ return writes; } };
}

test('v1 e v2 mantêm progresso, configurações e recordes; não inventam desbloqueios',()=>{
  for(const version of [1,2]){
    const original={ version, [version===1?'samples':'money']:370, upgrades:{dose:2,strain:1},
      best:{feira:{stars:2,converted:40},porto:{stars:1,converted:26}}, settings:{sound:false,motion:false},
      specials:{unlocked:['touro'],equipped:'touro'} };
    const s=loadSave(storageFor(original));
    assert.equal(s.version,3);assert.equal(s.money,370);assert.equal(s.upgrades.dose,2);
    assert.deepEqual(s.best,original.best);assert.deepEqual(s.settings,{...original.settings,musicVolume:70,effectsVolume:80});
    assert.deepEqual(s.specials,{unlocked:[],equipped:null});
  }
});
test('v3 valida IDs, elimina duplicatas e desequipa quem não pertence ao jogador',()=>{
  const data={...defaultSave(),money:40,specials:{unlocked:['touro','touro','desconhecido',3,'azinhavre'],equipped:'sino'}};
  assert.deepEqual(loadSave(storageFor(data)).specials,{unlocked:['touro','azinhavre'],equipped:null});
  data.specials.equipped='touro';
  assert.equal(loadSave(storageFor(data)).specials.equipped,'touro');
});
test('compra e equipamento são independentes, saldo só muda na primeira compra',()=>{
  const start={...defaultSave(),money:500};
  const id=SPECIALS[0].id;
  const bought=buySpecial(start,id);
  assert.equal(bought.money,500-SPECIALS[0].cost);
  assert.deepEqual(bought.specials,{unlocked:[id],equipped:null});
  assert.equal(buySpecial(bought,id),null);
  assert.equal(buySpecial(start,'bad-id'),null);
  assert.equal(buySpecial({...start,money:SPECIALS[0].cost-1},id),null);
  assert.equal(equipSpecial(bought,'bad-id'),null);
  assert.equal(equipSpecial(bought,SPECIALS[1].id),null);
  const selected=equipSpecial(bought,id);
  assert.equal(selected.money,bought.money);
  assert.equal(selected.specials.equipped,id);
  assert.equal(equipSpecial(selected,id),null);
  assert.equal(equipSpecial(selected,null).specials.equipped,null);
  assert.deepEqual(start.specials,{unlocked:[],equipped:null});
});
test('compra bloqueada pelo storage preserva saldo e desbloqueios; um clique duplo não cobra de novo',()=>{
  const start={...defaultSave(),money:500};
  const id=SPECIALS[0].id;
  const failure=transactSpecial({setItem(){throw new Error('quota');}},start,'buy',id);
  assert.equal(failure.reason,'storage');assert.strictEqual(failure.data,start);
  const storage=storageFor(start);
  const bought=transactSpecial(storage,start,'buy',id);
  assert.equal(bought.ok,true);assert.equal(storage.writes,1);
  const again=transactSpecial(storage,loadSave(storage),'buy',id);
  assert.equal(again.ok,false);assert.equal(storage.writes,1);
  const selected=transactSpecial(storage,loadSave(storage),'equip',id);
  assert.equal(selected.ok,true);assert.equal(storage.writes,2);
  assert.deepEqual(loadSave(storage),selected.data);
  assert.equal(selected.data.money,500-SPECIALS[0].cost);
  const no=transactSpecial({setItem(){throw new Error('blocked');}},selected.data,'equip',null);
  assert.equal(no.ok,false);assert.equal(no.data.specials.equipped,id);
});
test('resultado e melhoria normal preservam o especial comprado/equipado em nova fase',()=>{
  const id=SPECIALS[0].id;
  const equipped=equipSpecial(buySpecial({...defaultSave(),money:999},id),id);
  const won=applyResult(equipped,'rio',{status:'won',money:42,stars:1,converted:30}).data;
  const upgraded=buyUpgrade(won,'dose');
  const storage=storageFor(null);assert.ok(writeSave(storage,upgraded));
  const reloaded=loadSave(storage);
  assert.equal(reloaded.specials.equipped,id);
  assert.deepEqual(reloaded.specials.unlocked,[id]);
  assert.equal(reloaded.best.rio.stars,1);
  assert.equal(reloaded.upgrades.dose,1);
});
