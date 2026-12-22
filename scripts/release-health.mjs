// Run on the deployment host with its private deploy.log on stdin.
// The release manager confirms backup integrity before activation. This
// checks its receipt against the active build without opening any backup.
import {execFileSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
const status=execFileSync('/usr/local/bin/desk-release',['status'],{encoding:'utf8'}).trim();
const sha=/^OK active ([0-9a-f]{40})$/.exec(status)?.[1];
const receipt=/^OK deployed ([0-9a-f]{40}) backup desk-managed-(\d{4})(\d\d)(\d\d)T(\d\d)(\d\d)(\d\d)\d{6}Z$/m.exec(readFileSync(0,'utf8'));
if(!sha||!receipt||receipt[1]!==sha)throw Error('Missing or mismatched backup confirmation.');
const [, ,year,month,day,hour,minute,second]=receipt;
const at=Date.parse(year+'-'+month+'-'+day+'T'+hour+':'+minute+':'+second+'Z');
if(!Number.isFinite(at)||at>Date.now())throw Error('Invalid backup time.');
console.log(JSON.stringify({checkedAt:new Date().toISOString(),backupVerifiedAtRelease:true,
  release:sha.slice(0,12),backupAt:new Date(at).toISOString(),ageHours:Math.floor((Date.now()-at)/3600000)}));
