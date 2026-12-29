import test from 'node:test';
import assert from 'node:assert/strict';
import {defaultSave,loadSave,writeSave,normalizeVolume,SAVE_KEY} from '../src/persist/save.js';

function storageFor(data){
  let raw=JSON.stringify(data);
  return {getItem:()=>raw,setItem:(key,value)=>{assert.equal(key,SAVE_KEY);raw=value;}};
}
test('volume independente 0/100, recarrega e não muda mute ou posse de especiais',()=>{
  const data={...defaultSave(),money:231,best:{porto:{stars:2,converted:43}},
    specials:{unlocked:['touro'],equipped:'touro'},
    settings:{sound:false,motion:true,musicVolume:0,effectsVolume:100}};
  const storage=storageFor(null);
  assert.ok(writeSave(storage,data));
  assert.deepEqual(loadSave(storage),data);
});
test('v1/v2/v3 sem volumes preservam saldo, recordes e defaults 70/80',()=>{
  for(const version of [1,2,3]){
    const data={version,[version===1?'samples':'money']:321,best:{feira:{stars:1,converted:23}},
      settings:{sound:false,motion:false},...(version===3?{specials:{unlocked:['touro'],equipped:'touro'}}:{})};
    const save=loadSave(storageFor(data));
    assert.equal(save.money,321);
    assert.deepEqual(save.best,data.best);
    assert.deepEqual(save.settings,{sound:false,motion:false,musicVolume:70,effectsVolume:80});
    if(version===3)assert.deepEqual(save.specials,data.specials);
  }
});
test('volumes fora do limite são truncados; tipo inválido usa padrão',()=>{
  for(const [raw,expect] of [[-20,0],[300,100],[12.6,13],[null,70],['42',70],[false,70]]){
    assert.equal(normalizeVolume(raw,70),expect);
    const data={...defaultSave(),settings:{musicVolume:raw,effectsVolume:37}};
    const save=loadSave(storageFor(data));
    assert.equal(save.settings.musicVolume,expect);
    assert.equal(save.settings.effectsVolume,37);
  }
});
