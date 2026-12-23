import {RecordTable} from './RecordTable';
import {ExpiryWorkspace} from './ExpiryWorkspace';
import {useState} from 'react';
import {useOptions} from './useOptionChain';
import {useDisplayTime} from './DisplayTime';
import {readView,writeView} from './useDeskView';
import {positive,spread,contractLabel,closest} from './data/option-chain.mjs';
import {fresh,modelOk,exposure,expirationRange,rankActivity,changes,exportLegs} from './data/chain-study.mjs';
import './chain-study.css';

const format=(value,d=2)=>Number.isFinite(value)?value.toLocaleString('en-US',{maximumFractionDigits:d}):'—';
const percent=value=>Number.isFinite(value)?format(value*100)+'%':'—';
const stamp=time=>new Date(time).toISOString().slice(0,19).replace('T',' ')+' UTC';

export function ExportLegs({legs,now}){
  function download(){
    const url=URL.createObjectURL(new Blob([exportLegs(legs,now)],{type:'text/csv'}));
    const link=document.createElement('a');link.href=url;link.download='contract-readings.csv';link.click();
    setTimeout(()=>URL.revokeObjectURL(url),5000);
  }
  return <button className="oc-date" disabled={!legs.length} onClick={download}>Export CSV</button>;
}

function Greeks({rows,now,clock,pick}){
  const live=rows.filter(row=>clock.open&&modelOk(row,now));
  const keys=['delta','gamma','theta','vega','iv'];
  const peaks=keys.map(k=>Math.max(0,...live.map(row=>Math.abs(row.model[k])||0)));
  const sorted=live.filter(r=>positive(r.model.iv)).sort((a,b)=>a.strike-b.strike);
  const min=sorted[0]?.strike,max=sorted.at(-1)?.strike;
  const low=Math.min(...sorted.map(r=>r.model.iv)),high=Math.max(...sorted.map(r=>r.model.iv));
  const x=n=>max===min?300:50+510*(n-min)/(max-min),y=n=>high===low?70:120-100*(n-low)/(high-low);
  return <>
    <p>IBKR · {live.length}/{rows.length} current models. Tint scales by absolute value within each column.</p>
    {sorted.length>1&&<figure>
      <figcaption>IV skew · <span className="green">Calls</span> / <span className="red">Puts</span></figcaption>
      <svg role="img" aria-label="Model IV by strike" viewBox="0 0 600 150">
        {[high,low].map((v,i)=><text key={i} x="0" y={y(v)}>{percent(v)}</text>)}
        {[min,max].map((v,i)=><text key={i} x={x(v)} y="145" textAnchor="middle">{v}</text>)}
        {['C','P'].map(side=>{
          const points=sorted.filter(r=>r.right===side);
          return <g key={side} style={{color:side==='C'?'var(--green)':'var(--red)'}}>
            <polyline fill="none" stroke="currentColor" strokeWidth="2" points={points.map(r=>[x(r.strike),y(r.model.iv)].join(',')).join(' ')}/>
            {points.map(r=><circle key={r.key} fill="currentColor" cx={x(r.strike)} cy={y(r.model.iv)} r="3"><title>{contractLabel(r)} · {percent(r.model.iv)}</title></circle>)}
          </g>;
        })}
      </svg>
    </figure>}
    <RecordTable label="Contract Greeks" className="chain-scroll" rows={rows} columns={[
      ['Contract',r=>r.strike+' '+r.right],...keys.map(k=>[k==='iv'?'IV':k,r=>live.includes(r)?r.model[k]:null,'numeric'])
    ]}>{r=><tr key={r.key}><th><button className="text-button" onClick={()=>pick(r)}>{r.strike} {r.right}</button></th>
        {keys.map((k,i)=>{
          const n=live.includes(r)?r.model[k]:null;
          return <td key={k} style={{backgroundColor:peaks[i]&&Number.isFinite(n)?'rgba(160,120,225,'+(.03+.35*Math.abs(n)/peaks[i])+')':undefined}}>
            {k==='iv'?percent(n):format(n,4)}</td>;
        })}</tr>}</RecordTable>
  </>;
}

