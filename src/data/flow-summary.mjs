import {lead} from './flow-review.mjs';
import {divergence} from './flow-tape.mjs';

const count=n=>n.toLocaleString('en-US');
const strikes=n=>n===1?'1 matched strike':n+' matched strikes';
function share(volume,measure){
  const {calls,puts}=volume;
  if(!calls&&!puts)return 'No '+measure+' was reported';
  if(calls===puts)return 'Calls and puts split '+measure+' evenly';
  const percent=100*Math.max(calls,puts)/(calls+puts);
  const amount=percent===100&&Math.min(calls,puts)===0?'100%':
    percent>=99.95?'over 99.9%':percent<50.05?'just over 50%':percent.toFixed(1)+'%';
  return lead(volume)+' accounted for '+amount+' of '+measure;
}

// Both sides must come from the same interval intersection. Never use the
// full session split to explain a move across a smaller set of contracts.
export function flowSummary(frame,{delta,speed},minutes,symbol){
  if(!frame)return {headline:'Flow paused. Waiting for a live chain.'};
  if(!frame.volume)return {headline:'Waiting for fresh volume on both sides of a strike.'};
  const session=share(frame.volume,'session volume')+'.';
  if(!delta||delta.at!==frame.at||delta.minutes!==minutes){
    return {headline:session,interval:'Keep this view open for a continuous '+minutes+'m comparison.'};
  }
  const {move,calls,puts,after}=delta;
  const price=!Number.isFinite(move)?'Price change unavailable':move===0?symbol+' was flat':
    symbol+(move<0?' fell ':' rose ')+(Math.abs(move)<.01?'<0.01':Math.abs(move).toFixed(2))+'%';
  const added=share(delta,'added volume');
  const contrast=divergence(delta);
  const headline=price+' · '+minutes+'m. '+added+'.';
  let interval=count(calls)+' calls and '+count(puts)+' puts added across '+strikes(delta.count)+'.';
  if(contrast?.session&&!contrast.added){
    interval+=' '+lead(after)+' led the session on those strikes, but did not lead in this interval.';
  }else if(contrast?.added){
    interval+=' '+lead(delta)+' led during the '+(move<0?'decline':'rise')+'. Volume alone cannot explain the move.';
  }else if(calls!==puts&&after.calls!==after.puts&&lead(delta)!==lead(after)){
    interval+=' The session leader on those strikes was '+lead(after).toLowerCase()+'.';
  }
  if(speed&&Number.isFinite(speed.calls+speed.puts)){
    const diff=speed.calls+speed.puts;
    interval+=' Combined volume per minute '+(diff===0?'held steady':diff>0?'rose':'fell')+' versus the preceding interval.';
  }
  return {session,headline,interval};
}

export function scopeNote(frame,broad,stock){
  if(!frame?.volume||!broad)return null;
  const times=frame.volumePairs.flatMap(({C,P})=>[C.leg.volumeAt,P.leg.volumeAt]);
  times.push(stock?.callVolumeAt,stock?.putVolumeAt);
  if(!times.every(Number.isFinite)||Math.max(...times)-Math.min(...times)>10000)return null;
  return share(broad,'ticker volume across expirations')+'.';
}

export function sampleNote(tape){
  if(!tape)return null;
  const ask=tape.C.ask[0]+tape.P.ask[0],bid=tape.C.bid[0]+tape.P.bid[0];
  const unknown=tape.C.unknown[0]+tape.P.unknown[0];
  return 'Sampled contracts on '+strikes(tape.count)+' · '+count(ask)+' at ask, '+count(bid)+' at bid, '+count(unknown)+' unclassified.'+(tape.clipped?' Sample truncated.':'');
}
