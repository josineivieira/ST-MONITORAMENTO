'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {aggregate}=require('../management');

test('gerencial pondera resultados, separa causas e identifica limites dos dados',()=>{
  const shifts=[{id:1,date:'2026-12-05',unit:'A',meta_vehicles:2,status:'closed',start_time:'08:00',end_time:'16:00'},{id:2,date:'2026-12-05',unit:'B',meta_vehicles:0,status:'open',start_time:'08:00',end_time:'12:00'}];
  const hc=[{shift_id:1,role:'Batedores',planned:6,present:4},{shift_id:1,role:'Apoios',planned:2,present:4},{shift_id:2,role:'Batedores',planned:4,present:4}];
  const loadings=[{shift_id:1,status:'finished',people:4,qty_loaded:100,started_at:'2026-12-05T08:00:00Z',finished_at:'2026-12-05T08:20:00Z'},{shift_id:2,status:'finished',people:4,qty_loaded:140,started_at:'2026-12-05T08:00:00Z',finished_at:'2026-12-05T08:40:00Z'}];
  const stops=[{shift_id:1,cause_code:'01',status:'closed',duration_min:120,people_affected:4},{shift_id:2,cause_code:'18',status:'closed',duration_min:30,people_affected:2},{shift_id:2,cause_code:'24',status:'closed',duration_min:30,people_affected:2},{shift_id:2,cause_code:'01',status:'open',started_at:'2026-12-05T10:00:00Z',people_affected:2}];
  const r=aggregate(shifts,loadings,stops,hc,{},Date.parse('2026-12-05T11:00:00Z'));
  assert.equal(r.totals.hh_available,80);assert.equal(r.totals.hh_lost,10);
  assert.equal(r.totals.productivity,3.43);assert.equal(r.totals.attainment,50);
  assert.equal(r.totals.done,2);assert.equal(r.totals.targeted_done,1);assert.equal(r.totals.gap,1);
  assert.equal(r.totals.hh_process,8);assert.equal(r.totals.hh_labor,1);assert.equal(r.totals.hh_unknown,1);
  assert.equal(r.totals.open_hh,2);assert.equal(r.totals.stoppages,3);
  assert.equal(r.totals.stopped_minutes,180,'Tempo parado soma a duração por veículo');
  assert.equal(r.totals.people_minutes_lost,600,'Impacto multiplica os minutos pelas pessoas afetadas');
  assert.equal(r.pareto[0].minutes,120);assert.equal(r.pareto[0].people_minutes,480);
  assert.equal(r.totals.absences,2,'Excedente em outra função não apaga faltas');
  assert.equal(r.totals.cycle_minutes,30);assert.equal(r.totals.without_target,1);
  assert.equal(r.pareto[0].cumulative,80);assert.equal(r.pareto.filter(c=>c.priority).length,1);
  assert.equal(aggregate([shifts[0]],loadings,stops,hc,{}).totals.products,100,'Não inclui registros de turnos fora do recorte');
});

test('minutos-pessoa preservam paradas curtas sem arredondar horas',()=>{
  const r=aggregate([{id:1,status:'closed',meta_vehicles:0}],[],[
    {shift_id:1,status:'closed',cause_code:'01',duration_min:1,people_affected:1},
    {shift_id:1,status:'closed',cause_code:'18',duration_min:1,people_affected:3},
  ],[],{});
  assert.equal(r.totals.stopped_minutes,2);
  assert.equal(r.totals.people_minutes_lost,4);
  assert.equal(r.pareto.find(c=>c.code==='01').people_minutes,1);
});

test('causa cadastrada usa o grupo na classificação das perdas',()=>{
  const r=aggregate([{id:1,status:'closed',meta_vehicles:0}],[],[
    {shift_id:1,status:'closed',cause_code:'26',duration_min:10,people_affected:3},
  ],[],{'26':{label:'Equipe extra',group_name:'Mão de obra'}});
  assert.equal(r.totals.hh_labor,.5);assert.equal(r.totals.hh_process,0);
  assert.equal(r.pareto[0].kind,'labor');assert.equal(r.pareto[0].people_minutes,30);
});

test('gerencial separa ovação, desova e serviços cadastrados',()=>{
  const r=aggregate([{id:1,status:'closed',meta_vehicles:0}],[
    {id:1,shift_id:1,status:'finished',service_type:'Desova',qty_loaded:50,people:2},
    {id:2,shift_id:1,status:'loading',service_type:'Separação',qty_loaded:0,people:1},
    {id:3,shift_id:1,status:'finished',qty_loaded:100,people:1},
  ],[{shift_id:1,loading_id:1,status:'closed',duration_min:9,people_affected:2,cause_code:'01'}],[],{});
  assert.equal(r.services.find(s=>s.name==='Desova').stopped_minutes,9);
  assert.equal(r.services.find(s=>s.name==='Desova').products,50);
  assert.equal(r.services.find(s=>s.name==='Ovação').products,100);
  assert.equal(r.services.find(s=>s.name==='Separação').active,1);
});
test('sem dados ou capacidade não gera percentuais nem produtividade artificiais',()=>{
  const empty=aggregate([],[],[],[],{}).totals;
  assert.equal(empty.attainment,null);assert.equal(empty.coverage,null);assert.equal(empty.productivity,null);
  const bad=aggregate([{id:1,status:'closed',meta_vehicles:0}],[],[{shift_id:1,status:'closed',cause_code:'01',duration_min:60,people_affected:1}],[],{}).totals;
  assert.equal(bad.estimated_shifts,1);assert.equal(bad.without_headcount,1);
  assert.equal(bad.inconsistent_capacity,1);assert.equal(bad.productivity,null);
});
