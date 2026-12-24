import {useEffect,useRef,useState} from 'react';
import {authRequest} from './auth-client';

export function PasskeyLogin({busy,setBusy,setError,onAuthenticated}){
  const [code,change]=useState(''),[assertion,hold]=useState(null);
  async function signIn(){
    if(busy||assertion&&!/^\d{6}$/.test(code))return;
    setBusy(true);setError('');
    try{
      if(!assertion){
        const {startAuthentication}=await import('@simplewebauthn/browser');
        const {options,ticket}=await authRequest('passkey/start',{});
        const response=await startAuthentication({optionsJSON:options});
        hold({ticket,response});
        return;
      }
      const session=await authRequest('passkey/login',{...assertion,code});
      hold(null);onAuthenticated(session);
    }catch{hold(null);setError('Passkey sign-in failed or was cancelled. Try a fresh authenticator code or use your password.');}
    finally{change('');setBusy(false);}
  }
  if(!window.PublicKeyCredential)return null;
  return <div>
    {assertion&&<label>Authenticator code for passkey<input inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code}
      onKeyDown={e=>{if(e.key==='Enter'){e.preventDefault();signIn();}}}
      onChange={e=>change(e.target.value.replace(/\D/g,''))}/></label>}
    <button type="button" className="button secondary" disabled={busy||!!assertion&&code.length!==6} onClick={signIn}>
      {assertion?'Verify authenticator code':'Sign in with passkey'}</button>
    {assertion&&<button type="button" className="text-button" disabled={busy} onClick={()=>{hold(null);change('');}}>Cancel passkey</button>}
  </div>;
}

export function Passkeys(){
  const [items,show]=useState(null),[password,setPassword]=useState(''),[code,setCode]=useState('');
  const [message,say]=useState(''),[busy,setBusy]=useState(false);
  const mounted=useRef(false);
  useEffect(()=>{
    let active=true;
    mounted.current=true;
    authRequest('passkey/list',{}).then(x=>{if(active)show(x.items);}).catch(()=>{if(active)say('Passkey settings unavailable.');});
    return ()=>{active=false;mounted.current=false;};
  },[]);
  async function manage(id){
    if(busy||!password||!code)return;
    if(id&&!confirm('Remove this passkey from Trading Desk?')){setPassword('');setCode('');return;}
    setBusy(true);say('');
    try{
      const result=await authRequest(id?'passkey/revoke':'passkey/register',{id,password,code});
      if(!mounted.current)return;
      setPassword('');setCode('');
      if(id)show(result.items);
      else{
        const {startRegistration}=await import('@simplewebauthn/browser');
        if(!mounted.current)return;
        const response=await startRegistration({optionsJSON:result.options});
        if(!mounted.current)return;
        show((await authRequest('passkey/save',{ticket:result.ticket,response})).items);
      }
      say(id?'Passkey removed.':'Passkey added.');
    }catch{say('Unable to change passkeys. Check your password, use a fresh code and retry.');}
    finally{setPassword('');setCode('');setBusy(false);}
  }
  const disabled=busy||!password||!/^\d{6}$/.test(code)||!items;
  return <section className="security-verify">
    <h3>Passkeys</h3>
    <p>Sign in with device verification and an authenticator code. Your password still works. Resetting your password or authenticator removes registered passkeys.</p>
    <label>Current password for passkeys<input type="password" value={password} autoComplete="current-password" onChange={e=>setPassword(e.target.value)}/></label>
    <label>Authenticator code for changes<input inputMode="numeric" autoComplete="one-time-code" value={code} maxLength={6} onChange={e=>setCode(e.target.value)}/></label>
    <button className="button secondary" type="button" disabled={disabled||items?.length>=8||!window.PublicKeyCredential} onClick={()=>manage()}>Add passkey</button>
    {items?.map(row=><p key={row.id}>Key {row.id.slice(0,6)} · Added {new Date(row.added).toLocaleString()} · {row.last_used?'Last used '+new Date(row.last_used).toLocaleString():'Unused'} <button type="button" className="text-button" disabled={disabled} onClick={()=>manage(row.id)}>Remove passkey</button></p>)}
    <p role="status">{message}</p>
  </section>;
}
