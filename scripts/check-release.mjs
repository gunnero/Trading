import {spawnSync} from 'node:child_process';
import {readdirSync} from 'node:fs';

const failures=[];
function check(label,args) {
  console.log('\nChecking '+label);
  const {status,error,signal}=spawnSync(process.execPath,args,{stdio:'inherit'});
  if(error)throw error;
  if(status!==0){
    failures.push(label);
    console.error(label+' failed ('+(signal||status)+')');
  }
}

check('build',[process.env.npm_execpath,'run','build']);
if(failures.length)process.exit(1);
const tests=readdirSync('tests').filter(name=>name.endsWith('.test.mjs')).sort();
check('Node tests',['--test','--test-concurrency=3',...tests.map(name=>'tests/'+name)]);
check('desk',['scripts/qa-runner.mjs','desk']);
for(const suite of ['workspace','journal','journal-chart','session-review','strategy','options-chain','daily-move','desk-assistant',
  'setup-coach','portfolio-trading','portfolio-order-recovery','responsive']){
  check(suite,['scripts/'+suite+'-qa.mjs']);
}
if(failures.length){
  console.error('Failed checks: '+failures.join(', '));
  process.exitCode=1;
}else console.log('Release checks passed.');