function Overview({chain,rows,clock,now,pick}){
  const rank=rankActivity(rows,clock,now);
  const range=expirationRange(chain,clock,now);
  const gamma=clock.open&&chain.stock?.mode===1&&!chain.stock.issue&&fresh(chain.stock.tradeTime,now)&&exposure(rows,chain.stock.last,now);
  return <>
    <div className="study-metrics">
      <article><strong>Expiration range · {chain.expiry}</strong>
        <h3>{range?'$'+format(range.low)+' – $'+format(range.high):'Unavailable'}</h3>
        <p>Nearest ATM strike {range?.strike||'—'} ± the call and put midpoints combined. Live window only. Ignores fees, exercise and execution costs. No probability estimate. <a href="https://www.optionseducation.org/strategies/all-strategies/long-straddle" target="_blank" rel="noreferrer">Straddle method</a></p></article>
      <article><strong>Gross gamma estimate · {gamma?.count||0}/{rows.length}</strong>
        <h3>{gamma?'$'+format(gamma.amount,0)+' per 1% move':'Unavailable'}</h3>
        <p>Sum of model gamma × OI × 100 shares × spot² × 1%. Assumes all open interest is long. Limited to current visible models and recent OI receipts. Dealer positioning is unknown. <a href="https://www.optionseducation.org/advancedconcepts/gamma" target="_blank" rel="noreferrer">Gamma</a></p></article>
    </div>
    <h3>Activity rank</h3>
    <p>One point per peer beaten on each measure. Narrower spread, higher volume, larger two-sided size and a last trade within 60 seconds score equally. Only complete live readings qualify.</p>
    {!rank.length?<p>Waiting for fresh quotes, size and volume.</p>:<RecordTable label="Contract activity rank" className="chain-scroll" rows={rank} columns={[
      ['Contract',r=>r.row.strike+' '+r.row.right],['Points',r=>r.points,'numeric'],['Spread',r=>spread(r.row).percent,'numeric'],
      ['Volume',r=>r.row.volume,'numeric'],['Min size',r=>Math.min(r.row.askSize,r.row.bidSize),'numeric'],
      ['Recent trade',r=>fresh(r.row.tradeTime,now,60000)?'Yes':'No']
    ]}>{({row:r,points})=><tr key={r.key}>
          <th><button className="text-button" onClick={()=>pick(r)}>{r.strike} {r.right}</button></th><td>{points}</td>
          <td>{format(spread(r).percent)}%</td><td>{format(r.volume)}</td><td>{Math.min(r.bidSize,r.askSize)}</td><td>{fresh(r.tradeTime,now,60000)?'Yes':'No'}</td>
        </tr>}</RecordTable>}
  </>;
}

function Library({listing,rows,active,pick,settings,restore,go}){
  const key='desk.study.v1.'+listing;
  const [library,set]=useState(()=>{
    const book=readView(key);
    return Array.isArray(book?.groups)&&Array.isArray(book.presets)?book:{groups:[],presets:[]};
  });
  const [name,edit]=useState(''),[notice,tell]=useState('');
  const label=name.trim();
  function update(next){
    writeView(key,next);set(next);tell(JSON.stringify(readView(key))===JSON.stringify(next)?'Saved on this browser.':'Temporary · storage unavailable.');
  }
  function preset(){
    const presets=[...library.presets.filter(p=>p.name!==label),{...settings,name:label}];
    if(presets.length>20)return tell('Remove a preset first.');
    update({...library,presets});
  }
  function group(){
    const previous=library.groups.find(g=>g.name===label);
    const {key,strike,expiry,right}=active;
    const contracts=[...(previous?.contracts||[]).filter(c=>c.key!==key),{key,strike,expiry,right}];
    if(contracts.length>30||!previous&&library.groups.length>=20)return tell('Limit of 20 groups with 30 contracts each.');
    update({...library,groups:[...library.groups.filter(g=>g.name!==label),{name:label,contracts}]});
  }
  return <>
    <p>Saved in this browser for {listing}. Presets restore columns, filters, sort order, expiry, strike center and split layout. Groups store contract references only.</p>
    <div className="oc-actions"><input aria-label="Preset or group name" value={name} onChange={e=>edit(e.target.value)} maxLength={36} placeholder="Preset or group name"/>
      <button className="oc-date" onClick={preset} disabled={!label||!settings.filters}>{library.presets.some(p=>p.name===label)?'Replace preset':'Save preset'}</button>
      <button className="oc-date" onClick={group} disabled={!label||!active}>Add selected to group</button></div>
    {notice&&<p role="status">{notice}</p>}
    {library.presets.map(p=><div className="oc-actions" key={p.name}>
      <button className="oc-date" onClick={()=>restore(p)}>Apply {p.name}</button>
      <button className="text-button" onClick={()=>update({...library,presets:library.presets.filter(item=>item!==p)})}>Remove preset</button>
    </div>)}
    {library.groups.map(g=><section key={g.name}><h3>{g.name}</h3>
      {g.contracts.map(c=><div className="oc-actions" key={c.key}>
        <button className="oc-date" onClick={()=>{const row=rows.find(r=>r.key===c.key);if(row)pick(row);else go(c);}}>{c.expiry} · {c.strike} {c.right}</button>
        <button className="text-button" onClick={()=>update({...library,groups:library.groups.map(item=>item===g?{...item,contracts:item.contracts.filter(r=>r!==c)}:item).filter(item=>item.contracts.length)})}>Remove from group</button>
      </div>)}
    </section>)}
  </>;
}

