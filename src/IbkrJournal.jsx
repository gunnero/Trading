import {visiblePoll} from './visiblePoll';
import {useEffect,useMemo,useRef,useState} from 'react';
import {journalBroker} from './data/journal-brokers.mjs';
import {PageHeader} from './PageHeader';
import {JournalTrades} from './TradeJournal';
import {ibkrRequest,IbkrConnection} from './IbkrConnection';
import {useDisplayTime} from './DisplayTime';

export default function IbkrJournal({workspace,nav,tradeId,onClearTrade}){
  const [data,setData]=useState(null),[error,setError]=useState(''),[saving,setSaving]=useState(false),[connection,setConnection]=useState(false);
  const {journalStamp,zoneLabel}=useDisplayTime(),busy=useRef(false);
  const [refresh,setRefresh]=useState(0);
  useEffect(()=>{let alive=true;const poll=()=>{if(busy.current)return;ibkrRequest('/api/journal/ibkr').then(value=>{if(alive&&!busy.current)setData(old=>{
    if(old?.revision>value.revision)return old;
    return old?.revision===value.revision?{...value,journal:old.journal}:value;
  });}).catch(e=>{if(alive)setError(e.message);});};const stop=visiblePoll(poll,5000);return()=>{alive=false;stop();};},[refresh]);
  const savedTrades=workspace.data.journal?.trades,syncedTrades=data?.journal.trades;
  useEffect(()=>{
    if(syncedTrades&&workspace.ibkrReview)workspace.ibkrReview.current={trades:syncedTrades,at:Date.now()};
  },[syncedTrades,workspace.ibkrReview]);
  const legacy=useMemo(()=>(savedTrades||[]).filter(t=>journalBroker(t)==='ibkr'),[savedTrades]);
  const combined=useMemo(()=>syncedTrades?{version:1,trades:[...syncedTrades,...legacy]}:null,[syncedTrades,legacy]);
  async function update(change){
    busy.current=true;setSaving(true);setError('');
    try{
      const current={...workspace.data,journal:combined},next=change(current);
      const modified=next.journal.trades.filter(t=>JSON.stringify(t)!==JSON.stringify(combined.trades.find(old=>old.id===t.id)));
      if(modified.length!==1||next.journal.trades.length!==combined.trades.length)throw Error('IBKR executions are managed by sync. Only notes, tags and strategy review can be edited.');
      const t=modified[0];if(legacy.some(old=>old.id===t.id)){workspace.update(current=>({...current,journal:{...current.journal,trades:current.journal.trades.map(old=>old.id===t.id?t:old)}}));return;}setData(await ibkrRequest('/api/journal/ibkr/notes',{id:t.id,revision:data.revision,notes:t.notes,tags:t.tags,review:t.review,risk:t.risk}));
    }catch(e){setError(e.message);throw e;}finally{busy.current=false;setSaving(false);}
  }
  const info=<>
    <div className="ibkr-status"><strong>IBKR · USD options</strong> · {data?.syncing?'Syncing…':data?.configured?'Automatic sync every 15 minutes':'Not connected'}
      {data?.lastSuccess&&<> · Last sync {journalStamp(data.lastSuccess)} {zoneLabel}</>}
      <p>Totals cover recorded USD option closes. IBKR’s Value chart tracks account equity, including cash and open positions.</p>
      <p>Executions are matched FIFO by reported time within each account and contract, with execution ID breaking same-second ties.</p>
      {data?.message&&<p role="status" className="amber">{data.message}</p>}
      {data?.skipped>0&&<p>{data.skipped} non-option report rows excluded from this options journal.</p>}
      {data?.coverage?.length>0&&<p>Latest Activity report: {data.coverage.map(c=>`${c.from} – ${c.to}`).join(', ')}. Previously saved executions are retained.</p>}
      {!!data?.lifecycleReview?.length&&<details><summary>Lifecycle review · {data.lifecycleReview.length} {data.lifecycleReview.length===1?'contract':'contracts'}</summary>{data.lifecycleReview.map(contract=><p key={contract.contractId}>{contract.symbol&&`${contract.symbol} · `}Conid {contract.contractId} · {contract.events.join(', ')}</p>)}</details>}
      {!!data?.unmatched?.length&&<details><summary>{data.unmatched.length} unmatched closing fills</summary>{data.unmatched.map((f,index)=><p key={f.executionId||index}>{f.symbol} · {f.quantity} contracts · {journalStamp(f.at)} {zoneLabel}{f.executionId&&` · execution ${f.executionId}`}</p>)}</details>}
      <button type="button" className="text-button" aria-expanded={connection} onClick={()=>setConnection(!connection)}>IBKR connection settings</button>
    </div>
    {connection&&<IbkrConnection onTimezoneCorrected={()=>setRefresh(n=>n+1)}/>}{error&&<p className="amber" role="alert">{error}</p>}
  </>;
  if(!data)return <div className="journal-page jt-page"><PageHeader title="IBKR journal" description="Your IBKR option trades and review notes."/>{nav}{info}<p role="status">Loading IBKR journal…</p></div>;
  const adapter={data:{...workspace.data,journal:combined},status:saving?'saving':'saved',update};
  return <JournalTrades workspace={adapter} nav={nav} tradeId={tradeId} onClearTrade={onClearTrade} managed onConnect={()=>setConnection(true)} title="IBKR journal" extra={info}/>;
}
