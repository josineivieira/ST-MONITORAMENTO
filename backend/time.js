'use strict';
const nowISO=()=>new Date().toISOString();
function today(now=new Date()){
  const parts=new Intl.DateTimeFormat('en-CA',{timeZone:process.env.APP_TIMEZONE||process.env.TZ||'America/Sao_Paulo',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(now);
  const get=type=>parts.find(p=>p.type===type).value;
  return `${get('year')}-${get('month')}-${get('day')}`;
}
// Older PostgreSQL records were saved with the server's wall clock and no
// offset. Interpret those in that same server timezone before returning them.
// No stored record is changed. Explicit timestamps are already unambiguous.
function normalizeDatabaseRow(row){
  const out={...row};
  for(const [key,value] of Object.entries(out)){
    if(key.endsWith('_at')&&typeof value==='string'&&/^\d{4}-\d\d-\d\d[T ]\d\d:\d\d:\d\d(?:\.\d+)?$/.test(value)){
      const parsed=new Date(value.replace(' ','T'));
      if(Number.isFinite(parsed.getTime()))out[key]=parsed.toISOString();
    }
  }
  return out;
}
module.exports={nowISO,today,normalizeDatabaseRow};
