import {useEffect,useRef,useState} from 'react';

// Only a file chosen by the owner reaches this function. Decode locally to
// mono PCM so tags, the original filename and video frames stay on the device.
async function clipSamples(file){
  if(!file?.type.startsWith('audio/')||file.size>5*1024*1024)throw Error('Select an audio file under 5 MB.');
  const decoder=new OfflineAudioContext(1,1,16000);
  const decoded=await decoder.decodeAudioData(await file.arrayBuffer()).catch(()=>null);
  if(!decoded||decoded.sampleRate!==16000||decoded.duration>60||decoded.duration<.1)throw Error('Choose a supported audio clip up to one minute long.');
  const raw=new DataView(new ArrayBuffer(decoded.length*2));
  const channels=Array.from({length:decoded.numberOfChannels},(_,i)=>decoded.getChannelData(i));
  for(let i=0;i<decoded.length;i++){
    const sample=channels.reduce((sum,channel)=>sum+channel[i],0)/channels.length;
    raw.setInt16(2*i,Math.round(32767*Math.max(-1,Math.min(1,sample))),true);
  }
  let binary='';
  const bytes=new Uint8Array(raw.buffer);
  for(let i=0;i<bytes.length;i+=16384)binary+=String.fromCharCode(...bytes.subarray(i,i+16384));
  return btoa(binary);
}

export function DeskVoice({input,available,disabled,fill,text,request}){
  const [open,toggle]=useState(false),[file,setFile]=useState(null),[consent,share]=useState(false);
  const [preview,setPreview]=useState(null),[notice,say]=useState(''),[busy,setBusy]=useState(false);
  const controller=useRef(null);
  useEffect(()=>()=>controller.current?.abort(),[]);
  function reset(){
    controller.current?.abort();
    setBusy(false);setPreview(null);setFile(null);share(false);say('');
  }
  async function transcribe(){
    if(!consent||!file||!available||busy||disabled)return;
    const life=new AbortController();
    controller.current=life;
    setBusy(true);
    say('Preparing voice clip…');
    try{
      const samples=await clipSamples(file);
      if(life.signal.aborted)return;
      say('Transcribing with OpenAI…');
      const result=await request('voice',{samples,share:true},life.signal);
      if(!life.signal.aborted){
        setPreview(result.transcript);
        say(result.truncated?'Only the first 600 characters fit. Review before inserting.':'Review this text before inserting it.');
      }
    }catch(error){if(!life.signal.aborted)say(error.message);}
    finally{if(!life.signal.aborted){setBusy(false);share(false);}}
  }
  return <>
    <button type="button" className="text-button" disabled={disabled} aria-expanded={open} onClick={()=>{
      reset();toggle(!open);if(!open)input.current?.focus();
    }}>Voice</button>
    {open&&<div className="desk-voice">
      <small>Use your keyboard’s microphone or Mac Edit → Start Dictation in the message field. DESK cannot access the microphone. Review the text before asking.</small>
      {available&&typeof OfflineAudioContext!=='undefined'&&<>
        <label>Existing voice clip <input type="file" accept="audio/*" disabled={busy||disabled} onChange={e=>{reset();setFile(e.target.files?.[0]);}}/></label>
        {file&&!preview&&<>
          <label><input type="checkbox" checked={consent} disabled={busy||disabled} onChange={e=>share(e.target.checked)}/> Send only this clip to OpenAI for transcription. Charges apply. Leave out private information.</label>
          <button type="button" className="text-button" disabled={disabled||busy||!consent} onClick={transcribe}>Transcribe up to 60 seconds</button>
        </>}
        {notice&&<small role="status">{notice}</small>}
        {preview&&<>
          <p>{preview}</p>
          {text.trim()&&<small>Inserting replaces the current draft.</small>}
          <button type="button" className="text-button" disabled={disabled} onClick={()=>{fill(preview);reset();toggle(false);}}>Insert transcript</button>
        </>}
      </>}
      <button type="button" className="text-button" onClick={()=>{reset();toggle(false);}}>Close voice input</button>
    </div>}
  </>;
}
