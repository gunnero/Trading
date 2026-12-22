import {PremiumDrivers} from './PremiumDrivers';
import {useEffect} from 'react';
import {optionRequest,useOptions} from './useOptionChain';
import {contractReading,contractSnapshot,readingText,sameContract} from './data/desk-contract.mjs';
import {useDisplayTime} from './DisplayTime';

export function useContractFollow(attachment,visible){
  const key=attachment?.key;
  useEffect(()=>{
    if(!key)return;
    // Register only the verified identity. This does not add a watchlist pin.
    const life=new AbortController();
    void optionRequest('pins',life.signal,{key}).catch(()=>{});
    return ()=>life.abort();
  },[key]);
  const feed=useOptions(visible&&key?'pins?key='+encodeURIComponent(key):null,0,3000);
  const leg=feed.pins?.[0];
  const read=()=>{
    const at=Date.now();
    if(sameContract(attachment,leg)){
      const fresh=contractSnapshot(leg,attachment.premiumFrame,at);
      if(contractReading(fresh))return fresh;
    }
    return attachment&&contractReading({...attachment,at})?{...attachment,at}:null;
  };
  return {read,status:read()?'Live':leg?.reason||'No fresh quote'};
}

export function ContractDelta({delta}){
  const {clockStamp,zoneLabel}=useDisplayTime();
  if(!delta)return null;
  return <section className="desk-delta" aria-label="Contract follow-up">
    <strong>Contract changes since {clockStamp(delta.at)} {zoneLabel}</strong>
    {delta.reason?<p>{delta.reason}</p>:<table><thead><tr><th>IBKR</th><th>Earlier</th><th>Now</th><th>Change</th></tr></thead>
      <tbody>{delta.rows.map(({label,old,value})=>{
        const diff=old!=null&&value!=null?value-old:null;
        return <tr key={label}><th>{label}</th><td>{readingText(old)}</td><td>{readingText(value)}</td>
          <td>{diff>0?'+':''}{readingText(diff)}</td></tr>;
      })}</tbody></table>}
    <PremiumDrivers drivers={delta.drivers}/>
    <small>Underlying and Greeks use the IBKR model. Percentage changes are in points. Dashes mean unavailable.</small>
  </section>;
}

export function useComparisonFollow(items,visible){
  const keys=items?.every(r=>r.key)?items.map(r=>r.key):[];
  const path=visible&&keys.length?new URLSearchParams(keys.map(k=>['key',k])).toString():'';
  useEffect(()=>{
    if(!path)return;
    const life=new AbortController();
    for(const key of new URLSearchParams(path).getAll('key'))
      void optionRequest('pins',life.signal,{key}).catch(()=>{});
    return ()=>life.abort();
  },[path]);
  const feed=useOptions(path?'pins?'+path:null,0,3000);
  function read(){
    return items?.map(item=>{
      const fresh=feed.pins?.find(row=>sameContract(item,row));
      const result=fresh&&contractSnapshot(fresh,item.premiumFrame,Date.now());
      return contractReading(result)?result:item;
    });
  }
  const readings=read();
  return {read,readings,fresh:readings?.filter((row,i)=>row!==items[i]).length};
}
