import './storage-report.css';

function size(bytes){
  if(!Number.isSafeInteger(bytes)||bytes<0)return 'Unavailable';
  if(bytes<1024)return bytes+' B';
  const scale=Math.min(3,Math.floor(Math.log2(bytes)/10));
  return (bytes/(1024**scale)).toFixed(1)+' '+['B','KiB','MiB','GiB'][scale];
}

export function StorageReport({storage:s}){
  const total=s.databases+s.chain+s.recordFiles+s.documents+s.charts+s.quotes+s.feeds;
  return <section className="storage-report" aria-label="Storage dashboard">
    <h3>Measured storage · {size(total)}</h3>
    {s.incomplete&&<p className="amber" role="status">Some storage could not be measured. Totals may be incomplete.</p>}
    <dl>
      <div><dt>Databases</dt><dd>{size(s.databases)}</dd></div>
      <div><dt>Chain history</dt><dd>{size(s.chain)}</dd></div>
      <div><dt>Saved records</dt><dd>{size(s.recordFiles)}</dd></div>
      <div><dt>Attachments · {s.attachmentCount}</dt><dd>{size(s.documents)}</dd></div>
      <div><dt>Journal charts · {s.chartCount}</dt><dd>{size(s.charts)}</dd></div>
      <div><dt>Market and FX cache</dt><dd>{size(s.feeds)}</dd></div>
      <div><dt>Execution quote cache</dt><dd>{size(s.quotes)}</dd></div>
    </dl>
    <p>Included in databases · Option chart history {size(s.historyBytes)} · Chat messages {size(s.chatBytes)}{s.chats!=null&&' · '+s.chats+' of 50 chat slots used'}</p>
    <p>File sizes on the desk server exclude release backups, temporary files and browser storage. Separate chart and attachment totals count files uploaded to the desk.</p>
  </section>;
}

function Days({name,value,choices,off,disabled,change}){
  return <label>{name} <select aria-label={name} disabled={disabled} value={value??'default'}
    onChange={e=>change(e.target.value==='default'?null:Number(e.target.value))}>
    {choices.includes(null)&&<option value="default">Count limit only</option>}
    <option value="0">{off}</option>
    {choices.filter(Boolean).map(days=><option key={days} value={days}>{days} day{days===1?'':'s'}</option>)}
  </select></label>;
}

export function RetentionControls({data,busy,request}){
  const save=change=>request({type:'retention',...change});
  const {days,archiveDays,reviewDays,quoteDays,deleteArchivedDays,limitPreviousQuotes}=data.privacy;
  return <details className="retention-controls">
    <summary>History preferences</summary>
    <p>The newest 2,500 chain samples can be kept. A shorter window removes older samples on the next capture. Pausing preserves current samples.</p>
    <div className="record-line">
      <Days name="Chain observations" disabled={busy} value={days} choices={[null,1,7,30]} off="Pause capture"
        change={next=>{if(!next||confirm('Remove samples older than '+next+' days at the next capture?'))save({days:next});}}/>
      <Days name="New execution quote recordings" disabled={busy} value={quoteDays??7} choices={[1,3,7]} off="Pause capture" change={next=>save({quoteDays:next,limitPreviousQuotes:false})}/>
    </div>
    <p>Execution review matches fills with quotes recorded while the chain is active. Changing the window affects future recordings. Cleanup runs hourly.</p>
    {[1,3].includes(quoteDays)&&<label><input type="checkbox" disabled={busy} checked={!!limitPreviousQuotes}
      onChange={e=>{
        const next=e.target.checked;
        if(!next||confirm('Permanently remove existing execution recordings older than '+quoteDays+' days during hourly cleanup?'))
          save({limitPreviousQuotes:next,confirmExpiry:true});
      }}/> Also shorten older recordings to {quoteDays} day{quoteDays===1?'':'s'}</label>}
    <div className="record-line">
      <Days name="Auto-archive inactive chats" disabled={busy} value={archiveDays??0} choices={[30,90,180]} off="Off" change={next=>save({archiveDays:next})}/>
      <Days name="Review inactive chats after" disabled={busy} value={reviewDays??0} choices={[7,30,90,180,365]} off="Off" change={next=>save({reviewDays:next})}/>
    </div>
    <p>Ask DESK → Manage chats flags unpinned conversations for review. You choose which to delete. Archiving keeps messages and uses a slot. Pinned or manually restored chats stay visible.</p>
    <Days name="Delete explicitly archived chats after" disabled={busy} value={deleteArchivedDays??0}
      choices={[30,90,180,365]} off="Never" change={next=>{
        if(!next||confirm('Permanently delete unpinned chats after '+next+' days since you archived or last updated them? This runs hourly. Download an archive first if needed.'))
          save({deleteArchivedDays:next,confirmExpiry:true});
      }}/>
    <p>Only chats you explicitly archive with a recorded date qualify. Pinned, restored, automatically archived and undated chats are kept.</p>
    <p>Lesson video and audio files are temporary and removed after processing. These settings leave release backups untouched.</p>
  </details>;
}
