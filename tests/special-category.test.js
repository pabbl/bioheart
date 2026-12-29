import test from 'node:test';
import assert from 'node:assert/strict';
import {createGame, step} from '../src/sim/index.js';
import {em,fase,correr} from './fase.js';
import {civilKind} from '../src/ui/people.js';
import {t,setLang} from '../src/ui/i18n.js';

test('conversão especial de morador em Touro conserva a categoria civil original na notícia',()=>{
  const state=createGame(fase({civilians:[em('morador',65,60),em('morador',120,100)]}),{},1,'touro');
  const actor=state.actors[0];
  step(state,[{type:'dose',actorId:actor.id,special:true}]);
  const events=correr(state,4,ev=>ev.some(e=>e.type==='converted'));
  const conversion=events.find(e=>e.type==='converted');
  assert.equal(actor.type,'brutamontes');
  assert.equal(conversion.specialId,'touro');
  assert.equal(conversion.civilType,'morador');
  for(const lang of ['pt','en']){
    setLang(lang);
    const original=t(`type.${conversion.civilType}`);
    assert.notEqual(civilKind(actor),original);
    assert.notEqual(t('news.first',original,'Praça'),t('news.first',civilKind(actor),'Praça'));
  }
});
