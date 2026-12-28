import {muted} from './AlertDelivery';
import {useEffect,useRef,useState} from 'react';
import {SpeakerHigh,SpeakerSlash,X} from '@phosphor-icons/react';
import {readView,writeView} from './useDeskView';

const soundKey='trading-desk.disconnect-sound.v1';
let audio;
function unlock(){
  if(!window.AudioContext)return;
  try{
    audio??=new AudioContext();
    if(audio.state!=='running')audio.resume().catch(()=>{});
  }catch{/* Visual alerts remain available. */}
}
function chime(){
  if(muted()||document.hidden||audio?.state!=='running')return;
  const voice=audio.createOscillator(),gain=audio.createGain(),start=audio.currentTime;
  voice.frequency.setValueAtTime(660,start);
  voice.frequency.setValueAtTime(440,start+.14);
  gain.gain.setValueAtTime(.04,start);
  gain.gain.exponentialRampToValueAtTime(.0001,start+.48);
  voice.connect(gain).connect(audio.destination);
  voice.start(start);voice.stop(start+.5);
}

export function WarningSound(){
  const [on,setOn]=useState(()=>readView(soundKey)===true);
  return <button type="button" className="text-button feed-sound" aria-pressed={on} aria-label={'IBKR disconnect sound · '+(on?'On':'Off')}
    title="Play a chime when the live IBKR feed stops" onClick={()=>{
      if(!on)unlock();
      writeView(soundKey,!on);setOn(!on);
    }}>
    {on?<SpeakerHigh size={16}/>:<SpeakerSlash size={16}/>} Disconnect sound · {on?'On':'Off'}
  </button>;
}

// A single warning per interruption, after a live reading. A short reconnect,
// a new selection and ordinary market close should not set off a chime.
export function FeedWarning({live,loss,source,checking}){
  const armed=useRef(false),[shown,setShown]=useState(false);
  useEffect(()=>{
    const prepare=()=>{if(readView(soundKey)===true)unlock();};
    window.addEventListener('pointerdown',prepare,{once:true});
    window.addEventListener('keydown',prepare,{once:true});
    return ()=>{
      window.removeEventListener('pointerdown',prepare);
      window.removeEventListener('keydown',prepare);
    };
  },[]);
  const interrupted=!!loss&&!live;
  useEffect(()=>{
    if(checking)return;
    if(!interrupted){
      armed.current=live;
      setShown(false);
      return;
    }
    if(!armed.current)return;
    const timer=setTimeout(()=>{
      armed.current=false;
      setShown(true);
      if(readView(soundKey)===true)chime();
    },5000);
    return ()=>clearTimeout(timer);
  },[live,interrupted,checking]);
  if(!shown||!interrupted)return null;
  return <aside className="feed-warning" role="alert">
    <div><strong>IBKR {source} · {loss}</strong><p>Live quotes stopped. Check TWS and the feed status.</p></div>
    <button aria-label="Dismiss IBKR warning" onClick={()=>setShown(false)}><X size={18}/></button>
  </aside>;
}
