import {dirname,join} from 'node:path';
import {readFileSync,writeFileSync,renameSync} from 'node:fs';

// Small, bounded single-owner records beside the private database. The
// managed release backup includes these files. In-memory tests stay isolated.
export function deskRecord(db,name,initial){
  const location=db.location?.();
  const file=location&&join(dirname(location),name+'.json');
  let value=initial,failed=false;
  if(file){
    try{value=JSON.parse(readFileSync(file,'utf8'));}
    catch(error){failed=error.code!=='ENOENT';}
  }
  return {
    read(){if(failed)throw Error('Private record unavailable');return value;},
    save(next){
      if(failed)throw Error('Private record unavailable');
      if(file){
        writeFileSync(file+'.tmp',JSON.stringify(next),{mode:0o600,flush:true});
        renameSync(file+'.tmp',file);
      }
      value=next;
    }
  };
}
