import {randomBytes,randomUUID} from 'node:crypto';
import {generateRegistrationOptions,verifyRegistrationResponse,generateAuthenticationOptions,verifyAuthenticationResponse} from '@simplewebauthn/server';

function requireOk(ok){
  if(!ok)throw Object.assign(Error('Passkey verification failed. Use your password or start again.'),{status:403});
}

export function passkeys(store,origin){
  const {db,now}=store;
  const rpID=new URL(origin).hostname;
  requireOk(new URL(origin).protocol==='https:'||rpID==='localhost');
  db.exec('CREATE TABLE IF NOT EXISTS owner_passkeys (id TEXT PRIMARY KEY,handle TEXT NOT NULL,key BLOB NOT NULL,counter INTEGER NOT NULL,added INTEGER NOT NULL,last_used INTEGER)');
  const pending=new Map();
  function remember(options,owner,session=null,handle=null){
    const ticket=randomUUID();
    for(const [key,value] of pending)if(value.until<=now())pending.delete(key);
    requireOk(pending.size<32);
    pending.set(ticket,{challenge:options.challenge,until:now()+120000,password:owner.password,totp:owner.totp,session,handle});
    return {options,ticket};
  }
  function take(ticket,session=null){
    const challenge=pending.get(ticket);
    pending.delete(ticket);
    requireOk(challenge&&challenge.session===session);
    check(challenge);
    return challenge;
  }
  function check(challenge){
    const current=store.owner();
    requireOk(challenge.until>now()&&current.totp&&current.totp===challenge.totp&&current.password===challenge.password);
  }
  const list=()=>db.prepare('SELECT id,added,last_used FROM owner_passkeys ORDER BY added DESC').all();
  return {
    list,
    clear(){pending.clear();db.exec('DELETE FROM owner_passkeys');},
    revoke(id){
      requireOk(typeof id==='string'&&db.prepare('DELETE FROM owner_passkeys WHERE id=?').run(id).changes===1);
      store.event('passkey_revoked');
    },
    async register(owner,session){
      requireOk(owner.totp&&list().length<8);
      const handle=randomBytes(32);
      const options=await generateRegistrationOptions({rpName:'Trading Desk',rpID,userID:handle,userName:owner.username,
        timeout:90000,attestationType:'none',authenticatorSelection:{residentKey:'required',userVerification:'required'},
        excludeCredentials:list().map(({id})=>({id}))});
      return remember(options,owner,session,handle.toString('base64url'));
    },
    async save({ticket,response},session,assertSession){
      const c=take(ticket,session);
      const result=await verifyRegistrationResponse({response,expectedOrigin:origin,expectedRPID:rpID,expectedChallenge:c.challenge,requireUserVerification:true});
      requireOk(result.verified&&result.registrationInfo.userVerified);
      const {id,publicKey,counter}=result.registrationInfo.credential;
      store.transaction(()=>{
        assertSession();check(c);requireOk(list().length<8);
        db.prepare('INSERT INTO owner_passkeys(id,handle,key,counter,added) VALUES(?,?,?,?,?)').run(id,c.handle,publicKey,counter,now());
        store.event('passkey_added');
      });
    },
    async start(){
      const owner=store.owner();
      requireOk(owner.password&&owner.totp);
      const options=await generateAuthenticationOptions({rpID,timeout:90000,userVerification:'required'});
      return remember(options,owner);
    },
    async signIn({ticket,response,code},oldSession){
      const c=take(ticket);
      const key=db.prepare('SELECT * FROM owner_passkeys WHERE id=?').get(response?.id);
      requireOk(key&&response.response?.userHandle===key.handle);
      const result=await verifyAuthenticationResponse({response,expectedOrigin:origin,expectedRPID:rpID,
        expectedChallenge:c.challenge,requireUserVerification:true,credential:{id:key.id,publicKey:key.key,counter:key.counter}});
      requireOk(result.verified&&result.authenticationInfo.userVerified);
      return store.transaction(()=>{
        check(c);
        const factor=store.secondFactor(store.owner(),code);
        requireOk(factor?.kind==='totp');
        const changed=db.prepare('UPDATE owner_passkeys SET counter=?,last_used=? WHERE id=? AND counter=? AND handle=?')
          .run(result.authenticationInfo.newCounter,now(),key.id,key.counter,key.handle);
        requireOk(changed.changes===1);
        store.consumeFactor(factor);store.event('passkey_signed_in');return store.newSession(oldSession);
      });
    }
  };
}
