import {chromium} from '@playwright/test';
import {existsSync,readdirSync} from 'node:fs';
import {homedir} from 'node:os';
import {join} from 'node:path';

export function launchBrowser(){
  const cache=join(homedir(),'.cache');
  const libs=join(cache,'mediahub/browser-libs/root/usr/lib/x86_64-linux-gnu');
  const browsers=join(cache,'ms-playwright');
  let executablePath=process.env.OPENING_BELL_BROWSER;
  if(!executablePath&&!existsSync(chromium.executablePath())&&existsSync(browsers)){
    executablePath=readdirSync(browsers).filter(name=>name.startsWith('chromium_headless_shell-'))
      .sort((a,b)=>b.localeCompare(a,'en',{numeric:true}))
      .map(name=>join(browsers,name,'chrome-headless-shell-linux64/chrome-headless-shell')).find(existsSync);
  }
  return chromium.launch({headless:true,executablePath,
    ...(existsSync(libs)&&{env:{...process.env,LD_LIBRARY_PATH:[libs,process.env.LD_LIBRARY_PATH].filter(Boolean).join(':')}})});
}
