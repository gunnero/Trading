const aliases={briefing:'markets/calendar',earnings:'markets/earnings',news:'markets/news',insights:'portfolio/insights',activity:'portfolio/activity',review:'journal/review',transfers:'settings/transfers'};
const roots=new Set(['watchlist','overview','options','levels','markets','portfolio','journal','sentiment','settings','ask']);

// Previous saved menus lack just the Flow destination. Leave validation of
// the complete set (including duplicates) to each caller.
export function withFlowDestination(order,destinations){
  if(!Array.isArray(order)||!destinations.includes('options/flow')||
    order.length!==destinations.length-1||order.includes('options/flow')||!order.includes('options'))return order;
  const next=[...order];
  next.splice(next.indexOf('options')+1,0,'options/flow');
  return next;
}

export function canonicalRoute(value=''){
  const route=value.replace(/^#/,''),root=route.split(/[/?]/)[0];
  if(aliases[root])return aliases[root]+route.slice(root.length);
  if(!roots.has(root))return 'overview';
  if(route==='markets')return 'markets/overview';
  return route;
}
export function routeView(route){
  const [root,tab]=canonicalRoute(route).split('/');
  if(root==='markets')return ({overview:'markets',calendar:'briefing',earnings:'earnings',news:'news',session:'daily-briefing'})[tab]||'briefing';
  if(root==='portfolio'&&['insights','activity'].includes(tab))return tab;
  return root;
}
export function routeGroup(route){const root=canonicalRoute(route).split('/')[0];return root==='levels'?'overview':root;}
export const marketTabs=[{id:'markets',title:'Markets',route:'markets/overview'},{id:'briefing',title:'Economic Calendar',route:'markets/calendar'},{id:'earnings',title:'Earnings',route:'markets/earnings'},{id:'news',title:'News',route:'markets/news'},{id:'daily-briefing',title:'Daily briefing',route:'markets/session'}];
export const portfolioTabs=[{id:'portfolio',title:'Accounts',route:'portfolio'},{id:'insights',title:'Insights',route:'portfolio/insights'},{id:'activity',title:'Activity & alerts',route:'portfolio/activity'}];
