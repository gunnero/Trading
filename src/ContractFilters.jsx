import {useState} from 'react';
import {filterFields,validFilters} from './data/contract-filters.mjs';
import {readView,writeView} from './useDeskView';

export function ContractFilters({symbol,values,change,count,total}){
  const [message,setMessage]=useState('');
  const key='trading-desk.contract-filters.v1.'+symbol;
  const active=Object.keys(values).length>0;
  const parsed=validFilters(values);
  function save(){
    writeView(key,parsed);
    setMessage(JSON.stringify(readView(key))===JSON.stringify(parsed)?symbol+' preset saved in this browser.':'Storage unavailable.');
  }
  function load(){
    const saved=validFilters(readView(key));
    if(saved&&Object.keys(saved).length){change(saved);setMessage('');}
    else setMessage('No saved preset for '+symbol+'.');
  }
  return <details className="oc-filters">
    <summary>Contract filters {active&&<strong>{parsed?count+' / '+total+' match':'Check range'}</strong>}</summary>
    <small>Live contracts in this window only. Delta uses absolute values. Spread is a percentage of midpoint. Missing or stale required readings are excluded.</small>
    <div className="oc-filter-grid">
      {filterFields.map(([k,label,max,step])=><label key={k}>{label}
        <input type="number" step={step||'any'} min="0" max={max??undefined} placeholder="Any" value={values[k]??''}
          onChange={e=>{
            const next={...values,[k]:e.target.value};
            if(next[k]==='')delete next[k];
            change(next);setMessage('');
          }}/>
      </label>)}
    </div>
    <div className="oc-actions">
      <button className="oc-date" onClick={()=>{change({});setMessage('');}}>Clear filters</button>
      {['SPY','QQQ'].includes(symbol)&&<>
        <button className="oc-date" disabled={!active||!parsed} onClick={save}>Save {symbol} preset</button>
        <button className="oc-date" onClick={load}>Load {symbol} preset</button>
      </>}
      {message&&<small role="status">{message}</small>}
    </div>
  </details>;
}
