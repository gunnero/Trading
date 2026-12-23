import {useState} from 'react';
import {Question} from '@phosphor-icons/react';
import {Modal} from './DeskModal';

const journal=[
  ['Plans and fills','Saved plans describe your intended setup. Open the broker tab to review recorded executions.'],
  ['Results','Check the account, date range and fee coverage before comparing totals. Open trades can still have unrecorded exits.']
];
const topics={
  Overview:[
    ['Timeframes','The chart interval changes the candles you see. The setup interval controls retest checks. Each imported zone keeps its own source interval.'],
    ['Confirmed retest','A closed candle must break the full zone. A later candle must revisit it and close on the breakout side. Check the scan details for indicator and timing rules.']
  ],
  'Options Chain':[
    ['ATM and DTE','ATM marks the strike closest to the underlying last price. DTE counts calendar days in New York to expiration.'],
    ['Spread and width','Spread is the ask minus the bid. Width shows that difference as a percentage of the midpoint.'],
    ['Volume and OI','Volume counts contracts traded. Open interest counts outstanding contracts at the reported observation. Volume above OI alone does not identify individual trades or their direction.'],
    ['IV and delta','IV is model implied volatility. Delta is a local estimate of premium sensitivity to a change in the underlying. Select a contract to review the quote source and time.']
  ],
  'Ask DESK':[
    ['Conversation context','Check the selected symbol and interval before asking about a setup. A contract attached from the chain identifies the exact strike, side and expiration.'],
    ['Playbook','Open Playbook to review your saved lessons. Check the source and timestamp in answers before using the numbers.']
  ],
  Markets:[
    ['Coverage','Each instrument shows its own source and update time. Indices, futures and daily yields can have different delays.'],
    ['Breadth','Watchlist breadth describes only the covered listings. Exchange readings use separate observations. Missing data is excluded from the count.'],
    ['Comparisons','Compare instruments over shared dates. A gap means a reading was unavailable for that interval.']
  ],
  Watchlist:[
    ['Listings','A symbol and exchange identify a listing. Open a row for details. Use as Custom changes the instrument on Overview.'],
    ['Level distance','The desk compares eligible quotes with the matching session’s sheet. Missing data can pause a comparison.']
  ],
  'Economic Calendar':[
    ['Impact','Use the impact labels to filter the schedule. The publisher assigns impact. It does not predict price direction.'],
    ['Timing','Filters use U.S. release dates. Timed events use your display zone. Tentative and all-day entries retain the published date.']
  ],
  News:[
    ['Headlines','Choose a market or ticker feed. Select a headline to open the original publisher. Availability and images vary by source.'],
    ['Timestamps','Article publication and feed refresh are separate times. Cached results may omit recent stories.']
  ],
  'Portfolio Manager':[
    ['Account snapshots','Check the source, currency and observation date for each account. Refresh supported connections to update a snapshot.'],
    ['Privacy','Use Hide both to mask names and balances. Portfolio holdings are excluded from desk search while privacy controls are on.']
  ],
  'Saved plans':journal,Reports:journal,'Other imported trades':journal,'Session review':journal,
  Workspace:[
    ['Display settings','Profiles save your menu, spacing and Overview panels in this browser. They do not include account records.'],
    ['Diagnostics','Workspace health shows service readings. The diagnostics download contains troubleshooting metrics and cannot restore your workspace.']
  ]
};

export function MetricHelp({topic}){
  const [open,set]=useState(false);
  if(typeof topic!=='string')return null;
  const rows=topics[topic]||(/journal$/i.test(topic)?journal:null);
  if(!Array.isArray(rows))return null;
  const label=topic+' help';
  return <>
    <button type="button" aria-label={label} title={label} className="metric-help" aria-haspopup="dialog"
      onClick={()=>set(true)}><Question size={19} aria-hidden="true"/></button>
    {open&&<Modal title={label} onClose={()=>set(false)}>
      <dl className="metric-help-list">{rows.map(([term,body])=><div key={term}><dt>{term}</dt><dd>{body}</dd></div>)}</dl>
    </Modal>}
  </>;
}
