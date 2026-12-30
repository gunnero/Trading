import {AnswerAudit,focusEvidence} from './DeskAnswerAudit';
import {reviewRules} from './data/desk-playbook.mjs';
import {PlaybookReview,RuleIssues} from './PlaybookReview';
import {DeskVoice} from './DeskVoice';
import {DeskLibrary} from './DeskLibrary';
import {SourceChecks,SessionDigest} from './DeskEvidence';
import {MetricHelp} from './MetricHelp';
import {readSession,saveSession} from './desk-session';
import {ContractDelta,useContractFollow,useComparisonFollow} from './ContractFollow';
import {ChatManager} from './ChatManager';
import {DeskScreenshot} from './DeskScreenshot';
import {Changes,useChanges} from './DeskChanges';
import {FollowTrade} from './TradeUpdates';
import {CreateContractPlan} from './ContractPlans';
import {comparisonSource,contractSource} from './data/desk-contract.mjs';
import {ChartPicker,QuickReviews,SessionContext} from './AskSession';
import {useMarketClock} from './MarketClock';
import {createPortal} from 'react-dom';
import {stageLabel} from './data/retests.mjs';
import {Bell,Checks,CheckCircle,WarningCircle,ChatCircle,Circle} from '@phosphor-icons/react';
import './ask-session.css';
import {useEffect, useRef, useState} from 'react';
import {ArrowRight, ArrowUpRight, BookOpen, CalendarBlank, ChatCircleText, Clock, Copy, Plus, Sparkle, Trash, X} from '@phosphor-icons/react';
import {PageHeader} from './PageHeader';
import {useDisplayTime} from './DisplayTime';
import {apiFetch} from './auth-client';
import {DeskReview} from './DeskReview';
import {EventPlaybook} from './EventPlaybook';
import {DeskSetupAlerts} from './DeskSetupAlerts';
import './desk-assistant.css';

const ruleExamples=['Check frame = 2m','Check direction = bullish','Check stage = confirmed','Check closes >= 2','Check EMA = aligned','Check VWAP = aligned','Check spread <= 5%'].join('\n');

const suggestions = [
  'What’s hot today?',
  'What do you see on my current chart?',
  'What are my saved SPY and QQQ levels?',
  'Find similar historical setups for my current ticker',
  'Analyze TSLA',
  'What economic releases are on today?',
  'Which watchlist companies report earnings this week?',
  'Which of my holdings report earnings this week?',
  'Show my QQQ trades tagged Early entry',
];

async function request(path, data, signal, method = data ? 'POST' : 'GET') {
  const video = data instanceof File;
  const timeout = AbortSignal.timeout(path === 'analyze-link' ? 240_000 : video ? 195_000 : path === 'ask' ? 115_000 : 55_000);
  const response = await apiFetch('/api/desk/' + path, {
    method, signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    ...(data && {headers: video ? {'Content-Type': data.type || ({mp4: 'video/mp4', mov: 'video/quicktime', webm: 'video/webm'})[data.name.split('.').at(-1).toLowerCase()] || 'application/octet-stream', 'X-Desk-Share': 'lesson'} : {'Content-Type': 'application/json'},
      body: video ? data : JSON.stringify(data)}),
  });
  const output = await response.json();
  if (!response.ok) throw Error(output.message || 'DESK is temporarily unavailable.');
  return output;
}

function externalLink(value) {
  try {
    const url = new URL(value);
    return ['https:', 'http:'].includes(url.protocol) && !url.username && !url.password ? url.href : null;
  } catch { return null; }
}

function SourceCards({sources, prefix = 'desk-source-',charts,showChart}) {
  const {clockStamp, zoneLabel} = useDisplayTime();
  return <div className="desk-ai-sources">
    {sources.map(source => {
      const href = externalLink(source.href);
      return <section className="desk-ai-card" key={source.id} id={prefix + source.id} aria-label={source.title}>
        <header>
          <h2>{source.title}</h2>
          <a href={'#' + source.route} className="desk-ai-link">Open in DESK <ArrowRight size={15}/></a>
        </header>
        <div className="desk-ai-attribution">
          {href ? <a href={href} target="_blank" rel="noreferrer">{source.source} <ArrowUpRight size={12}/></a> : <span>{source.source}</span>}
          {source.asOf && <span>Retrieved {clockStamp(source.asOf)} {zoneLabel}</span>}
          {source.status === 'partial' && <span className="desk-ai-warning">Cached or incomplete</span>}
          {source.status === 'unavailable' && <span className="desk-ai-warning">Unavailable</span>}
        </div>
        {source.message && <p className="desk-ai-muted">{source.message}</p>}
        {!!source.rows.length && <ul>{source.rows.map((row, index) => {
          const link = externalLink(row.href);
          const candle=row.at&&charts?.find(chart=>chart.id===source.id)?.candles.some(bar=>bar.at===row.at);
          return <li key={index} tabIndex={-1} data-record={index}>
            {link ? <a href={link} target="_blank" rel="noreferrer">{row.title} <ArrowUpRight size={13}/></a> : row.route ? <a href={'#' + row.route}>{row.title}</a> : <strong>{source.id==='comparison'&&'ABCD'[index]+' · '}{row.title}</strong>}
            <span>{row.detail}</span>
            {candle&&<button type="button" className="text-button" onClick={()=>showChart({id:source.id,at:row.at})}>Highlight {clockStamp(row.at)} on chart</button>}
          </li>;
        })}</ul>}
        {source.limited && <p className="desk-ai-muted">More records may be available in the source page.</p>}
      </section>;
    })}
  </div>;
}

function AiSummary({data}) {
  const answer = data.answer;
  if (!answer && !data.aiError) return null;
  return <section className="desk-ai-card desk-ai-model" aria-label="OpenAI summary" aria-live="polite">
    <header><h2><Sparkle size={18}/> OpenAI summary</h2>{answer?.cached && <span>Cached</span>}</header>
    {data.aiError && <p className="desk-ai-warning">{data.aiError}</p>}
    {answer && <>
      <p className="desk-ai-model-text">{answer.text}</p>
      <AnswerAudit data={data} focusSource={(sourceId,index)=>focusEvidence('desk-source-',sourceId,index)}/>
      {!!answer.sourceIds.length && <div className="desk-ai-citations" aria-label="Cited sources">
        {data.sources.filter(source => answer.sourceIds.includes(source.id)).map(source => <button key={source.id} type="button" className="button secondary" onClick={() => {
          const card = document.getElementById('desk-source-' + source.id);
          card?.querySelector('a')?.focus({preventScroll: true});
          card?.scrollIntoView({block: 'start'});
        }}>{source.title}</button>)}
      </div>}
    </>}
  </section>;
}

