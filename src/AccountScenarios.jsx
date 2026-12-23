import {RecordTable} from './RecordTable';
import {MatchedAccounts,FundOverlap} from './AccountReview';
import {volatilityRange} from './data/account-review.mjs';
import {useState} from 'react';
import {Modal} from './DeskModal';
import {useRecords} from './PrivateRecords';
import {useDisplayTime} from './DisplayTime';
import {accountGaps,accountShock,ownerBalances,sharedHoldings} from './data/account-scenarios.mjs';

const amount=(n,currency)=>Number.isFinite(n)?n.toLocaleString('en-US',{maximumFractionDigits:2,minimumFractionDigits:2})+' '+currency:'—';
function Simulation({account}){
  const [market,move]=useState('-10'),[fx,convert]=useState('0'),[ticker,select]=useState(''),[transfer,shift]=useState('0');
  const [vol,setVol]=useState(''),[days,setDays]=useState('1');
  const s=account.snapshot;
  const model=market!==''&&fx!==''&&transfer!==''&&accountShock(s,{market:+market,fx:+fx,transfer:+transfer,ticker});
  const range=model&&vol!==''&&volatilityRange(s,{market:+market,fx:+fx,transfer:+transfer,ticker},+vol,+days);
  const money=n=>amount(n,s.currency);
  return <section>
    <h3>Hypothetical scenario</h3>
    <div className="record-line">
      <label>Holding <select value={ticker} onChange={e=>{select(e.target.value);shift('0');}}>
        <option value="">No reallocation</option>
        {s.holdings.map(h=><option key={h.ticker}>{h.ticker}</option>)}
      </select></label>
      <label>From cash ({s.currency})<input type="number" step="any" disabled={!ticker} value={transfer} onChange={e=>shift(e.target.value)}/></label>
      <label>Prices %<input type="number" step="any" value={market} onChange={e=>move(e.target.value)}/></label>
      <label>Foreign currency %<input type="number" step="any" value={fx} onChange={e=>convert(e.target.value)}/></label>
    </div>
    <div className="record-line">
      <label>Annual volatility assumption %<input type="number" min="0" max="500" step="any" value={vol} onChange={e=>setVol(e.target.value)}/></label>
      <label>Sessions<input type="number" min="1" max="252" value={days} onChange={e=>setDays(e.target.value)}/></label>
    </div>
    {vol!==''&&(range?<p>Parallel stress ±{range.width.toFixed(2)} percentage points around your price move · {money(range.low)} to {money(range.high)}</p>:
      <p>Check volatility, sessions and the price range. Prices cannot fall more than 100%.</p>)}
    <small>Stress uses annual volatility × √(sessions / 252) for every invested holding. This is a hypothetical price range with no probabilities or derivative repricing.</small>
    <small>Transfers use recorded available cash before price changes. Negative transfers reduce the holding. Each foreign holding gets the same relative FX move. Cash stays flat. Excludes fees and taxes. No order is created.</small>
    {model?<><p>Projected account value <strong>{money(model.value)}</strong> · Change {money(model.change)}</p>
      <details><summary>Contribution by holding</summary>
        {model.projected.map(h=><p key={h.ticker}>{h.ticker} · {money(h.before)} → {money(h.after)} · {money(h.delta)}</p>)}
      </details></>:<p>Check the amounts and coverage. This requires reconciled balances and complete holding values.</p>}
  </section>;
}
function Goal({account}){
  const records=useRecords('/api/investment-goals');
  const {currency,accountValue,netDeposits}=account.snapshot;
  const id=JSON.stringify([account.personId,account.id,currency]);
  const saved=records.entries.find(e=>e.key===id)?.value;
  const [input,edit]=useState(null);
  const current=saved?.basis==='deposits'?netDeposits:accountValue;
  const fields=input||saved||{target:'',basis:'balance'};
  return <form onSubmit={async e=>{
    e.preventDefault();
    if(await records.change(id,fields.target?fields:null))edit(null);
  }}>
    <div className="record-line">
      <label>Goal<select disabled={records.busy} value={fields.basis} onChange={e=>edit({...fields,basis:e.target.value})}>
        <option value="balance">Account value</option><option value="deposits">Recorded net deposits</option>
      </select></label>
      <label>Target ({currency})<input type="number" disabled={records.busy} step=".01" min=".01" max="1000000000000" value={fields.target}
        onChange={e=>edit({...fields,target:e.target.value})}/></label>
      <button disabled={records.busy||!input} className="button secondary">{fields.target?'Save goal':'Clear goal'}</button>
    </div>
    {saved&&<p>{saved.basis==='deposits'?'Net deposits':'Account value'} · {amount(current,currency)} of {amount(+saved.target,currency)}
      {Number.isFinite(current)&&' · '+(current*100/Number(saved.target)).toFixed(1)+'%'}</p>}
    {records.error&&<p role="alert">{records.error}</p>}
  </form>;
}

