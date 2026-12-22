// Estimate distribution by assigning each bar's entire volume to its typical
// price. The feed doesn't identify individual trade prices inside a candle.
export function volumeProfile(bars){
  if(!bars.length||bars.some(c=>!Number.isFinite(c.volume)||c.volume<0||
    !Array.isArray(c.ohlc)||c.ohlc.length!==4||!c.ohlc.every(Number.isFinite)))return null;
  const total=bars.reduce((sum,c)=>sum+c.volume,0);
  if(!total)return null;
  const low=Math.min(...bars.map(c=>c.ohlc[2])),high=Math.max(...bars.map(c=>c.ohlc[3]));
  const count=Math.min(12,Math.max(1,Math.floor((high-low)*100)));
  const step=(high-low)/count;
  const bins=Array.from({length:count},(_,i)=>({low:low+step*i,high:low+step*(i+1),volume:0}));
  for(const {ohlc:[,close,l,h],volume} of bars){
    const i=step?Math.max(0,Math.floor(((close+l+h)/3-low)/step)):0;
    bins[Math.min(i,count-1)].volume+=volume;
  }
  return {bins:bins.reverse(),total,peak:Math.max(...bins.map(bin=>bin.volume))};
}