export function DailyBriefing({sheet, archives, primarySymbol}) {
  const {clockStamp, zoneLabel} = useDisplayTime();
  const [data, setData] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [calendarRefresh, setCalendarRefresh] = useState(0);
  const active = useRef(null);

  async function load(ai = false) {
    if (active.current) return;
    const controller = new AbortController();
    active.current = controller;
    setBusy(true);
    setError('');
    try {
      const updated = await request('briefing', ai ? {ai: true} : null, controller.signal);
      if (!controller.signal.aborted) setData(updated);
    } catch (err) {
      if (!controller.signal.aborted) setError(err.message || 'The briefing could not be loaded.');
    } finally {
      if (active.current === controller) {
        active.current = null;
        setBusy(false);
      }
    }
  }

  useEffect(() => {
    void load();
    const timer = setInterval(() => { if (!document.hidden) void load(); }, 10 * 60_000);
    return () => {
      clearInterval(timer);
      active.current?.abort();
      active.current = null;
    };
  }, []);

  return <div className="desk-ai-page">
    <PageHeader title="Daily Session Briefing" description="U.S. releases, watchlist earnings, headlines, sentiment and your saved levels."
      actions={<><a className="button secondary" href="#ask"><ChatCircleText size={17}/> Ask DESK</a><button className="button secondary" disabled={busy}
        onClick={() => {setCalendarRefresh(value => value + 1); void load();}}>Refresh briefing</button></>}/>
    <div className="desk-ai-content">
      {busy && <p role="status" className="desk-ai-muted">{data ? 'Updating briefing…' : 'Loading today’s sources…'}</p>}
      {error && <p role="alert" className="desk-ai-warning">{error}{data && ' Showing the last loaded briefing.'}</p>}
      {data && <section className="desk-ai-session desk-ai-card" aria-label="U.S. session schedule">
          <div className="desk-ai-session-icon"><CalendarBlank size={23}/></div>
          <div><div className="desk-ai-muted">U.S. session · {data.day}</div><h2>{data.session.label}</h2><p>{data.session.schedule}</p>
            {data.session.nextOpen && <p>Next regular open · {clockStamp(data.session.nextOpen)} {zoneLabel}</p>}
            <p className="desk-ai-muted"><Clock size={14}/> Updated {clockStamp(data.generatedAt)} {zoneLabel}</p>
          </div>
        </section>}
      {data&&<SessionDigest data={data}/>}
      <EventPlaybook sheet={sheet} archives={archives} primarySymbol={primarySymbol} refreshVersion={calendarRefresh}/>
      {data && <>
        <AiSummary data={data}/>
        {data.aiAvailable && <div className="desk-ai-action">
          <button className="button secondary" type="button" disabled={busy} onClick={() => void load(true)}><Sparkle size={17}/> Summarize with OpenAI</button>
          <span className="desk-ai-muted">Shares these market sources and displayed levels with OpenAI.</span>
        </div>}
        <SourceCards sources={data.sources}/>
      </>}
    </div>
  </div>;
}

const emptyLesson = {title: '', rules: '', levelMethod: '', evidence: ''};

function ReviewRules({rules,disabled,add}){
  const {proposals,manual,count,issues}=reviewRules(rules);
  if(!rules.trim())return null;
  return <div className="desk-rule-review">
    <strong>{count} check lines · {proposals.length} suggestions · {manual.length} need review</strong>
    <RuleIssues issues={issues}/>
    {(count>20||proposals.length>0)&&<small>Only the first 20 check lines run. Adding a suggestion keeps your original text. Save the lesson to activate it.</small>}
    {proposals.map(({line,check})=><div key={check}>
      <span>{line}</span>
      <code>{check}</code>
      {check.startsWith('Check closes ')&&<small>Compares the configured requirement for closes.</small>}
      <button type="button" className="text-button" disabled={disabled||count>=20||rules.length+1+check.length>4500}
        onClick={()=>add(check)}>Add to draft</button>
    </div>)}
    {!!manual.length&&<details>
      <summary>Review manually ({manual.length})</summary>
      <p>These conditions have no automatic interpretation. Add a supported check below for any condition you can express directly.</p>
      <ul>{manual.map((line,index)=><li key={index}>{line}</li>)}</ul>
    </details>}
  </div>;
}

