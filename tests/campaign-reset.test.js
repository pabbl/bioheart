import test from 'node:test';
import assert from 'node:assert/strict';
import { defaultSave,loadSave,transactResetCampaign,transactUpgrade,SAVE_KEY } from '../src/persist/save.js';

test('save v3 antigo recebe melhorias zero; valores inválidos não viram bônus nem compras NaN',()=>{
  const data={...defaultSave(),money:999,upgrades:{fuse:1,rastroDenso:'2',olfato:9}};
  const s=loadSave({getItem:()=>JSON.stringify(data)});
  assert.equal(s.upgrades.fuse,1);
  assert.equal(s.upgrades.rastroDenso,0);
  assert.equal(s.upgrades.olfato,2);
  assert.equal(loadSave({getItem:()=>JSON.stringify({...data,upgrades:{fuse:1}})}).upgrades.olfato,0);
  assert.equal(transactUpgrade({setItem(){throw 1}},s,'rastroDenso').data,s);
  const paid=transactUpgrade({setItem(){}},s,'rastroDenso');
  assert.equal(paid.data.money,s.money-42);
  assert.equal(paid.data.upgrades.rastroDenso,1);
});
test('nova campanha substitui apenas progresso, preserva áudio/movimento e outras chaves',()=>{
  const old={...defaultSave(),money:444,best:{rio:{stars:3,converted:68}},
    upgrades:{...defaultSave().upgrades,olfato:2,rastroDenso:1,dose:2},
    specials:{unlocked:['touro'],equipped:'touro'},settings:{sound:false,motion:false,musicVolume:0,effectsVolume:26}};
  const storage=new Map([[SAVE_KEY,JSON.stringify(old)],['bioheart.lang','en'],['bioheart.music.v1','off']]);
  let writes=0;
  const result=transactResetCampaign({setItem(key,value){writes++;storage.set(key,value);}},old);
  assert.equal(result.ok,true);assert.equal(writes,1);
  const clean=defaultSave();clean.settings=old.settings;clean.campaignGeneration=1;
  assert.deepEqual(result.data,clean);
  assert.deepEqual(JSON.parse(storage.get(SAVE_KEY)),clean);
  assert.equal(storage.get('bioheart.lang'),'en');
  assert.equal(storage.get('bioheart.music.v1'),'off');
  assert.equal(old.money,444); // entrada não é mutada
  const fail=transactResetCampaign({setItem(){throw Error('quota');}},old);
  assert.equal(fail.ok,false);assert.strictEqual(fail.data,old);
});
