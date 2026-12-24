import {TableScroll} from './TableScroll';
import {Children,cloneElement,useState} from 'react';
import {orderedRows} from './data/record-table.mjs';
import './record-table.css';

// A column is [title, read, optional 'numeric']. Omit read for actions or
// private values so neither filtering nor sorting can reveal hidden data.
export function RecordTable({label,columns,rows,children,className='',tableClassName='',colgroup,pinned,caption}){
  const [filter,setFilter]=useState(''),[sort,setSort]=useState(null);
  const current=columns[sort?.index]?.[1]&&sort.name===columns[sort.index][0]?sort:null;
  const results=orderedRows(rows,columns,filter,current);
  const locked=!!pinned;
  if(locked&&filter.trim()&&!results.includes(pinned))results.unshift(pinned);
  const numeric=columns.some(c=>c[2]==='numeric');
  function change(index){
    const name=columns[index][0];
    setSort(current?.index!==index?{name,index,desc:false}:current.desc?null:{name,index,desc:true});
  }
  function render(row,index){
    const tr=children(row,index);
    if(!numeric||tr?.type!=='tr')return tr;
    return cloneElement(tr,{},Children.map(tr.props.children,(cell,i)=>
      columns[i]?.[2]==='numeric'&&cell?.type==='td'?cloneElement(cell,{'data-numeric':''}):cell));
  }
  const options=columns.flatMap(([name,read],i)=>read?['asc','desc'].map(dir=>
    <option key={dir+i} value={dir+i}>{name} {dir==='asc'?'↑':'↓'}</option>):[]);
  return <>
    <div className="record-table-tools">
      <input type="search" placeholder="Filter rows" aria-label={'Filter '+label} value={filter} disabled={locked}
        onChange={e=>setFilter(e.target.value)}/>
      <select className="record-mobile-order" disabled={locked} aria-label={'Sort '+label}
        value={current?(current.desc?'desc':'asc')+current.index:''} onChange={e=>{
          const value=e.target.value,index=Number(value.replace(/^\D+/,''));
          setSort(value?{name:columns[index][0],index,desc:value.startsWith('desc')}:null);
        }}>
        <option value="">Original order</option>{options}
      </select>
      <small role="status">{results.length} of {rows.length}</small>
      {(filter||current)&&<button type="button" className="text-button" disabled={locked} onClick={()=>{setFilter('');setSort(null);}}>Reset table</button>}
    </div>
    <TableScroll className={'record-table '+className} label={label}
      resetOn={JSON.stringify([filter,current?.index,current?.desc])}>
      <table className={tableClassName} aria-label={label}>{caption&&<caption className="sr-only">{caption}</caption>}{colgroup}<thead><tr>
        {columns.map(([name,read,type],i)=>{
          const order=current?.index===i?(current.desc?'descending':'ascending'):undefined;
          return <th scope="col" key={name} data-numeric={type==='numeric'?'':undefined} aria-sort={order}>{read?
            <button type="button" disabled={locked} onClick={()=>change(i)}>{name}<span aria-hidden="true">{order?(current.desc?' ↓':' ↑'):' ↕'}</span></button>:name}</th>;
        })}
      </tr></thead>
      <tbody>{results.map(render)}</tbody></table>
      {!results.length&&!!filter&&<p role="status">No matching records</p>}
    </TableScroll>
  </>;
}
