import test from 'node:test';import assert from 'node:assert/strict';
import {globalTradingSummary,globalRecoveryReserve} from '../src/data/transfers.mjs';
const historicalRates={USD:'50',EUR:'60'};
const fx={date:'2026-11-09',rates:historicalRates,byDate:{'2026-11-01':historicalRates}};
const row=(platform,currency,amount,activity,extra={})=>({kind:'account',date:'2026-11-01',currency,amount,review:{platform,activity},...extra});
test('global net sums actual settlements, IBKR fees and projected installments once',()=>{
 const rows=[row('IBKR','USD','-100','deposit'),row('IBKR','EUR','50','withdrawal'),row('IBKR','MKD','-600','cost',{description:'Провизија за девизен налог за плаќање'}),row('Trading212','USD','-100','deposit',{kind:'card',settlementAmount:'-5400'}),row('Trading212','USD','10','withdrawal',{kind:'card',settlementAmount:'540'}),row('Trading212','MKD','540','withdrawal',{settlementOnly:true}),row('Trading212','MKD','-5400','deposit'),row('Vanquish','USD','-60','cost',{kind:'card',sourceKey:'card:v',description:'VANQUISH TRADER 1/6',settlementAmount:'-500'})];
 const summary=globalTradingSummary(rows,fx);assert.deepEqual(summary.components,{IBKR:'-2600',Trading212:'-4860',Vanquish:'-3000'});assert.deepEqual(summary.totals,{MKD:'-10460',USD:'-209.2',EUR:'-174.33'});assert.equal(summary.net,summary.totals.USD);
 rows.push(row('IBKR','USD','9999','exclude'));assert.equal(globalTradingSummary(rows,fx).net,'-209.2');
});
test('incomplete coverage never becomes a partial global total, and pending entries are disclosed',()=>{
 const missing=row('Vanquish','USD','-100','cost',{kind:'card',description:'VANQUISH TRADER'});assert.equal(globalTradingSummary([missing],fx).totals.MKD,null);
 const known=row('Trading212','USD','-100','deposit',{kind:'card',settlementAmount:'-5400'});const s=globalTradingSummary([known,{...known,review:null}],null);assert.equal(s.totals.MKD,'-5400');assert.equal(s.net,null);assert.equal(s.pending,1);
});
test('global positive means all platforms together recovered their costs',()=>{
 const rows=[row('Trading212','USD','-100','deposit',{kind:'card',settlementAmount:'-5000'}),row('IBKR','EUR','-100','deposit'),row('Vanquish','USD','300','withdrawal',{settlementAmount:'15000'})];assert.equal(globalTradingSummary(rows,fx).net,'80');
});

test('all-platform recovery reserve reconciles to global net, ignores account copies and applies ten percent only above recovery',()=>{
 const rows=[row('IBKR','EUR','-100','deposit'),row('IBKR','MKD','-600','cost',{description:'Провизија за девизен налог за плаќање'}),row('Trading212','USD','-100','deposit',{kind:'card',settlementAmount:'-5000'}),row('Trading212','MKD','-5000','deposit'),row('Vanquish','USD','-20','cost',{kind:'card',description:'VANQUISH TRADER',settlementAmount:'-1000'})];
 let reserve=globalRecoveryReserve(rows,fx);assert.equal(reserve.paid,'12600');assert.equal(reserve.received,'0');assert.equal(reserve.remaining,'12600');assert.equal(reserve.tax,'0');
 rows.push(row('IBKR','EUR','220','withdrawal'));reserve=globalRecoveryReserve(rows,fx);assert.equal(reserve.received,'13200');assert.equal(reserve.profit,'600');assert.equal(reserve.remaining,'0');assert.equal(reserve.tax,'60');assert.equal(globalTradingSummary(rows,fx).totals.MKD,reserve.profit);
 assert.equal(globalRecoveryReserve(rows,null).tax,null);
});

test('USD uses each booked day including fee and projected installments and survives a change or outage in current rates',()=>{
 const rows=[
  row('IBKR','USD','-41.01','deposit'),
  row('IBKR','MKD','-50','cost'),
  row('Trading212','USD','-250','deposit',{kind:'card',bookingDate:'2026-11-02',settlementAmount:'-12000'}),
  row('IBKR','EUR','10','withdrawal'),
  row('Vanquish','USD','-3','cost',{kind:'card',description:'VANQUISH TRADER 1/3',settlementAmount:'-150'}),
  row('Vanquish','USD','-3','cost',{kind:'card',description:'VANQUISH TRADER 2/3',bookingDate:'2026-11-02',settlementAmount:'-180'}),
 ];
 const byDate={...fx.byDate,'2026-11-02':{EUR:'61',USD:'60'}};
 // USD wire -41.01, fee -1, booked card debit -200, EUR wire +12, three installments -9.
 for(const rates of [fx.rates,{USD:'70',EUR:'80'},null])
  assert.equal(globalTradingSummary(rows,{rates,byDate}).net,'-239.01');
 assert.equal(globalTradingSummary(rows,fx).net,null);
 assert.equal(globalTradingSummary([...rows,row('IBKR','USD','20','withdrawal')],{byDate}).net,'-219.01');
 assert.equal(globalTradingSummary([rows[0]],null).net,'-41.01');
 assert.equal(globalTradingSummary([]).net,'0');
});