function TeachDesk({lessons, capabilities, capabilityNotice, lessonNotice, onLessons, onUse, onClose}) {
  const [draft, setDraft] = useState(emptyLesson);
  const [video, setVideo] = useState(null);
  const [transcript, setTranscript] = useState('');
  const [videoLink,setVideoLink] = useState('');
  const [startMinute,setStartMinute] = useState('');
  const [mode, setMode] = useState('video');
  const [share, setShare] = useState(false);
  const [review, setReview] = useState(false);
  const [coverage, setCoverage] = useState(null);
  const [busy, setBusy] = useState('');
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const active = useRef(null);
  const heading = useRef(null);
  const editor = useRef(null);

  useEffect(() => {
    heading.current?.focus();
    return () => active.current?.abort();
  }, []);

  function edit(lesson = emptyLesson) {
    setDraft(lesson);
    setCoverage(null);
    setReview(true);
    setNotice('');
    setError('');
  }

  async function run(label, job) {
    if (active.current) return;
    const controller = new AbortController();
    active.current = controller;
    setBusy(label);
    setError('');
    setNotice('');
    try { await job(controller.signal); }
    catch (err) { if (!controller.signal.aborted) setError(err.message); }
    finally {
      if (active.current === controller) active.current = null;
      if (!controller.signal.aborted) setBusy('');
    }
  }

  function analyze() {
    if (mode === 'video' && video.size > 50 * 1024 * 1024) {
      setError('Choose a video up to 50 MB.');
      return;
    }
    void run(mode === 'link' ? 'Opening the link and reading the video section…' : mode === 'video' ? 'Reading narration and sampled frames…' : 'Reading transcript…', async signal => {
      let result;
      if (mode === 'video') result = await request('analyze-video',video,signal);
      else if (mode === 'link') result = await request('analyze-link',{share:true,link:videoLink.trim(),start:Number(startMinute||0)*60},signal);
      else result = await request('analyze-lesson',{share:true,title:draft.title,transcript},signal);
      if (signal.aborted) return;
      if (mode === 'link') setVideoLink('');
      edit(result.lesson);
      setCoverage(result.coverage);
      setNotice('Draft ready. Check the rules and level method before saving.');
      requestAnimationFrame(() => editor.current?.focus());
    });
  }

  const startValid = startMinute === '' || /^\d{1,4}$/.test(startMinute) && Number(startMinute)<=1440;
  const materialReady = mode === 'video' ? video && capabilities.videoAvailable : mode === 'link' ? videoLink.trim() && startValid && capabilities.videoAvailable : transcript.trim();
  const clipTime = value => Math.floor(value/60) + ':' + String(Math.floor(value%60)).padStart(2,'0');
  return <section className="desk-ai-card desk-teach" aria-labelledby="desk-teach-title">
    <header><h2 id="desk-teach-title" tabIndex={-1} ref={heading}><BookOpen size={20}/> Teach DESK</h2>
      <button type="button" className="button secondary" onClick={onClose}><X size={16}/> Back to chat</button></header>
    {capabilityNotice}
    {lessonNotice || <div className="desk-teach-grid">
      <section aria-label="New lesson" className="desk-teach-input">
        <h3>Add a lesson</h3>
        <div className="desk-teach-tabs" aria-label="Lesson material">
          {[['video', 'Video'], ['link', 'Video link'], ['transcript', 'Transcript'], ['manual', 'Write rules']].map(([id, label]) => <button key={id} type="button"
            aria-pressed={mode === id} className="button secondary" disabled={!!busy} onClick={() => {
              setMode(id); setShare(false); setError('');
              if (id === 'manual') edit();
            }}>{label}</button>)}
        </div>
        {mode === 'video' && <>
          <label htmlFor="desk-lesson-video">Strategy video</label>
          <input id="desk-lesson-video" type="file" accept="video/mp4,video/quicktime,video/webm,.mp4,.mov,.webm" disabled={!!busy} onChange={event => setVideo(event.target.files?.[0] || null)}/>
          <p className="desk-ai-muted">MP4, MOV or WebM · Up to 50 MB and 10 minutes. DESK transcribes the narration and reads up to 12 sampled frames.</p>
        </>}
        {mode === 'link' && <>
          <label className="desk-teach-field">Bunny Stream video link
            <input type="url" autoComplete="off" spellCheck={false} value={videoLink} maxLength={2048} disabled={!!busy} onChange={event=>setVideoLink(event.target.value)} placeholder="Paste a direct .m3u8 playlist link"/>
          </label>
          <label className="desk-teach-field">Start at minute (optional)
            <input type="number" min={0} max={1440} step={1} value={startMinute} disabled={!!busy} onChange={event=>setStartMinute(event.target.value)} placeholder="0"/>
          </label>
          <p className="desk-ai-muted">DESK reads up to five minutes near the selected start. For a longer lesson, repeat with a later start. The signed link stays on DESK.</p>
        </>}
        {['video','link'].includes(mode) && capabilities.aiAvailable && !capabilities.videoAvailable && <p className="desk-ai-warning">Video processing is unavailable on this server. You can paste a transcript.</p>}
        {mode === 'transcript' && <label className="desk-teach-field">Lesson transcript
          <textarea rows={6} value={transcript} maxLength={22000} disabled={!!busy} onChange={event => setTranscript(event.target.value)} placeholder="Paste captions or your notes from a video."/>
        </label>}
        {mode !== 'manual' && <>
          {capabilities.aiAvailable ? <label className="desk-ai-checkbox"><input type="checkbox" checked={share} disabled={!!busy} onChange={event => setShare(event.target.checked)}/>
            {mode === 'transcript' ? 'Share this transcript with OpenAI' : 'Share the narration and sampled frames with OpenAI'}</label>
            : <p className="desk-ai-muted">OpenAI is required to analyze lesson material. You can write rules directly.</p>}
          <button className="button primary" type="button" disabled={!!busy || !share || !capabilities.aiAvailable || !materialReady} onClick={analyze}><Sparkle size={17}/> Draft lesson</button>
        </>}
      </section>
      <section aria-label="Saved playbook" className="desk-playbook">
        <h3>Strategy playbook</h3>
        {!lessons.length && <p className="desk-ai-muted">Saved lessons appear here.</p>}
        {lessons.map(lesson => <div key={lesson.id} className="desk-playbook-row">
          <strong>{lesson.title}</strong>
          <div>
            <button type="button" className="button secondary" disabled={!!busy} onClick={() => onUse(lesson)}>Use in chat</button>
            <button type="button" className="button secondary" disabled={!!busy} onClick={() => {edit(lesson); requestAnimationFrame(() => editor.current?.focus());}}>Edit</button>
            <button type="button" className="button secondary" aria-label={'Delete ' + lesson.title} disabled={!!busy} onClick={() => {
              if (window.confirm('Delete this lesson from your playbook?')) void run('Deleting lesson…', async signal => {
                const {lessons: next} = await request('lesson?id=' + encodeURIComponent(lesson.id), null, signal, 'DELETE');
                onLessons(next);
                if (draft.id === lesson.id) {setDraft(emptyLesson); setReview(false);}
              });
            }}><Trash size={16}/></button>
          </div>
        </div>)}
      </section>
    </div>}
    {busy && <p role="status" className="desk-ai-muted">{busy}</p>}
    {notice && <p role="status">{notice}</p>}
    {error && <p role="alert" className="desk-ai-warning">{error}</p>}
    {coverage && <p className="desk-ai-muted">{coverage.range && <>Video section {clipTime(coverage.range.start)}–{clipTime(coverage.range.end)} of {clipTime(coverage.range.total)} · </>}{coverage.sampledFrames} sampled frames · {Math.round(coverage.duration)}s clip · {coverage.hasTranscript ? 'Narration transcribed' : 'No spoken transcript'}</p>}
    {review && <form className="desk-teach-editor" onSubmit={event => {event.preventDefault(); void run('Saving lesson…', async signal => {
      const {lessons: next} = await request('lesson', draft, signal);
      onLessons(next);
      setDraft(emptyLesson);
      setReview(false);
      setCoverage(null);
      setNotice('Lesson saved to your playbook.');
    });}}>
      <h3 tabIndex={-1} ref={editor}>{draft.id ? 'Edit saved lesson' : 'Review lesson'}</h3>
      {[['title', 'Lesson title', 100], ['rules', 'Strategy rules', 4500], ['levelMethod', 'How to draw levels', 4500], ['evidence', 'Examples and uncertainties', 2500]].map(([key, label, max]) => <label key={key} className="desk-teach-field">{label}
        {key === 'title' ? <input value={draft[key]} maxLength={max} required disabled={!!busy} onChange={event => setDraft({...draft, [key]: event.target.value})}/>
          : <textarea rows={key === 'evidence' ? 3 : 5} value={draft[key]} maxLength={max} disabled={!!busy} onChange={event => setDraft({...draft, [key]: event.target.value})}/>}
      </label>)}
      <ReviewRules rules={draft.rules} disabled={!!busy} add={check=>setDraft({...draft,rules:draft.rules+'\n'+check})}/>
      <details className="desk-rules">
        <summary>Automatic playbook checks</summary>
        <p>Add a separate line for each check in Strategy rules. Use one setup for direction, stage, EMA and VWAP. Closes, window, fresh and widths compare configured rules. Age measures completed bars since confirmation, starting at zero. Distance measures zone widths from the break edge, using the scanner’s minimum width. Attach a contract for side, spread, volume, OI, volume/OI, IV or delta. In comparisons, name the contract slot, e.g. <code>Check A volume &gt;= 500</code>. Review free text manually. Up to 20 checks run per answer.</p>
        <p>For example, <code>Check age &lt; 3</code>, <code>Check distance &lt;= 1</code> and <code>Check side = call</code>. Spread and IV use percentages. Spread is relative to the midpoint.</p>
        <pre>{ruleExamples}</pre>
        <button type="button" disabled={!!busy||draft.rules.length+ruleExamples.length+1>4500||reviewRules(draft.rules).count+ruleExamples.split('\n').length>20} className="text-button"
          onClick={()=>setDraft({...draft,rules:[draft.rules,ruleExamples].filter(Boolean).join('\n')})}>Insert editable examples</button>
      </details>
      <button className="button primary" type="submit" disabled={!!busy || !draft.title.trim() || !(draft.rules.trim() || draft.levelMethod.trim())}>Save to playbook</button>
    </form>}
  </section>;
}

