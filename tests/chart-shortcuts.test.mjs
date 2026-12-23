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

import {chainBindings,chainCommand,drawingCommand} from '../src/data/chart-shortcuts.mjs';
test('drawing commands share their key space with navigation while reserved modifiers and repeats pass through',()=>{
  const assignments=chartBindings({zoomIn:'D',trend:'D',fib:'J',undo:'U',copy:'R',visible:'C'});
  assert.equal(assignments.trend,undefined);
  assert.equal(drawingCommand({key:'j'},assignments),'fib');
  assert.equal(chartCommand({key:'j'},assignments),null);
  for(const flag of ['ctrlKey','metaKey','altKey','shiftKey','repeat','isComposing','defaultPrevented'])
    assert.equal(drawingCommand({key:'u',[flag]:true},assignments),undefined);
  assert.equal(drawingCommand({key:'R'},assignments),'copy');
  assert.equal(drawingCommand({key:'c'},assignments),'visible');
});
test('chain shortcuts support reassignment, disabling and duplicate suppression',()=>{
  assert.equal(chainCommand({key:'q'},chainBindings(null)),'qqq');
  const custom=chainBindings({qqq:'S',spy:'',atm:'S',lower:'??'});
  assert.equal(chainCommand({key:'s'},custom),'qqq');
  assert.equal(custom.atm,'');
  assert.equal(custom.spy,'');
  assert.equal(chainCommand({key:'['},custom),'lower');
  assert.equal(chainCommand({key:'q'},custom),undefined);
  assert.equal(chainCommand({key:'s',metaKey:true},custom),undefined);
});
