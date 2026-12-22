// Importing a page loads its assets only. Data hooks run on actual navigation.
export const pages={
  options:()=>import('./OptionsChain'),
  portfolio:()=>import('./PortfolioManager'),
  journal:()=>import('./TradeJournal'),
  'markets/news':()=>import('./NewsPage'),
  settings:()=>import('./SettingsPage').then(m=>({default:m.SettingsPage})),
  watchlist:()=>import('./SettingsWatchlist').then(m=>({default:m.SettingsWatchlist})),
};
export function warmPage(id){
  const network=navigator.connection;
  if(document.hidden||!navigator.onLine||network?.saveData||['slow-2g','2g','3g'].includes(network?.effectiveType))return;
  if(id==='watchlist')void pages.settings().catch(()=>{});
  if(Object.hasOwn(pages,id))void pages[id]().catch(()=>{});
}