function LevelDraft({draft, onReviewLevels}) {
  const {clockStamp, zoneLabel} = useDisplayTime();
  const [status, setStatus] = useState('');
  return <section className="desk-ai-card desk-level-draft" aria-label="Proposed levels">
    <header><h2>Proposed {draft.symbol} levels</h2><span className="desk-ai-muted">{draft.key} · {draft.frame} · {draft.day} · {draft.provider}</span></header>
    <ul>{draft.zones.map(({type, low, high, reason, first, second}) => <li key={type + ':' + low + ':' + high}>
      <strong>{{S: 'Supply', D: 'Demand', G: 'Gap'}[type]} {low}–{high}</strong>
      <span>{reason}</span><span>Candle anchors {clockStamp(first)}{first !== second && ' / ' + clockStamp(second)} {zoneLabel}</span>
    </li>)}</ul>
    <p className="desk-ai-muted">Review these candidates before importing. Importing the draft replaces the saved row for {draft.symbol}.</p>
    <label className="desk-teach-field">Draft level sheet<textarea readOnly rows={3} value={draft.sheet} onFocus={event => event.currentTarget.select()}/></label>
    <div className="desk-ai-action">
      <button type="button" className="button secondary" onClick={async () => {
        try {await navigator.clipboard.writeText(draft.sheet); setStatus('Level sheet copied.');}
        catch {setStatus('Select the draft level sheet and copy it.');}
      }}><Copy size={16}/> Copy level sheet</button>
      <button type="button" className="button secondary" onClick={() => onReviewLevels(draft.sheet)}>Review import <ArrowRight size={16}/></button>
      {status && <span role="status" className="desk-ai-muted">{status}</span>}
    </div>
  </section>;
}

function SetupSummary({setup}){
  const {clockTime,zoneLabel}=useDisplayTime();
  const waiting=setup.stage==='waiting-retest';
  const rows=[
    ['Break '+(setup.direction==='bullish'?'above ':'below ')+setup.edge,'Closed at '+setup.close,true],
    ...setup.checks.map(({name,passed})=>[name,passed===null?'Unavailable':passed?'Aligned':'Conflict',passed]),
    ['Setup status',stageLabel(setup.stage),setup.stage==='confirmed'?true:waiting?null:false],
  ];
  return <section className="ask-summary">
    <h2>{waiting?'Break confirmed. Retest pending.':stageLabel(setup.stage)}</h2>
    <p>{setup.symbol} closed {setup.direction==='bullish'?'above':'below'} {setup.edge} on the {setup.timeframe} chart.
      {waiting&&' No later completed candle has confirmed the retest yet.'}</p>
    <small>{setup.source||'Source unavailable'} · {setup.sessionDate}{setup.through?' · Checked through '+clockTime(setup.through*1000)+' '+zoneLabel:''}</small>
    {setup.rules&&<small> · {setup.version?'Rules v'+setup.version:'Default rules'} · {setup.rules.confirm} confirmation close{setup.rules.confirm===1?'':'s'} · {setup.rules.window} bar window · EMA {setup.rules.ema?'on':'off'} · VWAP {setup.rules.vwap?'on':'off'}</small>}
    <ul>{rows.map(([name,value,passed])=>{
      const Icon=passed===true?CheckCircle:passed===null?Clock:WarningCircle;
      return <li key={name}><Icon size={20} color={passed===true?'var(--green)':'var(--amber)'} weight={passed===true?'fill':'regular'}/>{name}<span>{value}</span></li>;
    })}</ul>
  </section>;
}

