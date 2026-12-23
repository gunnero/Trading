import {deskError} from './desk-memory.mjs';

// Accept up to one minute of raw mono samples. Rebuild the WAV header here
// so file names, metadata and other tracks never accompany the voice clip.
export function voiceForm({samples,share}={}){
  if(share!==true)throw deskError(400,'Confirm sharing this voice clip with OpenAI.');
  if(typeof samples!=='string'||samples.length>2560000||/[^a-zA-Z0-9+/=]/.test(samples))throw deskError(400,'Invalid voice clip.');
  const pcm=Buffer.from(samples,'base64');
  if(pcm.length<3200||pcm.length%2||pcm.toString('base64')!==samples)throw deskError(400,'Invalid voice clip.');
  const header=Buffer.alloc(44);
  header.write('RIFF');
  header.writeUInt32LE(36+pcm.length,4);
  header.write('WAVEfmt ',8);
  header.writeUInt32LE(16,16);
  header.writeUInt16LE(1,20);
  header.writeUInt16LE(1,22);
  header.writeUInt32LE(16000,24);
  header.writeUInt32LE(32000,28);
  header.writeUInt16LE(2,32);
  header.writeUInt16LE(16,34);
  header.write('data',36);
  header.writeUInt32LE(pcm.length,40);
  const form=new FormData();
  form.set('file',new Blob([header,pcm],{type:'audio/wav'}),'question.wav');
  form.set('model','gpt-transcribe');
  return form;
}
