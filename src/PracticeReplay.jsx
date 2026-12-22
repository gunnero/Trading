import {useRecords} from './PrivateRecords';
import {useEffect,useState} from 'react';
import {Modal} from './DeskModal';
import {useDisplayTime} from './DisplayTime';
import './practice-replay.css';

const money=value=>value.toFixed(2);
function ReplayChart({bars,entry}){
  const low=Math.min(...bars.map(b=>b.ohlc[2])),high=Math.max(...bars.map(b=>b.ohlc[3]));
  const y=v=>222-200*(v-low)/(high-low||1);
  const step=540/Math.max(24,bars.length);
  return <svg viewBox="0 0 640 250" role="img" aria-label={bars.length+' candles revealed. High '+money(high)+', low '+money(low)}>
    {[0,.25,.5,.75,1].map(t=>{
      const value=low+t*(high-low);
      return <g key={t}><path d={'M10 '+y(value)+'h550'} stroke="var(--border)"/>
        <text x="630" textAnchor="end" y={y(value)+5} fill="var(--muted)">{money(value)}</text></g>;
    })}
    {bars.map(({timestamp,ohlc:[o,c,l,h]},i)=>{
      const color=o<=c?'var(--green)':'var(--red)',x=10+(i+.5)*step;
      return <g key={timestamp}>
        <line x1={x} x2={x} y1={y(l)} y2={y(h)} stroke={color} strokeWidth="1.5"/>
        <rect x={x-step*.32} width={step*.64} y={y(Math.max(o,c))} height={Math.max(1,Math.abs(y(o)-y(c)))} fill={color}/>
      </g>;
    })}
    {entry&&<path d={'M10 '+y(entry.price)+'h550'} stroke="var(--primary)" strokeDasharray="6 4"/>}
  </svg>;
}

function Round({day,save}){
  const [count,setCount]=useState(1),[playing,play]=useState(false),[speed,setSpeed]=useState(1);
  const [entry,enter]=useState(null),[closed,record]=useState([]);
  const {clockTime,zoneLabel}=useDisplayTime();
  const bars=day.bars.slice(0,count),last=bars.at(-1),[open,price,low,high]=last.ohlc;
  const end=count===day.bars.length,at=clockTime(last.end*1000);
  const result=entry?(price-entry.price)*entry.sign:0;
  function next(){setCount(n=>Math.min(n+1,day.bars.length));}
  useEffect(()=>{
    if(end){play(false);return;}
    if(!playing)return;
    const pause=()=>{if(document.hidden)play(false);};
    document.addEventListener('visibilitychange',pause);
    const timer=setTimeout(()=>{if(!document.hidden)next();},1000/speed);
    return ()=>{clearTimeout(timer);document.removeEventListener('visibilitychange',pause);};
  },[count,speed,playing,end]);
  return <>
    <div className="practice-line">
      <strong>{at} {zoneLabel} · Bar {count} / {day.bars.length}</strong>
      <span>O {money(open)} · H {money(high)} · L {money(low)} · C {money(price)}</span>
      <span>Vol {last.volume?.toLocaleString('en-US')??'—'}</span>
    </div>
    <ReplayChart bars={bars} entry={entry}/>
    <div className="practice-line">
      <button className="button primary" disabled={end} onClick={()=>play(!playing)}>{end?'Session ended':playing?'Pause':'Play'}</button>
      <button className="button outline" disabled={end} onClick={()=>{play(false);next();}}>Next candle</button>
      <select aria-label="Replay speed" value={speed} onChange={e=>setSpeed(+e.target.value)}>
        {[.5,1,2,4].map(s=><option key={s} value={s}>{s} bars/s</option>)}
      </select>
      <button className="text-button" onClick={()=>{play(false);setCount(1);enter(null);record([]);}}>Restart & clear</button>
    </div>
    <div className="practice-line">
      {entry?<><strong>{entry.sign===1?'Long':'Short'} at {money(entry.price)} · Open {money(result)} USD</strong>
        <button className="button outline" onClick={()=>{record([...closed,{...entry,exit:price,until:at,result}]);enter(null);play(false);}}>Exit practice trade</button></>:
        [1,-1].map(sign=><button className="button outline" disabled={end} key={sign} onClick={()=>{enter({sign,price,at});play(false);}}>Practice {sign===1?'long':'short'}</button>)}
      <strong>Realized {money(closed.reduce((sum,c)=>sum+c.result,0))} USD</strong>
    </div>
    {closed.length>0&&<button className="button secondary" onClick={()=>save(closed)}>Save practice round</button>}
    {closed.map((c,i)=><p key={i}>{c.sign===1?'Long':'Short'} · {c.at}–{c.until} · {money(c.price)} → {money(c.exit)} · {money(c.result)} USD</p>)}
  </>;
}