function ChatReply({data, id, onReviewLevels, setupChart,openContract}) {
  const answer = data.answer;
  const drafts = answer?.drafts || (answer?.draft ? [answer.draft] : []);
  const hasCharts = !!data.reviewCharts?.length;
  const [chartTarget,showChart]=useState(null);
  const checks=data.sources.find(s=>s.id==='rule-check');
  const lead = data.topic === 'setups' ? data.sources.find(source => source.id === 'setups') : null;
  const setup = lead?.rows?.[0]?.setup;
  const {clockStamp,zoneLabel}=useDisplayTime();
  const [open, setOpen] = useState(!answer&&!setup);
  const prefix = 'desk-chat-source-' + id + '-';
  const focusSource = (sourceId,index) => {
    setOpen(true);
    requestAnimationFrame(()=>focusEvidence(prefix,sourceId,index));
  };
  return <div className="desk-chat-reply">
    <div className="desk-chat-byline"><span><Sparkle size={16}/></span><strong>DESK</strong>
      <small>{data.localOnly ? 'Private lookup' : answer ? 'OpenAI · DESK sources' : 'DESK sources'}</small></div>
    <ContractDelta delta={data.contractDelta}/>
    {data.screenshotReviewed&&<small>{data.screenshotCount===2?'Two screenshots reviewed · images discarded':'Screenshot reviewed · image not saved'}</small>}
    {answer && <p className="desk-ai-model-text">{answer.text}</p>}
    <AnswerAudit data={data} focusSource={focusSource} showChart={showChart}/>
    {data.aiError && <p className="desk-ai-warning">{data.aiError}</p>}
    {checks&&<PlaybookReview report={checks} focusSource={focusSource}/>}
    {setup&&<SetupSummary setup={setup}/>}
    {!answer && !setup && lead?.message && <p>{lead.message}</p>}
    {!answer && ['briefing', 'general'].includes(data.topic) && <p>{data.session.schedule}</p>}
    {!answer && data.topic === 'level-draft' && <p>Use OpenAI for this message to draft zones from the completed chart candles below. Select a lesson to apply its level method.</p>}
    {!answer && data.topic === 'symbol-review' && data.aiAvailable && !data.aiError && <p>Enable Use OpenAI for a written review and level drafts. The chart, quote and fundamental sources are below.</p>}
    {hasCharts && <DeskReview target={chartTarget} data={data} drafts={drafts} onReviewLevels={onReviewLevels} focusSource={focusSource}/>}
    {drafts.filter(draft=>!data.reviewCharts?.some(chart=>chart.key===draft.key && chart.frame===draft.frame))
      .map(draft=><LevelDraft key={draft.key+'|'+draft.frame} draft={draft} onReviewLevels={onReviewLevels}/>)}
    {!!answer?.sourceIds.length && <div className="desk-ai-citations" aria-label="Cited sources">
      {data.sources.filter(source => answer.sourceIds.includes(source.id)).map(source => <button key={source.id} type="button" className="button secondary" onClick={() => focusSource(source.id)}>{source.title}</button>)}
    </div>}
    {!!data.sources.length && <div className="ask-evidence">
      {setup&&setupChart(setup)}
      <SourceChecks data={data} openContract={openContract} showChart={showChart}/>
      <details className="desk-chat-evidence" open={open} onToggle={event => setOpen(event.currentTarget.open)}>
        <summary>Sources ({data.sources.length}) {data.generatedAt&&<span> · {clockStamp(data.generatedAt)} {zoneLabel}</span>}</summary>
        <SourceCards sources={data.sources} prefix={prefix} charts={data.reviewCharts} showChart={showChart}/>
      </details>
    </div>}
  </div>;
}

function useDeskResource(path, label) {
  const [data, setData] = useState(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    const {signal} = controller;
    request(path, null, signal).then(result => {
      if (signal.aborted) return;
      const valid = path === 'lessons'
        ? Array.isArray(result?.lessons) && result.lessons.every(item => item?.id && typeof item.title === 'string')
        : typeof result?.aiAvailable === 'boolean';
      if (!valid) throw Error('Incomplete DESK response');
      setData(result);
    }).catch(() => {if (!signal.aborted) setFailed(true);});
    return () => controller.abort();
  }, [path, attempt]);
  const notice = failed ? <p role="alert" className="desk-ai-warning">
    Couldn’t load {label}. <button className="text-button" type="button" onClick={() => {
      setFailed(false);
      setAttempt(n => n + 1);
    }}>Retry {label}</button>
  </p> : !data && <p role="status" className="desk-ai-muted">Loading {label}…</p>;
  return {data, setData, notice};
}

