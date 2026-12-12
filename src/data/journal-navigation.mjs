import {journalBroker} from './journal-brokers.mjs';

export const journalTabs=[
  {id:'trades',label:'Vanquish'},
  {id:'ibkr',label:'IBKR'},
  {id:'broker',label:'Trading 212'},
  {id:'other',label:'Other imports'},
  {id:'reports',label:'Reports'},
  {id:'plans',label:'Plans'},
  {id:'review',label:'Session review'},
  {id:'strategy',label:'Strategy'},
  {id:'coach',label:'Journal Coach'},
];

export const isJournalTab=id=>journalTabs.some(tab=>tab.id===id);
export const hasOtherJournalImports=data=>!!data.journal?.trades.some(trade=>journalBroker(trade)==='other');

export function journalLandingTab(data){
  const saved=data.preferences?.journalDefaultTab;
  if(!isJournalTab(saved)||saved==='other'&&!hasOtherJournalImports(data))return 'trades';
  return saved;
}

export function journalRouteTab(route,data){
  if(route==='journal')return journalLandingTab(data);
  const tab=route.split('/')[1];
  return isJournalTab(tab)?tab:'trades';
}
