import {useState} from 'react';
import {CHART_DEFAULTS,INDICATOR_KEYS,validateChartSettings} from './data/chart-settings.mjs';
import {readView,writeView} from './useDeskView';

const templates={
  Scalping:['ema','vwap','pdh','pdl','pdc'],
  Analysis:INDICATOR_KEYS,
  Research:['sma20','sma50','sma100','sma200']
};
function snapshot(config){
  const {enabled,fitIndicators,fitLevels,showLevels,hoverValues}=validateChartSettings({
    defaults:{...CHART_DEFAULTS,...config},charts:{},intervals:{}
  }).defaults;
  return {enabled,fitIndicators,fitLevels,showLevels,hoverValues};
}
function template(name,key){
  const stored=readView(key);
  if(stored)try{return snapshot(stored);}catch{/* Fall back to the built-in selection. */}
  return snapshot({enabled:Object.fromEntries(INDICATOR_KEYS.map(id=>[id,templates[name].includes(id)]))});
}
export function ChartTemplates({config,apply}){
  const [name,choose]=useState('Scalping'),[message,set]=useState('');
  const key='trading-desk.overlays.v1.'+name;
  const preset=template(name,key);
  function save(){
    const value=snapshot(config);
    writeView(key,value);
    set(JSON.stringify(value)===JSON.stringify(readView(key))?'Saved in this browser.':'This browser could not save the template.');
  }
  return <details className="cross-market">
    <summary>Chart templates</summary>
    <div className="linked-controls">
      <select value={name} onChange={e=>{choose(e.target.value);set('');}} aria-label="Chart template">
        {Object.keys(templates).map(id=><option key={id}>{id}</option>)}
      </select>
      <button type="button" className="button" onClick={()=>{apply({...preset,priceRange:null});set('Applied to this chart and interval.');}}>Apply template</button>
      <button type="button" className="button" onClick={save}>Save current as {name}</button>
      <button type="button" className="text-button" onClick={()=>{writeView(key,null);set(readView(key)?'Unable to reset.':'Built-in template restored.');}}>Restore template</button>
    </div>
    <p>{INDICATOR_KEYS.filter(key=>preset.enabled[key]).map(key=>key.toUpperCase()).join(' · ')||'No indicators'} · {preset.showLevels?'Levels shown':'Levels hidden'}</p>
    <p>Applies overlay visibility, fit and hover settings with automatic price scaling. Drawings, interval and strategy checks stay in place.</p>
    <small role="status">{message}</small>
  </details>;
}
