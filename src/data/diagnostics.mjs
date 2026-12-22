const count=value=>Number.isSafeInteger(value)&&value>=0?value:null;

// Build a fresh object from an allowlist. Do not pass through exception
// strings, URLs, page contents, headers, user agent or raw server data.
export function diagnostics({build,online,agent,navigation,info,now=Date.now()}){
  const browser=/Edg\//.test(agent)?'Edge':/Firefox\//.test(agent)?'Firefox':
    /Chrome\//.test(agent)?'Chromium':/Safari\//.test(agent)?'WebKit':'Other';
  const buildId=typeof build==='string'?/^\/assets\/index-([\w-]{6,32})\.js$/.exec(build)?.[1]:null;
  return {
    format:1,generatedAt:new Date(now).toISOString(),build:buildId||null,
    browser,online:online===true,
    loadMs:count(Math.round(navigation?.loadEventEnd)),
    server:info?{
      uptimeSeconds:count(info.uptimeSeconds),completed:count(info.completed),
      serverErrors:count(info.failed),interrupted:count(info.interrupted),
      samples:count(info.samples),p95Ms:count(info.p95Ms),storageFreeMiB:count(info.disk?.freeMiB)
    }:null
  };
}
