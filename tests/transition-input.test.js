import test from 'node:test';
import assert from 'node:assert/strict';
import { createTransition } from '../src/ui/transition.js';

test('duas ativações antes da troca escurecida não reiniciam a partida duas vezes', async ()=>{
  const overlay={classList:{remove(){},add(){}},offsetWidth:0};
  const transition=createTransition(overlay);
  const swaps=[];
  transition.run(()=>swaps.push('primeiro'),false);
  transition.run(()=>swaps.push('duplicado'),false);
  assert.deepEqual(swaps,[],'a segunda ativação não antecipa a primeira');
  await new Promise(resolve=>setTimeout(resolve,280));
  assert.deepEqual(swaps,['primeiro']);
  transition.run(()=>swaps.push('nova'),true);
  assert.deepEqual(swaps,['primeiro','nova']);
});
