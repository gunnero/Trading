import {readView,writeView} from './useDeskView';
import {quiet} from './data/alert-delivery.mjs';

export const deliveryTypes={flow:'Options activity while Flow is visible',reminders:'Scheduled market reminders',contracts:'Contract conditions',ranges:'Opening ranges',prices:'Portfolio price alerts'};
export function deviceNotice(kind,id,label,at){
  const cfg=readView('desk.delivery.v1')||{};
  const time=typeof at==='number'?at:Date.parse(at);
  const age=Date.now()-time;
  if(!Object.hasOwn(deliveryTypes,kind)||!id||!(age>=0&&age<180000))return;
  // Dedupe across open views without storing tickers, prices, or message text.
  const key='desk.delivery.events',old=readView(key),tag=kind+'-'+id;
  const recent=Array.isArray(old)?old.slice(0,99):[];
  if(recent.includes(tag))return;
  writeView(key,[tag,...recent]);
  if(cfg[kind]!==true||!cfg.notify||quiet(cfg,new Date())||window.Notification?.permission!=='granted')return;
  const title='Trading Desk · '+label;
  try{new Notification(title,{tag,silent:true});}
  catch{navigator.serviceWorker?.getRegistration().then(worker=>worker?.showNotification(title,{tag,silent:true})).catch(()=>{});}
}
