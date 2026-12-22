import {useState} from 'react';
import {volumeProfile} from './data/volume-profile.mjs';
import {formatPrice} from './data/market';

export function VolumeProfile({data,visible,sessionStart}){
  const [mode,choose]=useState('visible');
  const bars=mode==='visible'?visible:data.filter(row=>row.date===data.at(-1).date);
  const profile=mode==='session'&&bars[0]?.timestamp!==sessionStart?null:volumeProfile(bars);
  return <details className="cross-market">
    <summary>Volume profile · Candle estimate</summary>
    <div className="desk-spacing">
      <button type="button" className="button" aria-pressed={mode==='visible'} onClick={()=>choose('visible')}>Visible candles</button>
      <button type="button" className="button" aria-pressed={mode==='session'} onClick={()=>choose('session')}>Latest session</button>
    </div>
    <p>Each loaded candle’s volume is assigned to its average high, low and close. This estimates where activity occurred. Actual trades can span multiple prices. Missing bars are excluded.</p>
    {profile?<><strong>{profile.total.toLocaleString('en-US')} shares · {bars.length} bars · {bars.at(-1).date}</strong>
      <ol className="volume-bins" aria-label="Estimated volume by price">
        {profile.bins.map((bin,i)=><li key={i}>
          <span>{formatPrice(bin.low)} – {formatPrice(bin.high)}</span>
          <span aria-hidden="true" style={{width:(100*bin.volume/profile.peak)+'%'}}/>
          <b>{bin.volume.toLocaleString('en-US')}</b>
        </li>)}
      </ol></>:<p>Full volume readings or the session open are missing.</p>}
  </details>;
}
