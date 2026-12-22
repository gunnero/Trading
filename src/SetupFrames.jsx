import {useEffect,useState} from 'react';
import {useDisplayTime} from './DisplayTime';
import {marketRead} from './market-read';
import {visiblePoll} from './visiblePoll';
import {evaluateRetest,setupSource,stageLabel} from './data/retests.mjs';

const frames=['2m','5m','15m','1h','4h'];
function Comparisons({listing,instrument,day,selected,rules}){
  const {clockStamp,zoneLabel}=useDisplayTime();
  const [snapshot,set]=useState({});
  const key=JSON.stringify([listing,instrument,day,selected.timeframe,rules]);
  useEffect(()=>{
    const controller=new AbortController();
    let running=false,finished=false;
    async function refresh(){
      if(running)return;
      running=true;finished=false;
      set({key});
      const pending=frames.filter(frame=>frame!==selected.timeframe);
      async function read(){
        while(pending.length&&!controller.signal.aborted&&!document.hidden){
          const frame=pending.shift();
          let result;
          try{
            const params=new URLSearchParams({symbol:listing,interval:frame,from:day});
            const data=await marketRead('/api/market/setup?'+params,{signal:AbortSignal.any([controller.signal,AbortSignal.timeout(35000)])});
            if(data.symbol!==listing||data.timeframe!==frame||data.from!==day)throw Error();
            result=evaluateRetest(instrument,day,data,Date.now(),{rules});
          }catch{result={stage:'unavailable'};}
          if(!controller.signal.aborted)set(previous=>({...previous,[frame]:result}));
        }
      }
      await Promise.all([read(),read()]);
      finished=!pending.length;
      running=false;
    }
    const stop=visiblePoll(refresh,60000,()=>finished);
    return ()=>{controller.abort();stop();};
  },[key]);
  return <div className="cross-list">{frames.map(frame=>{
    const result=frame===selected.timeframe?selected:snapshot.key===key?snapshot[frame]:null;
    return <div key={frame}>
      <b>{frame}</b><strong>{stageLabel(result?.stage||'loading')}</strong>
      <span>{result?.direction} {setupSource(result)||''}</span>
      <small>{result?.through?'Closed '+clockStamp(result.through*1000)+' '+zoneLabel:result?.message||'No confirmed close'}</small>
    </div>;
  })}</div>;
}
export function SetupFrames({listing,instrument,day,selected,rules}){
  const [open,set]=useState(false);
  return <details className="cross-market" onToggle={e=>set(e.currentTarget.open)}>
    <summary><strong>Compare confirmations</strong> · 2m to 4h</summary>
    {open&&(instrument&&day?<><p>Each interval evaluates the same {instrument.sourceDate||day} sheet independently. The selected strategy interval stays unchanged.</p>
      {selected?.rules?<Comparisons rules={rules} listing={listing} instrument={instrument} day={instrument.sourceDate||day} selected={selected}/>:<p>Waiting for the selected interval and saved rules.</p>}</>:
      <p>Import levels for this listing to compare its setups.</p>)}
  </details>;
}
