import {useMemo,useState} from 'react';
import {compareExecutions,fillColumns,readExecutions,flexExecutionRows} from './data/fill-comparison.mjs';
import {csvText} from './data/statement.mjs';
import {RecordTable} from './RecordTable';
import {saveReport} from './DeskLibrary';

function parseFile(text,zone){
  if(!text.trimStart().startsWith('<'))return readExecutions(text);
  if(/<!DOCTYPE|<!ENTITY/i.test(text))throw Error('Use an unmodified Flex report without external declarations.');
  const xml=new DOMParser().parseFromString(text,'application/xml');
  if(xml.querySelector('parsererror')||xml.documentElement.localName!=='FlexQueryResponse')throw Error('Expected a Flex activity report.');
  const trades=[...xml.querySelectorAll('FlexStatements > FlexStatement > Trades > Trade[assetCategory="OPT"]')];
  return flexExecutionRows(trades.map(trade=>{
    const row=Object.fromEntries([...trade.attributes].map(attr=>[attr.name,attr.value]));
    const owner=trade.parentElement.parentElement.getAttribute('accountId');
    if(owner&&row.accountId&&row.accountId!==owner)throw Error('The Flex account differs from the statement header.');
    return {...row,accountId:row.accountId||owner};
  }),zone);
}

export function StatementCheck({groups,month,flex}){
  const [open,toggle]=useState(false),[zone,choose]=useState(''),[rows,set]=useState([]),[error,report]=useState(''),[busy,wait]=useState(false);
  async function load(e){
    const file=e.target.files?.[0];
    e.target.value='';
    if(!file)return;
    wait(true);set([]);report('');
    try{
      if(file.size>2e6)throw Error('Choose a CSV or XML file up to 2 MB.');
      const next=parseFile(await file.text(),zone);
      compareExecutions([],next,month);
      set(next);
    }catch(error){report(error.message);}
    finally{wait(false);}
  }
  const result=useMemo(()=>!!rows.length&&compareExecutions(groups.flatMap(g=>g.trades),rows,month),[groups,month,rows]);
  const issues=result?.issues?.map(({row,issue})=>[row.id,new Date(row.at).toISOString(),row.symbol+' '+row.expiration+' '+row.strike+' '+row.optionType,row.side,row.quantity,row.price,issue]);
  const columns=['Execution ID','UTC','Contract','Side','Qty','Price','Review'];
  return <details onToggle={e=>{toggle(e.currentTarget.open);if(!e.currentTarget.open){set([]);report('');}}}>
    <summary>Compare broker executions · {month}</summary>
    {open&&<>
      <p>Use a complete month of USD option executions for one firm and account by Skopje fill time. The file stays in this browser. Comparison never changes your journal.</p>
      <div className="record-line">
        <button type="button" className="text-button" onClick={()=>saveReport(csvText([fillColumns]),'execution-template.csv','text/csv')}>Download CSV template</button>
        <label>Flex XML report timezone<select disabled={busy} value={zone} onChange={e=>{choose(e.target.value);set([]);report('');}}>
          <option value="">Choose for Flex XML</option>
          {['America/New_York','America/Chicago','Europe/Skopje','Europe/London','UTC'].map(z=><option key={z}>{z}</option>)}
        </select></label>
        <label>Execution CSV or IBKR Flex activity XML<input type="file" accept=".csv,.xml" onChange={load} disabled={busy||flex===undefined}/></label>
      </div>
      <small>For CSV, use exact firm and account names, one row per execution, an ISO UTC timestamp ending in Z, YYYY-MM-DD expiration, CALL or PUT, BUY or SELL, and positive whole quantities. XML reads option trades only. Omitted IDs may reflect withheld contracts, partial files or missing journal records. Fees are reviewed separately.</small>
      {error&&<p role="alert">{error}</p>}
      {result&&<section aria-label="Statement differences">
        <p role="status">{result.firm} · {result.account} · {result.matched} matching executions · {issues.length} to review</p>
        {flex===false&&result.firm==='IBKR'&&<p>Saved Flex history unavailable. Only local records were compared.</p>}
        <div className="record-line">
          <button className="text-button" type="button" onClick={()=>set([])}>Clear comparison</button>
          {!!issues.length&&<button className="text-button" type="button" onClick={()=>saveReport(csvText([columns,...issues]),'execution-review-'+month+'.csv','text/csv')}>Export differences</button>}
        </div>
        {!!issues.length&&<RecordTable label="Statement differences" columns={columns.map((name,j)=>[name,r=>r[j],j===4||j===5?'numeric':null])} rows={issues}>
          {(row,i)=><tr key={i}>{row.map((value,j)=><td key={j}>{value??'—'}</td>)}</tr>}
        </RecordTable>}
      </section>}
    </>}
  </details>;
}
