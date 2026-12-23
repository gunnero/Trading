import assert from 'node:assert/strict';
import {test} from 'node:test';
import {chartBindings,chartCommand} from '../src/data/chart-shortcuts.mjs';

test('chart shortcuts ignore invalid letters, duplicate choices and reserved browser controls',()=>{
  const raw={zoomIn:'Z',scaleIn:'S',auto:'A',down:'Z',extra:'D'};
  assert.deepEqual(chartBindings(raw),{zoomIn:'Z',scaleIn:'S'});
  let stopped=false;
  const input={key:'s',preventDefault(){stopped=true;}};
  const event=chartCommand(input,raw);
  assert.equal(event.key,'+');
  assert.equal(event.shiftKey,true);
  event.preventDefault();
  assert.equal(stopped,true);
  for(const flag of ['altKey','metaKey','shiftKey','ctrlKey','isComposing','defaultPrevented'])assert.equal(chartCommand({...input,[flag]:true},raw),null);
  assert.equal(chartCommand({key:'a'},raw),null);
});
