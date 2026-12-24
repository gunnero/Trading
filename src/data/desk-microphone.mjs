// Only owner-initiated recording uses this path. A pending permission prompt
// can resolve after the composer has closed, so always release late streams.
export function microphoneIssue(browser){
  if(!browser.isSecureContext)return 'Microphone access requires a secure page.';
  const policy=browser.document?.permissionsPolicy||browser.document?.featurePolicy;
  if(policy?.allowsFeature?.('microphone')===false)return 'This site blocks microphone access.';
  if(!browser.navigator?.mediaDevices?.getUserMedia||!browser.MediaRecorder)return 'Recording is unavailable in this browser.';
  return '';
}

export function recordVoice(browser,{started,complete,failed}){
  const problem=microphoneIssue(browser);
  if(problem){failed(problem);return null;}
  let recorder,stream,timer,finished=false,stopping=false,size=0;
  const chunks=[];
  function release(){
    clearTimeout(timer);
    stream?.getTracks().forEach(track=>track.stop());
    stream=null;
  }
  function cancel(){
    if(finished)return;
    finished=true;
    try{if(recorder?.state==='recording')recorder.stop();}catch{/* Release below even on device loss. */}
    release();
    chunks.length=0;
  }
  function fail(error){
    if(finished)return;
    cancel();
    failed(error?.name==='NotAllowedError'?'Microphone access was denied by the browser or site.':
      'Recording failed. Check the microphone or choose an existing clip.');
  }
  function stop(){
    if(finished||stopping||!recorder)return;
    stopping=true;
    try{
      recorder.stop();
      release();
      // A device change can prevent a final data event.
      if(!finished)timer=setTimeout(fail,4000);
    }catch(error){fail(error);}
  }
  async function start(){
    try{
      stream=await browser.navigator.mediaDevices.getUserMedia({audio:true,video:false});
      if(finished){release();return;}
      recorder=new browser.MediaRecorder(stream);
      recorder.onerror=fail;
      recorder.ondataavailable=({data})=>{
        if(finished||!data?.size)return;
        size+=data.size;
        if(size>5*1024*1024){fail();return;}
        chunks.push(data);
      };
      recorder.onstop=()=>{
        if(finished)return;
        if(!stopping||!size){fail();return;}
        const type=chunks[0]?.type||recorder.mimeType;
        if(!type?.startsWith('audio/')){fail();return;}
        finished=true;
        release();
        complete(new Blob(chunks,{type}));
        chunks.length=0;
      };
      recorder.start(1000);
      timer=setTimeout(stop,55000);
      started();
    }catch(error){fail(error);}
  }
  void start();
  return finished?null:{cancel,stop};
}
