import {apiFetch,sessionToken} from './auth-client.js';

// Only concurrent, identical snapshot reads share work. Never reuse a settled
// price, a previous login, a chain selection or an order request.
const pending=new Map();
export async function marketRead(url,{signal}={}){
  if(!/^\/api\/(market\/(chart|setup|quotes|level-history)|options\/pins)\?/.test(url))throw Error('Unsupported snapshot');
  signal?.throwIfAborted();
  const session=sessionToken();
  let read=pending.get(url);
  if(!read||read.session!==session){
    const controller=new AbortController();
    read={session,controller,users:0};
    pending.set(url,read);
    read.result=apiFetch(url,{signal:controller.signal}).then(async response=>{
      if(!response.ok)throw Error('Market data unavailable.');
      const data=await response.json();
      if(session!==sessionToken())throw Error('Session changed.');
      return data;
    }).finally(()=>{
      if(pending.get(url)===read)pending.delete(url);
    });
  }
  read.users++;
  let cancel;
  try{
    if(!signal)return await read.result;
    const aborted=new Promise((_,reject)=>{
      cancel=()=>reject(signal.reason);
      signal.addEventListener('abort',cancel,{once:true});
    });
    return await Promise.race([read.result,aborted]);
  }finally{
    if(cancel)signal.removeEventListener('abort',cancel);
    if(!--read.users){
      if(pending.get(url)===read)pending.delete(url);
      read.controller.abort();
    }
  }
}
