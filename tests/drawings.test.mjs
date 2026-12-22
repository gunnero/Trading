import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {openWorkspaceStore,initialWorkspace,validateWorkspace} from '../server/workspace.mjs';
import {validateDrawings,timeIndex,indexTime,MAX_DRAWINGS,translateDrawings,canCopyDrawing} from '../src/data/drawings.mjs';
const line={id:'my-line',type:'trend',color:'#efbd4e',points:[{time:1792758600,price:701.15},{time:1792845000,price:712.55}]};
test('Drawings survive a workspace restart without modifying imported levels or preferences',t=>{
 const directory=mkdtempSync(join(tmpdir(),'opening-bell-drawings-'));t.after(()=>rmSync(directory,{recursive:true,force:true}));let store=openWorkspaceStore({directory});const before=store.read();
 const saved=store.save({...before.data,chartDrawings:{'QQQ|4h':[line],'NASDAQ:NVDA|2m':[{id:'note',type:'text',color:'#73b8ff',points:[line.points[0]],text:'Wait <not markup>'}]}},before.revision);
 store.close();store=openWorkspaceStore({directory});assert.deepEqual(store.read(),saved);assert.equal(saved.data.levelText,before.data.levelText);assert.deepEqual(saved.data.preferences,before.data.preferences);store.close();
});
test('Invalid coordinates, scopes, duplicate identifiers and drawing limits reject the whole save',()=>{
 for(const chartDrawings of [null,[],{'QQQ|3m':[line]},{'SPOT:QQQ|4h':[line]},{'QQQ|4h':[line,line]},{'QQQ|4h':[{...line,color:'url(https://bad.example)'}]},{'QQQ|4h':[{...line,points:[{time:1,price:Infinity},line.points[1]]}]},{'QQQ|4h':[{...line,points:[line.points[0]]}]},{'QQQ|4h':[{...line,type:'text',points:[line.points[0]],text:''}]},{'QQQ|4h':Array.from({length:MAX_DRAWINGS+1},(_,i)=>({...line,id:String(i)}))}])assert.throws(()=>validateWorkspace({...initialWorkspace(),chartDrawings}),e=>e.status===400);
 assert.equal(validateWorkspace(initialWorkspace()).chartDrawings,undefined);assert.equal(validateDrawings({'US2Y|D':[{id:'zero',type:'horizontal',color:'#e8edf0',points:[{time:123,price:0}]}]})['US2Y|D'][0].points[0].price,0);
});
test('Anchors retain source times across rolling history and missing anchors do not clamp to another candle',()=>{
 const times=[100,200,500,600];assert.equal(timeIndex(times,200),1);assert.equal(timeIndex(times,350),1.5);assert.equal(indexTime(times,1.5),350);assert.equal(timeIndex([200,500,600,900],200),0);assert.equal(timeIndex([200,500,600],100),null);assert.equal(timeIndex(times,700),null);assert.equal(timeIndex([100],100),0);assert.equal(indexTime([100],50),100);
});
test('Advanced line drawings round-trip with bounded tool settings',()=>{
 const check=extra=>validateDrawings({'QQQ|4h':[{...line,...extra}]})['QQQ|4h'][0];
 for(const variant of ['channel','fib','position','arrow','measure'])assert.deepEqual(check({variant}),{...line,variant});
 assert.equal(check({variant:'position',factor:3}).factor,3);
 assert.equal(check({variant:'channel',factor:-.25}).factor,-.25);
 for(const extra of [{variant:'position',factor:-2},{variant:'channel',factor:99},{variant:'missing'},{variant:'fib',factor:2},{type:'rectangle',variant:'fib'}])assert.throws(()=>check(extra));
});
test('Locks, group bounds and independent copies respect saved drawing limits',()=>{
 const times=[100,200,300,400];
 const shape={...line,group:1,points:[{time:100,price:7},{time:200,price:8}]};
 const pair=[shape,{...shape,id:'other',points:[{time:200,price:6},{time:300,price:7}]}];
 const moved=translateDrawings(pair,shape,times,3,-1);
 assert.deepEqual(moved.map(item=>item.points[0]),[{time:200,price:6},{time:300,price:5}]);
 const locked=validateDrawings({'SPY|1h':[shape,{...pair[1],locked:true}]})['SPY|1h'];
 assert.equal(translateDrawings(locked,shape,times,1,1),locked);
 for(const invalid of [{locked:1},{group:81},{group:-1},{group:'1'}])assert.throws(()=>validateDrawings({'SPY|1h':[{...shape,...invalid}]}));
 assert.equal(canCopyDrawing({'SPY|1h':Array(80)},'SPY|1h'),false);
 assert.equal(canCopyDrawing({'SPY|1h':Array(80)},'SPY|4h'),true);
});
