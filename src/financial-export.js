import {apiFetch} from './auth-client';
import {restoreTransferGrant} from './transfer-grant';
import {tarJSON,tarFile} from './data/desk-archive.mjs';

export async function financialExport({portfolio,bank,signal}){
  const parts=[];
  const grant=bank&&restoreTransferGrant();
  const expired=()=>bank&&(!grant||grant.expires<=Date.now()||restoreTransferGrant()?.token!==grant.token);
  async function read(path,ledger=false){
    if(expired())throw Error('locked');
    const response=await apiFetch('/api/'+path,{signal,headers:ledger?{'X-Transfers-Token':grant.token}:{}});
    if(!response.ok)throw Error(response.status===423?'locked':'incomplete');
    return response;
  }
  if(portfolio){
    for(const [key,path] of [['balances',''],['planning','/insights/planning'],['alerts','/insights/alerts']]){
      const response=await read('portfolio'+path);
      parts.push(...tarJSON('portfolio-'+key,await response.json()));
    }
  }
  if(bank){
    const {revision,data:{rows,rules,sources}}=await (await read('transfers',true)).json();
    const costs=await (await read('transfers/costs',true)).json();
    parts.push(...tarJSON('transfers',{revision,rows,rules,sources}),...tarJSON('costs',costs));
    for(const {id,ext,size} of costs.files){
      if(!/^[a-f0-9-]{36}$/.test(id)||!['jpg','png','pdf'].includes(ext))throw Error('incomplete');
      const response=await read('transfers/costs?download='+id,true);
      const data=new Uint8Array(await response.arrayBuffer());
      if(data.length!==size)throw Error('incomplete');
      parts.push(...tarFile('receipt-'+id+'.'+ext,data));
    }
    if((await (await read('transfers/costs',true)).json()).revision!==costs.revision)throw Error('incomplete');
  }
  return {parts,expired};
}
