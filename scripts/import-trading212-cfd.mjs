import {readFileSync,statSync} from 'node:fs';
import {CFD_IMPORT_BYTES,openTrading212Cfd} from '../server/trading212-cfd.mjs';

const [, , directory, ...files]=process.argv;
try{
  if(!directory||!files.length)throw Error('Usage: node scripts/import-trading212-cfd.mjs DATA_DIRECTORY FILE.csv [...]');
  if(files.some(file=>!file.toLowerCase().endsWith('.csv')))throw Error('Use original Trading 212 CFD CSV files.');
  const sizes=files.map(file=>statSync(file));
  if(sizes.some(file=>!file.isFile())||sizes.reduce((bytes,file)=>bytes+file.size,0)>CFD_IMPORT_BYTES){
    throw Error('Provide CFD CSV files totaling up to 8 MB.');
  }
  const reports=files.map(file=>readFileSync(file,'utf8'));
  const store=openTrading212Cfd(directory);
  try{console.log(JSON.stringify(store.importReports(reports)));}
  finally{store.close();}
}catch(error){
  console.error(error.message);
  process.exitCode=1;
}