function Archive({listing,chain,active}){
  const [day,choose]=useState(''),[index,seek]=useState(null),[revision,reload]=useState(0);
  const {journalStamp,zoneLabel}=useDisplayTime();
  const result=useOptions('observations?'+new URLSearchParams({listing,day}),revision,60000);
  const records=result.listing===listing&&Array.isArray(result.records)?result.records:[];
  const last=records.at(-1);
  const selected=index===null?records.length-1:Math.min(index,records.length-1);
  const frame=records[selected];
  const prior=frame&&records.slice(0,selected).findLast(r=>r.expiry===frame.expiry);
  const deltas=frame?changes(frame.rows,prior,'volume'):[];
  const latest=new Map();
  for(const record of records.slice(0,selected+1))latest.set(record.expiry,record);
  const live=active&&chain.contracts?.find(c=>c.key===active.key);
  const history=active&&records.slice(0,selected+1).map(r=>({at:r.at,leg:r.rows.find(c=>c.key===active.key)})).filter(x=>x.leg);
  const historical=history?.at(-1);
  const dayChange=historical&&result.selected!==chain.clock?.today&&fresh(live?.oiAt,chain.serverTime,300000)&&!chain.cached&&live.mode===1&&
    !live.issue&&Number.isFinite(live.oi)&&Number.isFinite(historical.leg.oi)?live.oi-historical.leg.oi:null;
  return <>
    <div className="oc-actions">
      <select value={day} onChange={e=>{choose(e.target.value);seek(null);}} aria-label="Observation date">
        <option value="">Latest recorded session</option>
        {result.dates?.map(d=><option key={d}>{d}</option>)}
      </select>
      <button className="oc-date" onClick={()=>{seek(null);reload(n=>n+1);}}>Refresh history</button>
    </div>
    <p>Historical IBKR windows · Regular hours · At most one sample per listing and expiry each minute while viewed. Latest 2,500 samples across listings. Missing intervals are skipped.</p>
    {!last?<p role="status">{result.status==='loading'?'Reading history…':result.records?'No recorded windows yet.':'History unavailable.'}</p>:<>
      <h3>{result.selected} · {journalStamp(frame.at)} {zoneLabel} · {frame.expiry} · Underlying {format(frame.spot)}</h3>
      <label>Replay {selected+1} / {records.length} <input aria-label="Replay observed activity" style={{width:'100%'}} type="range" min="0" max={records.length-1} value={selected} onChange={e=>seek(+e.target.value)}/></label>
      <div className="study-spark">{records.slice(0,selected+1).map(r=><span key={r.at+'-'+r.expiry} title={journalStamp(r.at)+' · '+format(r.spot)} style={{height:(2+2*r.rows.filter(row=>row.qualified).length)+'px'}}/>)}</div>
      <p>Bars count qualifying contracts in each observed window. Qualifying means out of the money with volume above OI.</p>
      <h3>Expiration comparison · ATM IV by expiry</h3>
      <p>Latest sample per expiry through this point. Captures are asynchronous. ATM uses the nearest observed strike to its recorded spot.</p>
      <RecordTable label="Recorded ATM volatility" className="chain-scroll" rows={[...latest.keys()].sort().map(date=>{
        const r=latest.get(date),strike=closest(r.rows.map(c=>c.strike),r.spot);
        const [call,put]=['C','P'].map(side=>r.rows.find(c=>c.strike===strike&&c.right===side));
        const a=call&&spread(call)?.mid,b=put&&spread(put)?.mid;
        return {date,at:r.at,spot:r.spot,strike,call:call?.iv,put:put?.iv,
          premium:Number.isFinite(a)&&Number.isFinite(b)?a+b:null};
      })} columns={[
        ['Expiry',r=>r.date],['Observed',r=>r.at],['Spot',r=>r.spot,'numeric'],['Strike',r=>r.strike,'numeric'],
        ['Call IV',r=>r.call,'numeric'],['Put IV',r=>r.put,'numeric'],['C + P mid',r=>r.premium,'numeric']
      ]}>{r=><tr key={r.date}><th>{r.date}</th><td>{journalStamp(r.at)}</td><td>{format(r.spot)}</td>
        <td>{format(r.strike)}</td><td>{percent(r.call)}</td><td>{percent(r.put)}</td><td>{format(r.premium)}</td></tr>}
      </RecordTable>
      {active&&<section><h3>{contractLabel(active)} · {active.expiry}</h3>
        {historical?<p>As recorded {journalStamp(historical.at)} · Bid {format(historical.leg.bid)} · Ask {format(historical.leg.ask)} · IV {percent(historical.leg.iv)} · Volume {format(historical.leg.volume)} · OI {format(historical.leg.oi)} · OI change to current receipt {format(dayChange)}</p>
        :<p>This contract was not observed by this time.</p>}
        <p>OI uses receipt dates. The exchange reporting date can differ.</p>
      </section>}
      <h3>Observed activity · {frame.expiry}</h3>
      <p>{prior?'Volume change since '+journalStamp(prior.at)+' '+zoneLabel:'No earlier window for this expiry'} · Cumulative volume changes can include corrections.</p>
      <RecordTable label="Observed contract activity" className="chain-scroll" rows={frame.rows} columns={[
        ['Contract',r=>r.strike+' '+r.right],['Volume',r=>r.volume,'numeric'],
        ['Change',r=>deltas.find(d=>d.row===r)?.difference,'numeric'],['OI',r=>r.oi,'numeric'],['Qualified',r=>r.qualified?'Yes':'—']
      ]}>{r=><tr key={r.key}><th>{r.strike} {r.right}</th><td>{format(r.volume)}</td>
          <td>{format(deltas.find(d=>d.row===r)?.difference)}</td><td>{format(r.oi)}</td><td>{r.qualified?'Yes':'—'}</td></tr>}</RecordTable>
    </>}
  </>;
}

export function ChainStudy(props){
  const [tab,select]=useState('Activity'),[open,toggle]=useState(false);
  return <details className="chain-study" onToggle={e=>toggle(e.currentTarget.open)}>
    <summary>Chain analysis &amp; history</summary>
    {open&&<>
      <div className="oc-switch">{['Activity','Greeks & skew','Compare expirations','Recorded windows','Presets & groups'].map(t=>
        <button key={t} aria-pressed={tab===t} onClick={()=>select(t)}>{t}</button>)}</div>
      {props.chain.archiveUnavailable&&<p role="status">History capture unavailable.</p>}
      <p>{props.listing} · {props.chain.expiry} · {props.chain.cached?'Cached · ':''}{Number.isFinite(props.chain.at)?stamp(props.chain.at):'Awaiting quotes'}</p>
      {tab==='Activity'?<Overview {...props}/>:tab==='Greeks & skew'?<Greeks {...props}/>:
        tab==='Compare expirations'?<ExpiryWorkspace {...props}/>:tab==='Recorded windows'?<Archive {...props}/>:<Library {...props}/>}
    </>}
  </details>;
}
