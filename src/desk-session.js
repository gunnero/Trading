import {sessionToken} from './auth-client';

// Unsent text stays on this device. The key is bound to the authenticated session.
// Never persist images, consent, credentials or the key itself.
const prefix='desk.session.v1.';
const encoder=new TextEncoder();
const writes=new Map();
async function keyFor(token,name){
  const base=await crypto.subtle.importKey('raw',encoder.encode(token),'HKDF',false,['deriveKey']);
  return crypto.subtle.deriveKey({name:'HKDF',hash:'SHA-256',salt:encoder.encode(prefix),info:encoder.encode(name)},
    base,{name:'AES-GCM',length:256},false,['encrypt','decrypt']);
}
export async function saveSession(name,value){
  const token=sessionToken();
  if(!token)return;
  const id=Symbol();
  writes.set(name,id);
  try{
    const key=await keyFor(token,name);
    const iv=crypto.getRandomValues(new Uint8Array(12));
    const bytes=await crypto.subtle.encrypt({name:'AES-GCM',iv},key,encoder.encode(JSON.stringify(value)));
    if(writes.get(name)!==id||sessionToken()!==token)return;
    const keys=Object.keys(localStorage).filter(k=>k.startsWith(prefix)&&k!==prefix+name);
    while(keys.length>=55)localStorage.removeItem(keys.shift());
    const binary=Array.from(new Uint8Array(bytes),b=>String.fromCharCode(b)).join('');
    localStorage.setItem(prefix+name,JSON.stringify([Array.from(iv),btoa(binary)]));
  }catch{return false;}
  finally{if(writes.get(name)===id)writes.delete(name);}
}
export async function readSession(name){
  try{
    const token=sessionToken(),value=localStorage.getItem(prefix+name);
    if(!token||!value)return;
    const [iv,binary]=JSON.parse(value);
    const key=await keyFor(token,name);
    const bytes=await crypto.subtle.decrypt({name:'AES-GCM',iv:new Uint8Array(iv)},key,Uint8Array.from(atob(binary),s=>s.charCodeAt(0)));
    if(token===sessionToken())return JSON.parse(new TextDecoder().decode(bytes));
  }catch{/* A different login or disabled storage starts with no local draft. */}
}
export function clearSession(){
  writes.clear();
  try{for(const key of Object.keys(localStorage))if(key.startsWith(prefix))localStorage.removeItem(key);}catch{}
}