export function AskDeskPage({openContract,context,alertsRequested,sheet,pins,visible=true,floating,selectedLeg,contractDraft,newsDraft,chartView, onReviewLevels, setupAlerts,setupInterval,historyHost,openClock,setupChart}) {
  const changes=useChanges(sheet,pins,visible);
  const [image,setImage]=useState(null);
  const [attachment,attach]=useState(contractDraft?.comparison||contractDraft?.flowQuestion?null:contractDraft);
  const [comparison,compare]=useState(contractDraft?.comparison);
  const [initial]=useState(chartView);
  const [view,changeView]=useState(()=>contractDraft?{key:contractDraft.listing||contractDraft.symbol,frame:contractDraft.frame}:({key:chartView?.key||'QQQ',frame:setupInterval==='source'?chartView?.frame||'2m':setupInterval||'2m'}));
  const [tab,selectTab]=useState('Chats');
  useEffect(()=>{if(alertsRequested)selectTab('Setup alerts');},[alertsRequested]);
  const [sessionText,setSessionText]=useState('');
  const session=tab==='Session';
  const [library,showLibrary]=useState(null),[style,setStyle]=useState('concise');
  const basket=useComparisonFollow(comparison,visible&&tab==='Chats');
  const following=useContractFollow(attachment,visible&&tab==='Chats');
  const teaching=tab==='Playbook';
  const {zoneLabel,clockTime,settings}=useDisplayTime();
  const {now,label,state}=useMarketClock(60000);
  const date=new Intl.DateTimeFormat('en-GB',{timeZone:settings.timeZone,weekday:'long',day:'numeric',month:'long',year:'numeric'}).format(now);
  function switchTab(next){
    selectTab(next);
    setShowChats(false);
    setImage(null);
  }
  const status = useDeskResource('status', 'OpenAI availability');
  const capabilities = status.data || {aiAvailable: false, videoAvailable: false};
  const [chats, setChats] = useState([]);
  const [chat, setChat] = useState(null);
  const playbook = useDeskResource('lessons', 'saved lessons');
  const lessons = playbook.data?.lessons || [];
  const [selected, setSelected] = useState('');
  const [question, setQuestion] = useState(()=>contractDraft?.flowQuestion?contractDraft.flowQuestion.slice(0,600):newsDraft?('Review this news headline using available market data. Separate observations from possible explanations. Headline from '+newsDraft.publisher+' ('+(newsDraft.publishedAt||'time unknown')+'): “'+newsDraft.title+'”').slice(0,600):contractDraft?.comparison?'Compare these contracts for spread, sensitivity to the underlying, time decay and risk. Explain trade-offs and missing data.':contractDraft?'Review '+contractSource(contractDraft).title+' against the '+contractDraft.symbol+' break and retest setup and my current chart on '+contractDraft.frame+'. What is missing?':'');
  const [pending, setPending] = useState('');
  const [useAi, setUseAi] = useState(false);
  const [showChats, setShowChats] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const active = useRef(null);
  const input = useRef(null);
  const thread = useRef(null);
  const jumpTo=useRef(null);
  const draftName=context?'floating.'+context.topic:floating?'floating':'conversation';
  const [storageIssue,warnStorage]=useState(false);
  const initialized=useRef(false);
  useEffect(()=>{
    if(!initialized.current||loading||pending)return;
    const draft=question||sessionText?{chatId:chat?.id||null,question,sessionText,view,selected,attachment,comparison,session}:null;
    void saveSession(draftName,draft).then(result=>{if(result===false&&draft)warnStorage(true);});
  },[loading,pending,question,sessionText,chat?.id,view,selected,attachment,comparison,session]);

  useEffect(() => {
    const controller = new AbortController(), signal = controller.signal;
    request('chats', null, signal).then(async ({chats: list}) => {
      setChats(list);
      const draft=contractDraft||newsDraft?null:await readSession(draftName);
      if(signal.aborted)return;
      const resume=draft&&(!draft.chatId||list.some(c=>c.id===draft.chatId&&!c.archived));
      const latestChat=resume?list.find(c=>c.id===draft.chatId):context?null:list.find(c=>!c.archived);
      if (!contractDraft && !newsDraft && latestChat) {
        const {chat: latest} = await request('chat?id=' + encodeURIComponent(latestChat.id), null, signal);
        restoreContract(latest);
        setChat(latest);
        setSelected(latest.turns.at(-1)?.lessonId || '');
      }
      if(resume&&!signal.aborted){
        setQuestion(draft.question);
        setSessionText(draft.sessionText);
        setSelected(draft.selected);
        changeView(draft.view);
        attach(draft.attachment);
        compare(draft.comparison);
        if(draft.session&&!alertsRequested)selectTab('Session');
      }
      initialized.current=true;
    }).catch(err => {if (!signal.aborted) setError(err.message);})
      .finally(() => {if (!signal.aborted) setLoading(false);});
    return () => {controller.abort(); active.current?.abort();};
  }, []);

  useEffect(() => {
    const log=thread.current;
    if(log){
      const turns=log.querySelectorAll('.desk-chat-turn');
      const target=turns[jumpTo.current];
      jumpTo.current=null;
      if(target){
        const sources=target.querySelector('.desk-chat-evidence');
        if(sources)sources.open=true;
        target.scrollIntoView({block:'start'});
        target.focus({preventScroll:true});
      }else log.scrollTop=turns.length>1?turns[turns.length-1].offsetTop:0;
    }
  }, [pending,chat,tab]);

  function useLesson(lesson) {
    setSelected(lesson.id);
    switchTab('Chats');
    requestAnimationFrame(() => input.current?.focus());
  }

  async function chatAction(job) {
    if (active.current) return;
    const controller = new AbortController();
    active.current = controller;
    setError('');
    try {await job(controller.signal);}
    catch (err) {if (!controller.signal.aborted) setError(err.message);}
    finally {
      active.current = null;
      if (!controller.signal.aborted) {setPending(''); setLoading(false);}
    }
  }

  function restoreContract(item){
    void changes.restore(item.id);
    compare(item.turns.at(-1)?.data.trackedComparison||null);
    const snapshot=item.turns.at(-1)?.data.trackedContract;
    attach(snapshot||null);
    if(snapshot)changeView({key:snapshot.listing||snapshot.symbol,frame:snapshot.frame});
  }

  function openChat(id,index) {
    if (pending || loading) return;
    setLoading(true);
    void chatAction(async signal => {
      const {chat: next} = await request('chat?id=' + encodeURIComponent(id), null, signal);
      switchTab('Chats');
      jumpTo.current=index;
      restoreContract(next);
      setChat(next);
      setQuestion('');
      setSelected(next.turns.at(-1)?.lessonId || '');
      setUseAi(false);
    });
  }

  function newChat() {
    compare(null);
    switchTab('Chats');
    attach(null);
    setChat(null);
    setQuestion('');
    setSelected('');
    setUseAi(false);
    setError('');
    requestAnimationFrame(()=>input.current?.focus());
  }

  const lessonBlocked = !!selected && !lessons.some(lesson => lesson.id === selected);
  const imageBlocked=image&&(!image.share||!useAi||!capabilities.aiAvailable||!!image.reference&&!image.reference.share);
  async function ask(event) {
    event.preventDefault();
    const prompt = (session?sessionText:question).trim();
    if (!prompt || active.current || loading || imageBlocked || lessonBlocked) return;
    if(session){
      switchTab('Chats');
      setChat(null);
      setSessionText('');
    }
    const snapshot=changes.read();
    setPending(prompt);
    setQuestion('');
    await chatAction(async signal => {
      try {
        const lessonId = selected || null;
        const prior=chat?.turns.at(-1)?.data.trackedContract;
        const follow=!session&&attachment?.key&&prior?.key===attachment.key;
        const current=follow?following.read():attachment;
        const {chat: next,chats:updated} = await request('ask', {chatId: session?null:chat?.id || null, question: prompt, style, ...(image&&{screenshot:image.url,shareImage:image.share,...(image.reference&&{comparisonImage:image.reference.url,shareComparisonImage:image.reference.share})}), comparison:session?undefined:basket.read()||undefined,contract:session?undefined:current||undefined,missingContract:follow&&!current?attachment.key:undefined, ai: capabilities.aiAvailable && useAi, lessonId, chartView:view}, signal);
        setImage(null);
        changes.remember(next.id,snapshot);
        compare(next.turns.at(-1)?.data.trackedComparison||null);
        attach(next.turns.at(-1)?.data.trackedContract||null);
        setChat(next);
        setChats(items => updated||[next, ...items.filter(item => item.id !== next.id)].map(({id, title, updatedAt}) => ({id, title, updatedAt})));
      } catch (err) {
        if (!signal.aborted) setQuestion(current => current || prompt);
        throw err;
      } finally { if (!signal.aborted) input.current?.focus(); }
    });
  }

  const busy=loading||!!pending;
  const text=session?sessionText:question;
  function fill(value){
    if(session)setSessionText(value);else setQuestion(value);
    input.current?.focus();
  }
  const composer=<form className={session?'ask-box':'desk-ai-composer desk-ai-card desk-chat-composer'} onSubmit={ask}>
    {!session&&comparison&&<details className="ask-contract">
      <summary>Compare {comparison.length} contracts · {clockTime(comparison[0].at,true)} {zoneLabel}</summary>
      <p>{basket.fresh} refreshed · Remaining readings are snapshots at capture only.</p>
      {comparisonSource(basket.readings).rows.map(r=><p key={r.title}>{r.title} · {r.detail}</p>)}
      <button type="button" className="text-button" onClick={()=>compare(null)}>Remove comparison</button>
    </details>}
    {!session&&newsDraft&&question.includes(newsDraft.title.slice(0,35))&&<a className="text-button" href={newsDraft.url} target="_blank" rel="noopener noreferrer">Original headline · {newsDraft.publisher}</a>}
    {!session&&attachment&&<details className="ask-contract">
      <summary>{contractSource(attachment).title} · Snapshot · {clockTime(attachment.at,true)} {zoneLabel} · Follow-up {following.status}</summary>
      {contractSource(attachment).rows.map(r=><p key={r.title}>{r.title} · {r.detail}</p>)}
      <button type="button" className="text-button" onClick={()=>attach(null)}>Remove snapshot</button>
    </details>}
    {storageIssue&&<small className="amber">Draft recovery unavailable in this browser.</small>}
    <label className="sr-only" htmlFor="desk-question">Message Ask DESK</label>
    {session&&<Sparkle className="ask-spark" aria-hidden="true"/>}
    <textarea readOnly={loading} id="desk-question" ref={input} rows={2} maxLength={600} value={text} onChange={e=>session?setSessionText(e.target.value):setQuestion(e.target.value)}
      onKeyDown={e=>{if(e.key==='Enter'&&!e.shiftKey&&!e.nativeEvent.isComposing){e.preventDefault();e.currentTarget.form.requestSubmit();}}}
      placeholder={session?'Ask about '+view.key.split(':').at(-1)+' or your playbook…':chat?'Ask a follow-up…':'Enter a ticker like TSLA, or ask a question…'} required/>
    <div className="ask-actions">
      <ChartPicker extra={context&&!session?<button type="button" className="text-button" disabled={busy||!!image||!!text.trim()} onClick={()=>{
        setUseAi(false);attach(null);compare(null);changeView(chartView);fill(context.question);
      }}>Ask about {context.title.split(' · ')[0]}</button>:floating&&!session&&<button type="button" className="text-button" disabled={!selectedLeg||busy} onClick={()=>{
        const snapshot=selectedLeg();
        compare(null);
        attach(snapshot);
        changeView({key:snapshot.listing||snapshot.symbol,frame:snapshot.frame});
        if(!text.trim())fill('Review '+contractSource(snapshot).title+' with my current chart and break and retest setup.');
      }}>{attachment?'Update snapshot':'Attach selected contract'}</button>} view={view} change={next=>{if(next.key!==view.key)attach(null);changeView(next);}} initial={contractDraft?{key:contractDraft.listing||contractDraft.symbol}:floating?initial:chartView}/>
      <button aria-label="Ask" className="button primary" type="submit" disabled={!text.trim() || busy || !!imageBlocked || lessonBlocked}><ArrowRight/>{session&&'Ask'}</button>
    </div>
    <div className="desk-chat-options">
      <button type="button" className="text-button" disabled={busy} onClick={()=>showLibrary({})}>Library</button>
      {library&&<DeskLibrary request={request} chat={!session&&chat} initial={library.entry} fill={fill} close={()=>showLibrary(null)}/>}
      {useAi&&<select aria-label="Answer style" value={style} onChange={e=>setStyle(e.target.value)}>
        {['concise','detailed','technical','beginner-friendly'].map(v=><option key={v}>{v}</option>)}
      </select>}
      {!session&&<Changes changes={changes} id={chat?.id}/>}
      {!session&&<button type="button" className="text-button" disabled={busy||!!image} onClick={()=>{
        setUseAi(false);
        compare(null);
        attach(null);
        fill('Coach me on today’s entries and repeated mistakes compared with my last 30 days.');
      }}>Personal coach</button>}
      {!session&&<span>{useAi&&capabilities.aiAvailable?'OpenAI · DESK sources':'DESK source mode'}</span>}
      <DeskVoice key={chat?.id||'new'} input={input} disabled={busy||!visible} available={capabilities.aiAvailable} fill={fill} text={text} request={request}/>
      {capabilities.aiAvailable&&!session&&<DeskScreenshot value={image} set={setImage} disabled={busy}/>}
      {capabilities.aiAvailable&&<label className="desk-ai-checkbox"><input type="checkbox" checked={useAi} onChange={e=>setUseAi(e.target.checked)}/>
        <Sparkle size={15}/> Use OpenAI</label>}
      {!!lessons.length&&<label className="desk-chat-lesson">Apply lesson <select value={selected} onChange={e=>setSelected(e.target.value)}>
        <option value="">Auto for reviews and levels</option>{lessons.map(l=><option key={l.id} value={l.id}>{l.title}</option>)}
      </select></label>}
    </div>
    {status.notice}
    {playbook.notice}
    {lessonBlocked && <p role="status" className="desk-ai-warning">
      Selected lesson unavailable. <button type="button" className="text-button" onClick={() => setSelected('')}>Switch to automatic selection</button>
    </p>}
    {useAi&&capabilities.aiAvailable&&<p className="desk-ai-muted">Shares your message, any attached contract snapshots, relevant chart and company data, the lesson used for the review, and up to ten recent or relevant messages previously shared with OpenAI in this chat. Strategy history, journal, holdings, plans, drawings and transfers use private lookup.</p>}
  </form>;
  function removeChat(item) {
    if (busy || !window.confirm('Delete this conversation?')) return;
    setLoading(true);
    void chatAction(async signal => {
      const {chats: next} = await request('chat?id=' + encodeURIComponent(item.id), null, signal, 'DELETE');
      setChats(next);
      if (item.id === chat?.id) newChat();
    });
  }
  const recentChats=chats.filter(c=>!c.archived).sort((a,b)=>Number(!!b.pinned)-Number(!!a.pinned));
  const recent=<aside className="desk-chat-history" aria-label="Chat history">
    <h2>Recent chats<ChatManager removeChat={removeChat} lookup={request} chats={chats} busy={busy} openChat={openChat} update={async params=>{
      setLoading(true);
      try{
        const result=await request('chat',params);
        setChats(result.chats);
        if(params.action==='archive'&&params.value&&params.id===chat?.id)newChat();
      }finally{setLoading(false);}
    }}/><button type="button" aria-label="Start a new chat" onClick={newChat} disabled={busy}><Plus/></button></h2>
    <div className="desk-chat-list" data-expanded="true">
      {!recentChats.length && !loading && <p className="desk-ai-muted">Your conversations will appear here.</p>}
      {recentChats.map(item => <div key={item.id} className="desk-chat-history-row">
        <button type="button" disabled={loading || !!pending} aria-current={item.id === chat?.id ? 'true' : undefined} title={item.title} onClick={() => openChat(item.id)}><ChatCircle weight={item.pinned?'fill':'regular'}/><span>{item.pinned?'Pinned · ':''}{item.title}</span></button>
        <button type="button" disabled={loading || !!pending} aria-label={'Delete chat ' + item.title} onClick={() => removeChat(item)}><Trash size={15}/></button>
      </div>)}
    </div>
  </aside>;
  return <div className="desk-ai-page ask-desk">
    <header className="ask-head">
      <h1>Ask DESK</h1><MetricHelp topic="Ask DESK"/>
      <button className="ask-time" onClick={openClock} title={label}><Circle size={9} weight="fill" className={'session-'+state}/>{clockTime(now)} {zoneLabel}</button>
      {!historyHost&&<button aria-label="Recent chats" title="Recent chats" aria-expanded={showChats} onClick={()=>setShowChats(!showChats)}><ChatCircle/></button>}
      {tab!=='Chats'&&<button aria-label="Chats" title="Back to conversation" onClick={()=>switchTab('Chats')}><ChatCircleText/></button>}
      {[[Checks,'Session'],[BookOpen,'Playbook'],[Bell,'Setup alerts']].map(([Icon,name])=>
        <button key={name} aria-label={name} title={name} aria-pressed={tab===name} onClick={()=>switchTab(tab===name?'Chats':name)}>
          <Icon/>{name==='Setup alerts'&&setupAlerts.feed?.unread>0&&<sup>{setupAlerts.feed.unread}</sup>}
        </button>)}
      <button className="ask-new" aria-label="New chat" title="New chat" disabled={busy} onClick={newChat}><Plus/><span>New chat</span></button>
    </header>
    {historyHost?createPortal(recent,historyHost):showChats&&recent}
    {session?<div className="ask-session">
      <div className="ask-work">
        <div className="ask-date">{date}</div>
        <h2>Review your setup</h2>
        <SessionDigest request={request}/>
        {composer}
        {error&&<p role="alert" className="desk-ai-warning">{error}</p>}
        <QuickReviews view={view} fill={fill}/>
      </div>
      <SessionContext key={view.key} view={view} lesson={lessons.find(l=>l.id===selected)} setupInterval={setupInterval} playbook={()=>switchTab('Playbook')}/>
    </div>:tab==='Setup alerts'?<div className="desk-ai-content"><DeskSetupAlerts alerts={setupAlerts}/>
       <a className="text-button" href="#markets/session">Daily briefing</a></div>:
    <div className="desk-chat-layout">
      {teaching ? <TeachDesk lessonNotice={playbook.notice} capabilityNotice={status.notice} lessons={lessons} capabilities={capabilities} onLessons={next => {
        playbook.setData({lessons: next}); if (selected && !next.some(item => item.id === selected)) setSelected('');
      }} onUse={useLesson} onClose={() => {switchTab('Chats'); requestAnimationFrame(() => input.current?.focus());}}/> :
        <>
          <div className="desk-chat-main">
            <div className="desk-chat-thread" ref={thread} role="log" aria-label="Conversation">
              <div className="ask-date"><span>{label}</span>{date}</div>
              {!loading && !chat?.turns.length && !pending && <div className="desk-chat-welcome">
                <div className="desk-chat-welcome-icon"><ChatCircleText size={28}/></div>
                <h2>What are we looking at today?</h2>
                <div className="desk-ai-suggestions" aria-label="Example questions">
                  {[...suggestions,'Compare SPY and QQQ strategy performance','Coach me on my mistakes','Show my paper trades'].map(prompt => <button type="button" key={prompt} onClick={() => {setQuestion(prompt); input.current?.focus();}}>{prompt}</button>)}
                </div>
              </div>}
              {chat?.turns.map(({question: prompt, data}, index) => <article tabIndex={-1} className="desk-chat-turn" key={chat.id + '-' + index}>
                <p className="desk-chat-user">{prompt}</p>
                <ChatReply openContract={openContract} setupChart={setupChart} data={data} id={chat.id + '-' + index} onReviewLevels={onReviewLevels}/>
                <button className="text-button" onClick={()=>showLibrary({entry:{kind:'Conclusion',title:prompt.slice(0,100),
                  text:(data.answer?.text||data.sources.map(s=>[s.title,s.message,s.rows[0]?.detail].filter(Boolean).join(' · ')).join('\n')||prompt).slice(0,6000)}})}>Pin conclusion</button>
                {index===chat.turns.length-1&&data.trackedContract?.key&&attachment?.key===data.trackedContract.key&&
                  <div className="at-actions"><CreateContractPlan leg={attachment} read={following.read} question={prompt} discussion={{id:chat.id,index}}/><FollowTrade item={attachment}/></div>}
              </article>)}
              {pending && <div className="desk-chat-turn"><p className="desk-chat-user">{pending}</p>
                <p role="status" className="desk-ai-muted desk-chat-pending"><Sparkle size={17}/> DESK is checking your sources…</p></div>}
            </div>
            {loading && <p role="status" className="desk-ai-muted">Loading conversations…</p>}
            {error && <p role="alert" className="desk-ai-warning">{error}</p>}
            {composer}
          </div>
        </>}
    </div>}
  </div>;
}
