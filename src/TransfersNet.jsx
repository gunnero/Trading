import {visiblePoll} from './visiblePoll';
import React,{useEffect,useState} from 'react';
import './transfers.css';
import {apiFetch} from './auth-client';
import {moneyText} from './data/transfers.mjs';
export default function TransfersNet({onOpen}){
 const [summary,setSummary]=useState(null);
 useEffect(()=>{let alive=true,latest=0;const read=async()=>{const sequence=++latest;try{const response=await apiFetch('/api/transfers/summary');if(!response.ok)throw Error();const value=await response.json();if(alive&&sequence===latest)setSummary(value);}catch{if(alive&&sequence===latest)setSummary(null);}};window.addEventListener('opening-bell:transfers-updated',read);const stop=visiblePoll(read,60000,()=>false);return()=>{alive=false;window.removeEventListener('opening-bell:transfers-updated',read);stop();};},[]);
 const available=typeof summary?.net==='string',negative=available&&summary.net.startsWith('-'),positive=available&&summary.net!=='0'&&!negative;
 return <button className={`sidebar-transfer-net ${negative?'negative':positive?'positive':''}`} onClick={onOpen} title={available?'Withdrawals minus deposits, costs and fees across all platforms. USD uses transaction-date rates.':'Global net amount unavailable'}><span>Global trading net · USD</span><strong>{available?`${negative?'−':positive?'+':''}${moneyText(summary.net.replace('-',''),'USD')}`:'—'}</strong><small>{available?'All 3 platforms · transaction-date rates':'Global total unavailable'}</small></button>;
}
