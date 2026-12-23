const transferGrantKey='opening-bell.transfers-grant';
let rememberedTransferGrant=null;
export function saveTransferGrant(value){rememberedTransferGrant=value;try{if(value)sessionStorage.setItem(transferGrantKey,JSON.stringify(value));else sessionStorage.removeItem(transferGrantKey);}catch{/* Memory-only fallback when browser storage is disabled. */}}
export function restoreTransferGrant(){
 try{const value=JSON.parse(sessionStorage.getItem(transferGrantKey)||'null');if(value&&typeof value.token==='string'&&value.token.length<=128&&Number.isFinite(value.expires)&&value.expires>Date.now())return value;}catch{/* Use the in-memory grant if available. */}
 if(rememberedTransferGrant?.expires>Date.now())return rememberedTransferGrant;
 saveTransferGrant(null);return null;
}
