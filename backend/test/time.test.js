'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {execFileSync}=require('node:child_process');
const {nowISO}=require('../time');
test('horários novos carregam fuso explícito e datas do turno usam o fuso operacional',()=>{
  assert.match(nowISO(),/Z$/);
  const output=execFileSync(process.execPath,['-e',"const t=require('./time');console.log(JSON.stringify({day:t.today(new Date('2026-12-08T01:00:00Z')),row:t.normalizeDatabaseRow({started_at:'2026-12-07T12:13:00',finished_at:'2026-12-07T12:23:00Z',available_at:'09:00'})}));"],{cwd:require('node:path').join(__dirname,'..'),env:{...process.env,TZ:'UTC',APP_TIMEZONE:'America/Sao_Paulo'},encoding:'utf8'});
  const result=JSON.parse(output);
  assert.equal(result.day,'2026-12-07');assert.equal(result.row.started_at,'2026-12-07T12:13:00.000Z');
  assert.equal(result.row.finished_at,'2026-12-07T12:23:00Z');assert.equal(result.row.available_at,'09:00');
  assert.equal((new Date(result.row.finished_at)-new Date(result.row.started_at))/60000,10);
});
test('horários legados de servidor no Brasil preservam o instante original',()=>{
  const output=execFileSync(process.execPath,['-e',"console.log(require('./time').normalizeDatabaseRow({started_at:'2026-12-07T09:13:00'}).started_at)"],{cwd:require('node:path').join(__dirname,'..'),env:{...process.env,TZ:'America/Sao_Paulo'},encoding:'utf8'});
  assert.equal(output.trim(),'2026-12-07T12:13:00.000Z');
});
