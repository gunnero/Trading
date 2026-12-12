import {levelSnapshots} from '../src/data/level-history.mjs';

// Keep the small workspace selector independent from the versioned review evidence.
export function levelArchive(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS level_versions (
    id INTEGER PRIMARY KEY, day TEXT NOT NULL, saved TEXT, sheet TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS level_versions_day ON level_versions(day,id)`);
  const last=db.prepare('SELECT id,saved,sheet FROM level_versions WHERE day=? ORDER BY id DESC LIMIT 1');
  const insert=db.prepare('INSERT INTO level_versions(day,saved,sheet) VALUES (?,?,?)');
  const versions=db.prepare('SELECT id,saved,sheet FROM level_versions WHERE day=? ORDER BY id DESC LIMIT 41');
  function record(data,at=null) {
    const sheets=levelSnapshots(data);
    for (const sheet of sheets) {
      const previous=last.get(sheet.date);
      const json=JSON.stringify(sheet);
      if (sheet===sheets[0] ? previous?.sheet!==json : !previous) {
        insert.run(sheet.date,sheet===sheets[0]?at:null,json);
      }
    }
  }
  function history(day) {
    const rows=versions.all(day);
    return {day,truncated:rows.length>40,versions:rows.slice(0,40).map(({id,saved,sheet})=>({id,saved,...JSON.parse(sheet)}))};
  }
  function latest(day){
    const row=last.get(day);
    return row ? {id:row.id,saved:row.saved} : null;
  }
  return {history,record,latest};
}
