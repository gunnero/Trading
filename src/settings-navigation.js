import {ChartLine,PlugsConnected,ShieldCheck,HardDrives,Tag,ArrowsLeftRight} from '@phosphor-icons/react';
export const categories=[{id:'transfers',label:'Transfers & Costs',icon:ArrowsLeftRight},{id:'watchlist',label:'Watchlist',icon:Tag},{id:'charts',label:'Charts',icon:ChartLine},{id:'connections',label:'Connections',icon:PlugsConnected},{id:'account',label:'Account & security',icon:ShieldCheck},{id:'workspace',label:'Workspace',icon:HardDrives}];
export const settingsCategory=route=>{const id=route.split('/')[1];return categories.some(item=>item.id===id)?id:'charts';};
