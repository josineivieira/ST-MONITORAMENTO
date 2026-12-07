'use strict';
// Compatibility for the application's existing, parameterized SQLite statements.
function translate(source) {
  let sql=source.replace(/--[^\n\r]*/g,'').trim().replace(/;\s*$/,'');
  if(/^PRAGMA foreign_keys/i.test(sql))return '';
  const columns=sql.match(/^PRAGMA table_info\((\w+)\)$/i);
  if(columns)return `SELECT column_name AS name FROM information_schema.columns WHERE table_schema=current_schema() AND table_name='${columns[1]}'`;
  sql=sql.replace(/SELECT name FROM sqlite_master WHERE type='table' AND name='(\w+)'/gi,"SELECT tablename AS name FROM pg_tables WHERE schemaname=current_schema() AND tablename='$1'");
  sql=sql.replace(/\bid\s+INTEGER PRIMARY KEY(?: AUTOINCREMENT)?/gi,'id SERIAL PRIMARY KEY')
    .replace(/\bexpires_at INTEGER/gi,'expires_at BIGINT')
    .replace(/datetime\('now','localtime'\)/gi,"to_char(localtimestamp, 'YYYY-MM-DD\"T\"HH24:MI:SS')")
    .replace(/(\w+)\s*=\s*\? COLLATE NOCASE/gi,'lower($1)=lower(?)')
    .replace(/ COLLATE NOCASE/gi,'');
  const ignore=/^INSERT OR IGNORE/i.test(sql);
  sql=sql.replace(/^INSERT OR IGNORE/i,'INSERT');
  if(ignore)sql+=' ON CONFLICT DO NOTHING';
  if(/^BEGIN IMMEDIATE$/i.test(sql))sql='BEGIN';
  // Placeholders inside SQL strings must remain literal (including escaped quotes).
  let quoted=false,index=0,result='';
  for(let i=0;i<sql.length;i++) {
    const ch=sql[i];
    if(ch==="'") {result+=ch;if(quoted&&sql[i+1]==="'"){result+=sql[++i];continue;}quoted=!quoted;continue;}
    result+=ch==='?'&&!quoted?`$${++index}`:ch;
  }
  // Standalone optional filters need an explicit type in PostgreSQL.
  return result.replace(/(\$\d+)\s*=\s*''/g,"$1::text=''");
}
function splitStatements(sql) {
  const clean=sql.replace(/--[^\n\r]*/g,'');
  const parts=[];let quoted=false,start=0;
  for(let i=0;i<clean.length;i++) {
    if(clean[i]==="'"){if(quoted&&clean[i+1]==="'"){i++;continue;}quoted=!quoted;}
    if(clean[i]===';'&&!quoted){parts.push(clean.slice(start,i));start=i+1;}
  }
  parts.push(clean.slice(start));return parts.map(s=>s.trim()).filter(Boolean);
}
module.exports={translate,splitStatements};