function PracticeLog({snapshot,symbol,index,select}){
  const records=useRecords('/api/journal/practice');
  const [round,restart]=useState(0);
  const [blind,hide]=useState(false),[challenge,choose]=useState('any');
  const day=snapshot.days[index];
  function random(kind){
    const choices=snapshot.days.flatMap(({bars},i)=>{
      const move=Math.abs(bars.at(-1).ohlc[1]/bars[0].ohlc[0]-1);
      return kind==='any'||(kind==='large'?move>=.01:move<.01)?[i]:[];
    });
    if(!choices.length)return;
    restart(n=>n+1);hide(true);select(choices[Math.floor(Math.random()*choices.length)]);
  }
  return <>
    <div className="record-line">
      <select aria-label="Practice challenge" disabled={blind} value={challenge} onChange={e=>choose(e.target.value)}>
        <option value="any">Any session</option><option value="large">Absolute move ≥ 1%</option><option value="small">Absolute move below 1%</option>
      </select>
      {blind?<button className="text-button" onClick={()=>hide(false)}>Reveal session</button>:
        <button className="text-button" disabled={!snapshot.days.some(({bars})=>challenge==='any'||(Math.abs(bars.at(-1).ohlc[1]/bars[0].ohlc[0]-1)>=.01)===(challenge==='large'))}
          onClick={()=>random(challenge)}>Blind replay</button>}
      {!blind&&<label>Session (New York) <select value={index} onChange={e=>select(+e.target.value)}>
        {snapshot.days.map((day,i)=><option key={day.date} value={i}>{day.date}</option>)}
      </select></label>}
    </div>
    <small>Changing session or starting blind clears unsaved practice trades.</small>
    <Round key={index+'-'+round} day={day} save={closed=>{
      const net=closed.reduce((sum,c)=>sum+c.result,0);
      records.change('round-'+crypto.randomUUID(),{symbol,day:day.date,count:String(closed.length),gross:money(net),
        trades:closed.map(c=>(c.sign===1?'Long':'Short')+' '+c.at+'–'+c.until+' '+c.price+' → '+c.exit).join(' · ')});
    }}/>
    {records.error&&<p role="alert">{records.error}</p>}
    <details><summary>Practice only · {records.entries.length} saved rounds</summary>
      {records.entries.map(({key,value})=><p key={key}>{value.symbol} · {!blind&&value.day} · {value.count} trades · Gross {value.gross} USD
        {!blind&&' · '+value.trades} <button className="text-button" disabled={records.busy} onClick={()=>{if(confirm('Remove practice round?'))records.change(key,null);}}>Remove</button></p>)}
    </details>
  </>;
}

export function PracticeReplay({data,symbol}){
  const [snapshot,set]=useState(null),[index,select]=useState(0);
  const days=data.days.filter(day=>!day.gap&&day.bars.at(-1).end===day.close);
  return <>
    <button className="text-button" disabled={!days.length} title="Requires one complete regular session" onClick={()=>{select(0);set({days,cached:data.status!=='ok'});}}>Practice replay</button>
    {snapshot&&<Modal wide className="practice-replay" title={symbol+' practice replay'} onClose={()=>set(null)}
      subtitle={'Yahoo Finance · '+(snapshot.cached?'Cached · ':'')+'5m historical shares · One simulated share at each selected close. Gross only. No fees, slippage or orders.'}>
      <PracticeLog {...{snapshot,symbol,index,select}}/>
    </Modal>}
  </>;
}
