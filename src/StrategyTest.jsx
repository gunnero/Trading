import {useState} from 'react';
import {useScanRules} from './ScanRules';
import {levelSnapshots} from './data/level-history.mjs';
import {defaultRules} from './data/scan-rules.mjs';
import {parseLevels} from './data/market';
import {tradeListings} from './data/journal-chart.mjs';
import {addDays} from './data/calendar.mjs';
import {testSession} from './data/strategy-test.mjs';
import {apiFetch} from './auth-client';

export function StrategyTest({workspace}){
  const [open,show]=useState(false),[result,set]=useState(),[busy,wait]=useState(false);
  const profile=useScanRules(open);
  const versions=[{id:0,rules:defaultRules},...profile.versions||[]];
  const sheets=levelSnapshots(workspace);
  async function run(event){
    event.preventDefault();
    if(busy)return;
    const form=new FormData(event.currentTarget),symbol=form.get('ticker'),id=tradeListings(symbol,[])[0].id;
    const costs={fee:+form.get('fee'),spread:+form.get('spread'),slip:+form.get('slip')};
    const chosen=[...new Set([+form.get('first'),+form.get('second')])];
    const holdout=form.get('sample')==='held';
    const sample=holdout?sheets.slice(0,1):sheets.slice(1);
    set(null);wait(true);
    try{
      if(!sample.length)throw Error();
      const query=new URLSearchParams({symbol:id,interval:'2m',from:addDays(sample.at(-1).date,-7),to:sample[0].date});
      const response=await apiFetch('/api/market/trade-history?'+query,{signal:AbortSignal.timeout(35000)});
      const history=await response.json();
      if(!response.ok||history.symbol!==id)throw Error();
      const rows=sample.flatMap(sheet=>{
        const instrument=parseLevels(sheet.levelText,sheet.levelSourceDates).instruments[symbol];
        return chosen.map(v=>({v,...testSession(history,sheet.date,instrument,versions.find(r=>r.id===v).rules,costs)}));
      });
      set({symbol,rows,holdout,cached:history.status!=='ok'});
    }catch{set({error:'No matching history or dated sheets for this sample.'});}
    finally{wait(false);}
  }
  return <details onToggle={e=>show(e.currentTarget.open)}>
    <summary>Historical strategy test · 2m</summary>
    <p>First confirmed retest per session using saved daily levels. Enter one hypothetical share at the next candle open and exit at regular close. Assumes a fill and excludes financing and market impact.</p>
    <small>Corrections may postdate a setup. Keep the latest sheet out of development and test it separately. This split cannot verify prior use.</small>
    <form onSubmit={run} onChange={()=>set(null)} className="record-line">
      <label>Symbol<select name="ticker"><option>QQQ</option><option>SPY</option></select></label>
      {['first','second'].map((name,i)=><label key={name}>Rule set {i+1}<select name={name}>
        {versions.map(v=><option key={v.id} value={v.id}>{v.id?'v'+v.id:'Default'}</option>)}</select></label>)}
      <select name="sample" aria-label="Test sample"><option value="earlier">Earlier sheets</option><option value="held">Latest sheet only</option></select>
      {[['spread','Full spread'],['fee','Fee per side'],['slip','Slippage per side']].map(([name,label])=>
        <label key={name}>{label} USD<input required name={name} type="number" step=".0001" min="0" max="100"/></label>)}
      <button className="button secondary" disabled={busy}>{busy?'Testing…':'Run test'}</button>
    </form>
    {profile.error&&<p>{profile.error}</p>}
    {result?.error||result?.rows&&<>
      <p>{result.symbol} · {result.holdout?'Latest':'Earlier'} · {result.cached?'Cached history':'Historical candles'}</p>
      {result.rows.map(r=><p key={r.day+r.v}>{r.day} · {r.v?'v'+r.v:'Default'} · {r.reason||
        r.direction+' · '+r.entry+' → '+r.exit+' · Costs $'+r.costs.toFixed(4)+' · Net $'+r.net.toFixed(4)}</p>)}
    </>}
    <small>Share simulations only. For captured option premiums use the Options Chain activity replay.</small>
  </details>;
}