export function AccountScenarios({accounts,personName}){
  const [visible,show]=useState(false),[excluded,exclude]=useState([]),[selected,choose]=useState('');
  const {clockStamp}=useDisplayTime();
  const eligible=accounts.filter(a=>a.environment!=='demo');
  const included=eligible.filter(a=>!excluded.includes(a.id)&&a.snapshot);
  const current=included.find(a=>a.id===selected)||included[0];
  const overlap=sharedHoldings(included);
  const name=a=>personName(a.personId)+' · '+a.platform+' · '+a.label;
  const stamp=a=>a.snapshot?.observedAt||a.snapshot?.fetchedAt;
  const dates=new Set(included.map(a=>stamp(a)?.slice(0,10)));
  return <>
    <button className="button secondary" disabled={!eligible.length} onClick={()=>show(true)}>Compare accounts & goals</button>
    {visible&&<Modal wide title="Account comparison" onClose={()=>show(false)} subtitle="Last recorded snapshots · Demo accounts excluded">
      <div className="trade-overview record-panel">
        <div className="record-line">{eligible.map(a=><label key={a.id}><span>
          <input type="checkbox" checked={included.includes(a)} disabled={!a.snapshot} onChange={e=>exclude(e.target.checked?
            excluded.filter(id=>id!==a.id):[...excluded,a.id])}/> {name(a)} {!a.snapshot&&' · Missing snapshot'}</span></label>)}</div>
        {ownerBalances(included).map(g=><article key={g.key}>
          <strong>{personName(g.person)} · {g.currency}</strong>
          <p>Recorded assets {amount(g.value,g.currency)} · Cash {amount(g.cash,g.currency)} · {g.values.length} accounts</p>
        </article>)}
        <small>Account values only. Excludes unrecorded assets and liabilities. No currency conversion. {dates.size>1||dates.has(undefined)?'Dates differ or are unavailable.':'Same recorded UTC date.'}</small>
        <RecordTable label="Account balance checks" rows={included} columns={[
          ['Account',name],['Snapshot',stamp],['Value',a=>a.snapshot.accountValue,'numeric'],
          ['Value gap',a=>accountGaps(a.snapshot).value,'numeric'],['Holdings gap',a=>accountGaps(a.snapshot).invested,'numeric']
        ]}>{a=>{
            const s=a.snapshot,gaps=accountGaps(s);
            return <tr key={a.id}><td>{name(a)}</td><td>{stamp(a)?clockStamp(stamp(a)):'Unknown'} {a.error&&' · Check sync'}</td>
              <td>{amount(s.accountValue,s.currency)}</td>
              {[gaps.value,gaps.invested].map((n,i)=><td key={i} className={Math.abs(n)>.01?'amber':''}>{amount(n,s.currency)}</td>)}</tr>;
          }}</RecordTable>
        <small>Value gap subtracts investments and cash from reported account value. Holdings gap subtracts listed holding values from investments. Partial records and rounding can produce differences.</small>
        <MatchedAccounts accounts={included} name={name}/>
        <FundOverlap accounts={included} personName={personName}/>
        <details><summary>Shared holdings · {overlap.length} matching ISINs</summary>
          <small>Direct identifiers only. Use the ETF section for published constituents.</small>
          {overlap.map(h=><p key={h.isin}>{h.name} · {h.isin} · {included.filter(a=>h.accounts.has(a.id)).map(name).join(', ')}</p>)}
        </details>
        {current&&<>
          <label>Scenario account <select value={current.id} onChange={e=>choose(e.target.value)}>{included.map(a=><option key={a.id} value={a.id}>{name(a)}</option>)}</select></label>
          <Goal key={'goal-'+current.id+current.snapshot.currency} account={current}/>
          <Simulation key={current.id+current.snapshot.currency} account={current}/>
        </>}
      </div>
    </Modal>}
  </>;
}
