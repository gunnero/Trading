import {useState} from 'react';
import {orderedRows} from './data/record-table.mjs';
import './record-table.css';

// Keep the original records and any totals intact. Sort the underlying typed
// values so formatted prices, dates and percentages retain their meaning.
export function RecordTable({label,columns,rows,children,className='',tableClassName=''}){
  const [filter,setFilter]=useState(''),[sort,setSort]=useState(null);
  const results=orderedRows(rows,columns,filter,sort);
  function change(index){
    setSort(old=>old?.index!==index?{index,desc:false}:old.desc?null:{index,desc:true});
  }
  return <>
    <div className="record-table-tools">
      <input type="search" placeholder="Filter rows" aria-label={'Filter '+label} value={filter}
        onChange={e=>setFilter(e.target.value)}/>
      <small role="status">{results.length} of {rows.length}</small>
      {(filter||sort)&&<button type="button" className="text-button" onClick={()=>{setFilter('');setSort(null);}}>Reset table</button>}
    </div>
    <div className={'record-table '+className} tabIndex={0} role="region" aria-label={label}>
      <table className={tableClassName} aria-label={label}><thead><tr>
        {columns.map(([name,read],i)=>{
          const order=sort?.index===i?(sort.desc?'descending':'ascending'):undefined;
          return <th scope="col" key={name} aria-sort={order}>{read?
            <button type="button" onClick={()=>change(i)}>{name}<span aria-hidden="true">{order?(sort.desc?' ↓':' ↑'):' ↕'}</span></button>:name}</th>;
        })}
      </tr></thead>
      <tbody>{results.map(children)}</tbody></table>
      {!results.length&&!!filter&&<p role="status">No matching records</p>}
    </div>
  </>;
}
