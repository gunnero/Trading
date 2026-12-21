import {spawn} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {isAbsolute} from 'node:path';
import {fileURLToPath} from 'node:url';
import {chainClock,contractLabel,spread,quoteState} from '../src/data/option-chain.mjs';
import {fail} from './chain-feed.mjs';

const script=fileURLToPath(new URL('./ibkr-chain.py',import.meta.url));

// Separate read-only client. Only send IDs resolved by the foreground chain.
export function alertSource({python,port,clientId,now,launch=spawn}){
  const enabled=!!python&&isAbsolute(python)&&Number.isInteger(+port)&&+port>=1024&&+port<=65535&&
    Number.isInteger(clientId)&&clientId>0&&clientId<2147483647;
  let child,selection,beat=0,retry=0,quotes={};
  function stop(delay=0){
    const old=child;
    child=null;selection='';quotes={};retry=now()+delay;
    if(old){old.stdin.end();old.kill();}
  }
  function read(ids){
    const at=now();
    if(!enabled)return {};
    if(!ids.length){if(child)stop();return {};}
    if(child&&at-beat>45000)stop(15000);
    if(at<retry)return {};
    if(!child){
      const proc=child=launch(python,['-I','-B',script,String(port),String(clientId)],
        {stdio:['pipe','pipe','ignore'],env:{PATH:'/usr/bin:/bin',LANG:'C.UTF-8'}});
      beat=at;
      const end=()=>{if(child===proc)stop(15000);};
      proc.once('error',end);proc.once('close',end);proc.stdin.on('error',end);
      let pending='';
      proc.stdout.setEncoding('utf8');
      proc.stdout.on('data',chunk=>{
        if(child!==proc)return;
        pending+=chunk;
        if(pending.length>128000)return end();
        const lines=pending.split('\n');pending=lines.pop();
        for(const line of lines){
          try{
            const msg=JSON.parse(line);
            if(msg.fatal)return end();
            if(msg.heartbeat)beat=now();
            if(msg.selection===selection&&msg.quotes)quotes=msg.quotes;
          }catch{return end();}
        }
      });
    }
    const key=ids.join(',');
    if(selection!==key){
      selection=key;quotes={};
      child.stdin.write(JSON.stringify({alerts:ids,selection})+'\n');
    }
    return quotes;
  }
  return {enabled,read,close:stop};
}

