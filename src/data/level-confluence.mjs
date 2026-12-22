import {parseLevels} from './market.js';
import {timeframeOverlaps} from './level-history.mjs';

function sameInstrument(a,b,day){
  return b?.symbol===a.symbol&&a.futures===b.futures&&b.sourceDate===day&&a.sourceDate===day;
}

// Multiple imports on the same day are corrections. Offer only the most
// recent per alternate timeframe for deliberate inclusion as a reference.
export function archivedFrames(item,day,archive){
  const frames=new Map();
  if(archive?.day===day)for(const row of archive.versions||[]){
    try{
      const sheet=parseLevels(row.levelText,row.levelSourceDates),other=sheet.instruments[item.symbol];
      if(sheet.date===day&&sameInstrument(item,other,day)&&other.timeframe!==item.timeframe&&!frames.has(other.timeframe))
        frames.set(other.timeframe,{...other,saved:row.saved});
    }catch{/* Invalid archived rows are not eligible. */}
  }
  return [...frames.values()];
}

export function currentOverlaps(item,day,text,chosen=[]){
  if(item.sourceDate!==day)throw Error('Carried levels need a same-day update before comparison.');
  const frames=[item,...chosen];
  if(text.trim()){
    const [header,...lines]=text.trim().split(/\r?\n/).map(s=>s.trim()).filter(Boolean);
    if(text.length>12000||lines.length>6||!lines.length)throw Error('Enter the dated header and one row per alternate timeframe, up to six rows.');
    for(const line of lines){
      const sheet=parseLevels([header,line].join('\n'));
      if(sheet.date!==day)throw Error('Use the displayed session date.');
      frames.push(Object.values(sheet.instruments)[0]);
    }
  }
  const used=new Set(),matches=[];
  for(const [i,frame] of frames.entries()){
    if(!sameInstrument(item,frame,day))throw Error('Match the symbol, session date and instrument type.');
    if(used.has(frame.timeframe))throw Error('Only one source per timeframe. '+frame.timeframe+' already selected.');
    if(frame.zones.length>64)throw Error('Compare up to 64 zones per timeframe.');
    used.add(frame.timeframe);
    for(const first of frames.slice(0,i)){
      for(const overlap of timeframeOverlaps(first,frame))
        matches.push({...overlap,first:first.timeframe,second:frame.timeframe});
    }
  }
  return matches.sort((a,b)=>b.high-a.high);
}