export function contractAlerts({store,resolve,source,now,pins,findPlan}){
  let states=new Map(),fault=false;
  function history(book){
    const recent=book.rules.filter(a=>a.hit);
    return [...new Map([...recent,...(book.history||[])].map(a=>[a.id,a])).values()]
      .sort((a,b)=>b.hit.at-a.hit.at).slice(0,100);
  }
  function sample(){
    const at=now(),book=store.read(),clocks=new Map();
    function state(a){
      if(a.hit)return 'Triggered';
      if(!clocks.has(a.symbol))clocks.set(a.symbol,chainClock(at,a.symbol));
      const clock=clocks.get(a.symbol);
      if(a.expiry<clock.first)return 'Expired';
      if(!clock.open)return 'Market closed';
      return source.enabled?'Pending':'Feed unavailable';
    }
    const status=new Map(book.rules.map(a=>[a.id,state(a)]));
    const ids=new Set(book.rules.filter(a=>status.get(a.id)==='Pending').map(a=>a.conId));
    const publish=pins?.allocate(ids,at);
    const ticks=source.read([...ids].sort());
    publish?.(ticks,source.enabled);
    let changed=false;
    const rules=book.rules.map(a=>{
      if(status.get(a.id)!=='Pending')return a;
      const row=ticks[a.conId],quality=quoteState(row,clocks.get(a.symbol),at);
      status.set(a.id,quality==='Live'?'Watching':'Paused · '+quality);
      if(quality!=='Live')return a;
      const value=a.field==='spread'?spread(row).percent:row[a.field];
      if(!(a.above?value>=a.target:value<=a.target))return a;
      changed=true;
      status.set(a.id,'Triggered');
      return {...a,hit:{at,value,bid:row.bid,ask:row.ask}};
    });
    if(changed)store.save({rules,history:history({...book,rules})});
    states=status;fault=false;
  }
  function tick(){try{sample();}catch{fault=true;}}
  const timer=setInterval(tick,1000);timer.unref();tick();
  function read(){
    return {enabled:source.enabled,history:history(store.read()).map(({conId,...a})=>a),rules:store.read().rules.map(({conId,...a})=>({...a,
      state:fault?'Unavailable':states.get(a.id)||'Connecting'}))};
  }
  function change(input){
    const book=store.read();
    let rules=book.rules;
    if(input.action==='plan'){
      const plan=findPlan?.(input.id),level=input.level,at=now();
      if(!source.enabled)throw fail(503,'Background market feed unavailable.');
      if(!plan||!['entry','stop','target'].includes(level)||!Number.isSafeInteger(plan.conId)||plan.conId<=0||
        plan.expiry<chainClock(at,plan.symbol).first)throw fail(409,'This plan is no longer available.');
      const long=plan.side==='long',field=(level==='entry')===long?'ask':'bid';
      const above=level==='target'?long:!long,target=plan[level];
      if(!Number.isFinite(target)||target<=0)throw fail(400,'Choose a positive premium for this alert.');
      if(rules.length>=12||rules.some(r=>!r.hit&&r.key===plan.key&&r.field===field&&r.above===above&&r.target===target))
        throw fail(409,'Already watching or alert limit reached.');
      rules=[...rules,{id:randomUUID(),planId:plan.id,level,key:plan.key,conId:plan.conId,symbol:plan.symbol,expiry:plan.expiry,
        listing:plan.listing,strike:plan.strike,right:plan.right,
        label:contractLabel(plan)+' · '+plan.expiry+' · '+plan.side+' '+level,field,above,target,created:at}];
    }else if(input.action==='remove'){
      rules=rules.filter(a=>a.id!==input.id);
    }else if(input.action==='rearm'){
      const prior=history(book).find(a=>a.id===input.id);
      if(!prior||(prior.planId&&!findPlan?.(prior.planId))||prior.expiry<chainClock(now(),prior.symbol).first||!source.enabled)
        throw fail(409,'This alert is no longer available.');
      const {hit,...rule}=prior;
      rules=rules.filter(a=>a.id!==prior.id);
      if(rules.length>=12||rules.some(a=>!a.hit&&a.key===rule.key&&a.field===rule.field&&a.target===rule.target&&a.above===rule.above))
        throw fail(409,'Already watching or alert limit reached.');
      rules=[...rules,{...rule,id:randomUUID(),created:now()}];
    }else if(input.action==='add'){
      if(!source.enabled)throw fail(503,'Background market feed unavailable.');
      const {key,field,target,above}=input;
      if(typeof key!=='string'||!['bid','ask','spread'].includes(field)||typeof above!=='boolean'||
        !Number.isFinite(target)||target<0||target>1e7)throw fail(400,'Check alert threshold.');
      if(rules.length>=12)throw fail(409,'Remove a background alert first.');
      const leg=resolve(key),at=now();
      if(!Number.isSafeInteger(leg.id)||leg.id<=0||leg.expiry<chainClock(at,leg.symbol).first)
        throw fail(409,'Verify the contract again.');
      if(rules.some(a=>!a.hit&&a.key===key&&a.field===field&&a.target===target&&a.above===above))
        throw fail(409,'This alert is already set.');
      rules=[...rules,{id:randomUUID(),key,conId:leg.id,symbol:leg.symbol,expiry:leg.expiry,
        listing:leg.listing,strike:leg.strike,right:leg.right,
        label:contractLabel(leg)+' · '+leg.expiry,field,above,target,created:at}];
    }else throw fail(400,'Unknown alert action.');
    store.save({rules,history:history(book)});tick();return read();
  }
  return {read,change,tick,close(){clearInterval(timer);source.close();}};
}
