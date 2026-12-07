/**
 * ST Capacitação e Serviços de Logística
 * RDAO Tempo Real — Backend
 *
 * Node 22+ + Express + SQLite (módulo embutido `node:sqlite`, sem custo).
 * Uso:  npm install  &&  npm start        (porta 3000, ou PORT=...)
 * Banco: backend/rdao.db (arquivo SQLite criado na 1ª execução
 *        a partir de schema.sql — faça backup desse arquivo).
 *
 * Endpoints (mesma lógica do sistema do Muse):
 *   GET  /api/catalogs            catálogos: causas 01-25, unidades, clientes, turnos, funções
 *   GET  /api/shifts?date=...     lista turnos (opcional filtrar por data)
 *   POST /api/shifts              abre um turno            {date, client, unit, shift, supervisor, start_time, end_time, meta_vehicles}
 *   PUT  /api/shifts/:id          atualiza turno / encerra {status:'closed', ...}
 *   DELETE /api/shifts/:id        exclui turno e tudo ligado a ele
 *   POST /api/shifts/:id/headcount  efetivo por função      {role, planned, present}
 *   POST /api/shifts/:id/loadings   START no carregamento  {vehicle_number, vehicle_type, dock, product, qty_planned, people, available_at}
 *   POST /api/loadings/:id/finish   CONCLUIR / INTERROMPER {status:'finished'|'interrupted', qty_loaded}
 *   POST /api/loadings/:id/stoppages  PARAR                {cause_code, people_affected}
 *   POST /api/stoppages/:id/end     RETOMAR (fecha a parada, calcula duração)
 *   GET  /api/live                 painel ao vivo (turnos abertos, carregando, parados, finalizados do dia)
 *   GET  /api/report?date=...      relatório do dia: meta x realizado, HH, processo x mão de obra, Pareto
 */
'use strict';

const fs = require('fs');
const path = require('path');
const express = require('express');
const database = require('./database');
const logger = require('./logger');
process.on('uncaughtExceptionMonitor',err=>logger.write('error','process.uncaught',logger.errorInfo(err)));

const PORT = process.env.PORT || 3000;
const DB_PATH = process.env.DB_PATH || path.join(__dirname, 'rdao.db');

const app = express();
if(process.env.RENDER==='true')app.set('trust proxy',1);
app.disable("x-powered-by");
app.use((req,res,next)=>req.path.startsWith('/api/')?logger.requestLogger(req,res,next):next());
app.use((_req,res,next)=>{res.set("X-Content-Type-Options","nosniff");res.set("X-Frame-Options","DENY");res.set("Referrer-Policy","same-origin");next();});
app.use(express.json({ limit: '1mb' }));

// --- Banco ---------------------------------------------------------------
if(process.env.RENDER==='true'&&!process.env.DATABASE_URL)throw new Error('Configure DATABASE_URL no Render antes de iniciar o sistema.');
const db = database.open(DB_PATH);
if(process.env.DATABASE_URL){db.exec('BEGIN');db.prepare('SELECT pg_advisory_xact_lock(7241901)').get();}
db.exec('PRAGMA foreign_keys = ON');
const schemaSource=fs.readFileSync(path.join(__dirname,'schema.sql'),'utf8');
const catalogsInitialized=!!db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='catalog_items'").get();
db.exec(catalogsInitialized?schemaSource.split('-- SEMENTES')[0]:schemaSource);
// Mantém os dados de bancos existentes ao adicionar o conferente.
if (!db.prepare('PRAGMA table_info(loadings)').all().some(c => c.name === 'conferente')) {
  db.exec("ALTER TABLE loadings ADD COLUMN conferente TEXT NOT NULL DEFAULT ''");
}
if (!db.prepare('PRAGMA table_info(loadings)').all().some(c => c.name === 'crew_names')) {
  db.exec("ALTER TABLE loadings ADD COLUMN crew_names TEXT NOT NULL DEFAULT ''");
}

// Service names are stored on each operation to preserve its identification.
const servicesInitialized=!!db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='service_types'").get();
db.exec('CREATE TABLE IF NOT EXISTS service_types (name TEXT PRIMARY KEY COLLATE NOCASE)');
if(process.env.DATABASE_URL)db.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_service_types_name ON service_types(lower(name))');
if(!servicesInitialized)db.exec("INSERT INTO service_types(name) VALUES ('Ovação'),('Desova')");
if(!db.prepare('PRAGMA table_info(loadings)').all().some(c=>c.name==='service_type'))db.exec("ALTER TABLE loadings ADD COLUMN service_type TEXT NOT NULL DEFAULT 'Ovação'");

require('./auth')(app, db);

const ROLES = ['Batedores', 'Conferentes', 'Bipadores', 'Apoios operacionais', 'Líderes'];
const SHIFTS = ['Comercial', '2º Turno', '3º Turno'];
const LABOR_CODES = ['18', '19', '20', '21']; // grupo Mão de obra (escopo)
const UNKNOWN_CODES = ['24'];                  // causa não identificada

const q = (sql) => db.prepare(sql);
const nowISO = () => {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
};
const today = () => nowISO().slice(0, 10);
const minutesBetween = (a, b) => Math.max(0, Math.round((new Date(b) - new Date(a)) / 60000));
const fmtHHMM = (min) => { const m=Math.max(0,Math.round(min)); return `${Math.floor(m / 60)}h${String(m % 60).padStart(2, '0')}`; };

const integer = (value, min=0) => Number.isSafeInteger(value) && value >= min && value <= 1000000000;
const text = (value, limit=200) => typeof value === 'string' && value.length <= limit;
const occupied = id => q("SELECT COALESCE(SUM(people),0) n FROM loadings WHERE shift_id=? AND status IN ('loading','stopped')").get(id).n;
const workforce = id => q('SELECT COALESCE(SUM(present),0) n FROM headcounts WHERE shift_id=?').get(id).n;
const validDate = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(value)) && new Date(value).toISOString().slice(0,10) === value;
const validTime = value => value === undefined || value === '' || (typeof value === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(value));

const assignments=require('./assignments')(app,db);

// --- Helpers de cálculo (mesmas fórmulas do escopo RDAO) ------------------
// HH disponíveis = efetivo médio presente × horas líquidas da jornada.
// HH perdidas   = duração da parada (h) × pessoas afetadas.
// % meta        = realizado ÷ meta × 100
// % disponibilidade = presentes ÷ previstos × 100
// % improdutividade = HH perdidas ÷ HH disponíveis × 100
// Horas líquidas: (end_time - start_time) do turno; sem jornada
// informada usa 8h como padrão e o relatório sinaliza isso.
function shiftHours(shift) {
  if (!shift.start_time || !shift.end_time) return { hours: 8, estimated: true };
  const toMin = (s) => { const [h, m] = s.split(':').map(Number); return h * 60 + m; };
  let diff = toMin(shift.end_time) - toMin(shift.start_time);
  if (diff <= 0) diff += 24 * 60; // virada de turno
  return { hours: diff / 60, estimated: false };
}

function headcountOf(shiftId) {
  const rows = q('SELECT role, planned, present FROM headcounts WHERE shift_id = ?').all(shiftId);
  const out = {};
  for (const r of rows) out[r.role] = r;
  return out;
}

function buildReport(date,user,filters={}) {
  const shifts = q("SELECT * FROM shifts WHERE date = ? ORDER BY unit, shift").all(date).filter(s=>assignments.canAccess(user,s.id)&&(!filters.client||s.client===filters.client)&&(!filters.unit||s.unit===filters.unit));
  const allowed=new Set(shifts.map(s=>s.id));
  const causes = Object.fromEntries(
    q('SELECT code, label, group_name FROM causes').all().map((c) => [c.code, c])
  );
  const isLabor=code=>causes[code]?.group_name==='Mão de obra';
  let meta = 0, done = 0, planned = 0, present = 0, hhAvail = 0, hhLost = 0;
  let hhLabor = 0, hhProcess = 0, hhUnknown = 0, stops = 0, products = 0, absences = 0, estimatedShifts = 0;
  const byCause = {}; // code -> {hh, count, minutes, people}

  for (const s of shifts) {
    meta += s.meta_vehicles || 0;
    done += q("SELECT COUNT(*) n FROM loadings WHERE shift_id = ? AND status = 'finished'").get(s.id).n;
    products += q("SELECT COALESCE(SUM(qty_loaded),0) n FROM loadings WHERE shift_id = ? AND status='finished'").get(s.id).n;
    const hc = headcountOf(s.id);
    const p = ROLES.reduce((a, r) => a + (hc[r]?.planned || 0), 0);
    const pr = ROLES.reduce((a, r) => a + (hc[r]?.present || 0), 0);
    planned += p; present += pr;
    absences += ROLES.reduce((n,r)=>n+Math.max(0,(hc[r]?.planned||0)-(hc[r]?.present||0)),0);
    if (shiftHours(s).estimated) estimatedShifts++;
    const { hours } = shiftHours(s);
    hhAvail += pr * hours;
    const ss = q("SELECT * FROM stoppages WHERE shift_id = ? AND status = 'closed'").all(s.id);
    stops += ss.length;
    for (const st of ss) {
      const hh = ((st.duration_min || 0) / 60) * (st.people_affected || 0);
      hhLost += hh;
      if (isLabor(st.cause_code)) hhLabor += hh;
      else if (UNKNOWN_CODES.includes(st.cause_code)) hhUnknown += hh;
      else hhProcess += hh;
      const c = byCause[st.cause_code] || { code: st.cause_code, hh: 0, count: 0, minutes: 0, people_minutes: 0 };
      c.hh += hh; c.people_minutes += (st.duration_min || 0) * (st.people_affected || 0); c.count += 1; c.minutes += st.duration_min || 0;
      byCause[st.cause_code] = c;
    }
  }

  const pareto = Object.values(byCause)
    .map((c) => ({
      ...c,
      label: causes[c.code]?.label || c.code,
      group: causes[c.code]?.group_name || 'Outras',
      hh: Math.round(c.hh * 100) / 100,
      pct: hhLost ? Math.round((c.hh / hhLost) * 1000) / 10 : 0,
    }))
    .sort((a, b) => b.hh - a.hh);

  const pct = (a, b) => (b ? Math.round((a / b) * 1000) / 10 : 0);
  const hhProductive = Math.max(0, hhAvail - hhLost);
  return {
    date, filters:{client:filters.client||'',unit:filters.unit||''},
    meta_vehicles: meta,
    vehicles_done: done,
    pct_meta: pct(done, meta),
    meta_met: meta > 0 ? done >= meta : null,
    products_loaded: products,
    planned, present,
    absences, estimated_shifts: estimatedShifts, is_partial: shifts.some(s=>s.status==='open'),
    pct_availability: pct(present, planned),
    pct_absenteeism: pct(absences, planned),
    hh_available: Math.round(hhAvail * 100) / 100,
    people_minutes_lost: Object.values(byCause).reduce((n,c)=>n+c.people_minutes,0),
    hh_lost: Math.round(hhLost * 100) / 100,
    hh_productive: Math.round(hhProductive * 100) / 100,
    pct_unproductive: pct(hhLost, hhAvail),
    productivity: hhProductive ? Math.round((products / hhProductive) * 100) / 100 : 0,
    stoppages: stops,
    hh_labor: Math.round(hhLabor * 100) / 100,
    hh_process: Math.round(hhProcess * 100) / 100,
    hh_unknown: Math.round(hhUnknown * 100) / 100,
    pct_labor: pct(hhLabor, hhLost),
    pct_process: pct(hhProcess, hhLost),
    pct_unknown: pct(hhUnknown, hhLost),
    pareto,
    stopped_minutes: shifts.reduce((n,s)=>n+q("SELECT COALESCE(SUM(duration_min),0) n FROM stoppages WHERE shift_id=? AND status='closed'").get(s.id).n,0),
    loadings: q('SELECT l.*, s.unit, s.shift FROM loadings l JOIN shifts s ON s.id=l.shift_id WHERE s.date=? ORDER BY l.started_at').all(date).filter(l=>allowed.has(l.shift_id)).map(l => ({ ...l, elapsed_min: minutesBetween(l.started_at, l.finished_at || nowISO()), stopped_min: q('SELECT * FROM stoppages WHERE loading_id=?').all(l.id).reduce((n,st) => n + (st.status === 'open' ? minutesBetween(st.started_at, nowISO()) : st.duration_min || 0),0) })),
    stoppage_details: q("SELECT st.*, l.vehicle_number, l.service_type, s.unit, c.label, c.group_name FROM stoppages st JOIN loadings l ON l.id=st.loading_id JOIN shifts s ON s.id=st.shift_id JOIN causes c ON c.code=st.cause_code WHERE s.date=? ORDER BY st.started_at").all(date).filter(st=>allowed.has(st.shift_id)).map(st => ({ ...st, duration_min: st.status === 'open' ? minutesBetween(st.started_at, nowISO()) : st.duration_min || 0 })),
    shifts: shifts.map((s) => {
      const hc = headcountOf(s.id);
      const ss = q("SELECT * FROM stoppages WHERE shift_id=? AND status='closed'").all(s.id);
      const lost = codes => Math.round(ss.filter(st => codes(st.cause_code)).reduce((n,st) => n + st.duration_min * st.people_affected / 60,0)*100)/100;
      return {
        ...s, headcount: hc,
        planned: ROLES.reduce((n,r) => n+(hc[r]?.planned || 0),0), present: ROLES.reduce((n,r) => n+(hc[r]?.present || 0),0),
        vehicles_done: q("SELECT COUNT(*) n FROM loadings WHERE shift_id=? AND status='finished'").get(s.id).n,
        products_loaded: q("SELECT COALESCE(SUM(qty_loaded),0) n FROM loadings WHERE shift_id=? AND status='finished'").get(s.id).n,
        people_minutes_lost: ss.reduce((n,st)=>n+st.duration_min*st.people_affected,0),
        hh_lost: lost(() => true), hh_process: lost(code => !isLabor(code) && !UNKNOWN_CODES.includes(code)),
        hh_labor: lost(code => isLabor(code)), hh_unknown: lost(code => UNKNOWN_CODES.includes(code)),
        stopped_minutes: ss.reduce((n,st) => n+(st.duration_min || 0),0), stoppages: ss.length
      };
    }),
  };
}

function reportSummary(r) {
  const n=v=>Number(v||0).toLocaleString('pt-BR',{maximumFractionDigits:1});
  return [
    `RELATÓRIO DIÁRIO DE ACOMPANHAMENTO OPERACIONAL — ${r.date.split('-').reverse().join('/')}`,
    `Empresa: ${r.filters.client||'Todas as empresas'} • Unidade: ${r.filters.unit||'Todas as unidades'}`,
    `Situação: ${r.is_partial?'em andamento':'consolidado'}`,
    `Veículos concluídos: ${r.vehicles_done} • Meta: ${r.meta_vehicles||'não informada'}`,
    `Equipe: ${r.present} presentes / ${r.planned} previstos • Faltas por função: ${r.absences}`,
    `Produtos movimentados: ${r.products_loaded}`,
    `Operações: ${r.loadings.length} registrados • ${r.loadings.filter(l=>['loading','stopped'].includes(l.status)).length} ativos • ${r.loadings.filter(l=>l.status==='interrupted').length} interrompidos`,
    `Tempo parado: ${n(r.stopped_minutes)} min • ${r.stoppages} paradas encerradas`,
    `Impacto na equipe: ${n(r.people_minutes_lost)} min-pessoa (minutos × pessoas afetadas)`,
    'O que aconteceu no dia:',
    ...r.stoppage_details.map(st=>`• ${st.vehicle_number}: ${st.label} — ${n(st.duration_min)} min, ${st.people_affected} pessoa(s) afetada(s)${st.status==='open'?' (em andamento)':''}`),
    ...(!r.stoppage_details.length?['• Nenhuma parada registrada.']:[]),
    'Principais causas por tempo parado:',
    ...[...r.pareto].sort((a,b)=>b.minutes-a.minutes).slice(0,5).map(c=>`• ${c.label}: ${n(c.minutes)} min • ${c.count} ocorrência(s)`),
    'Tempo parado soma as paradas de cada veículo, inclusive simultâneas. Paradas abertas não entram no total consolidado.',
    ...r.shifts.map(s=>`${s.unit} / ${s.shift}: ${s.vehicles_done} concluídos • ${n(s.stopped_minutes)} min parados`)
  ].join('\n');
}

require('./management')(app, db);
const systemAdmin=require('./settings')(app,db,{nowISO,assignments});

// --- Rotas ---------------------------------------------------------------
app.get('/api/health', (_req, res) => res.json({ ok: true, date: today() }));

app.get('/api/catalogs', (_req, res) => {
  res.json({
    services: q('SELECT name FROM service_types ORDER BY name').all().map(s=>s.name),
    causes: q('SELECT code, label, group_name AS "group" FROM causes ORDER BY code').all(),
    units: q("SELECT value FROM catalog_items WHERE kind='unit' ORDER BY value").all().map((r) => r.value),
    clients: q("SELECT value FROM catalog_items WHERE kind='client' ORDER BY value").all().map((r) => r.value),
    shifts: SHIFTS,
    roles: ROLES,
  });
});

app.post('/api/catalogs', (req, res) => {
  const { kind, value } = req.body || {};
  if (!['unit', 'client'].includes(kind) || !text(value,100) || !value.trim()) return res.status(400).json({ error: 'kind deve ser unit ou client e value é obrigatório.' });
  q('INSERT OR IGNORE INTO catalog_items(kind, value) VALUES (?, ?)').run(kind, value.trim());
  res.status(201).json({ ok: true });
});

app.delete('/api/catalogs/:kind/:value', (req, res) => {
  q('DELETE FROM catalog_items WHERE kind = ? AND value = ?').run(req.params.kind, req.params.value);
  res.json({ ok: true });
});

app.post('/api/catalogs/services',(req,res)=>{
  const name=req.body?.name;
  if(!text(name,80)||!name.trim())return res.status(400).json({error:'Informe o nome do serviço (até 80 caracteres).'});
  if(q('SELECT name FROM service_types WHERE name=? COLLATE NOCASE').get(name.trim()))return res.status(409).json({error:'Esse tipo de serviço já está cadastrado.'});
  q('INSERT INTO service_types(name) VALUES (?)').run(name.trim());
  res.status(201).json({name:name.trim()});
});

app.post('/api/catalogs/causes', (req,res)=>{
  const {label,group}=req.body||{};
  const groups=['Equipamentos','Armazém e produtos','Transporte','Processos','Mão de obra','Segurança','Outras'];
  if(!text(label,160)||!label.trim()||!groups.includes(group))return res.status(400).json({error:'Informe o motivo e selecione um grupo válido.'});
  if(q('SELECT code FROM causes WHERE lower(trim(label))=lower(?)').get(label.trim()))return res.status(409).json({error:'Já existe uma causa com esse nome.'});
  const next=q('SELECT MAX(CAST(code AS INTEGER)) n FROM causes').get().n+1;
  const code=String(next).padStart(2,'0');
  q('INSERT INTO causes(code,label,group_name) VALUES (?,?,?)').run(code,label.trim(),group);
  res.status(201).json({code,label:label.trim(),group});
});

app.get('/api/shifts', (req, res) => {
  const rows = req.query.date
    ? q('SELECT * FROM shifts WHERE date = ? ORDER BY created_at DESC').all(req.query.date)
    : q('SELECT * FROM shifts ORDER BY date DESC, created_at DESC LIMIT 100').all();
  res.json(rows.filter(s=>assignments.canAccess(req.user,s.id)).map((s) => ({ ...s, opened_by: s.owner_user_id?q('SELECT name FROM users WHERE id=?').get(s.owner_user_id)?.name:null, headcount: headcountOf(s.id), conferentes: assignments.assigned(s.id), active_loadings: q("SELECT COUNT(*) n FROM loadings WHERE shift_id=? AND status IN ('loading','stopped')").get(s.id).n, vehicles_done: q("SELECT COUNT(*) n FROM loadings WHERE shift_id=? AND status='finished'").get(s.id).n })));
});

app.post('/api/shifts', (req, res) => {
  const { date, client, unit, shift, supervisor, start_time, end_time, meta_vehicles } = req.body || {};
  if (!validDate(date) || !text(client,100) || !client.trim() || !text(unit,100) || !unit.trim() || !text(shift,40)) return res.status(400).json({ error: 'date, client, unit e shift são obrigatórios.' });
  if(req.user.role==='conferente'&&systemAdmin.settings().require_shift_details&&(!start_time||!end_time||start_time===end_time||!integer(meta_vehicles,1)))return res.status(400).json({error:'Informe início e término da jornada (horários diferentes) e uma meta de pelo menos 1 veículo.'});
  if (!SHIFTS.includes(shift)) return res.status(400).json({ error: 'shift deve ser Comercial, 2º Turno ou 3º Turno.' });
  if (!integer(meta_vehicles ?? 0) || !validTime(start_time) || !validTime(end_time) || !text(supervisor ?? '',100)) return res.status(400).json({error:'Confira a meta, a jornada e o supervisor.'});
  if (!q("SELECT id FROM catalog_items WHERE kind='unit' AND value=?").get(unit) || !q("SELECT id FROM catalog_items WHERE kind='client' AND value=?").get(client)) return res.status(400).json({error:'Selecione uma unidade e um cliente cadastrados.'});
  if(req.user.role!=='gestor' && req.body.conferente_ids!==undefined && (!Array.isArray(req.body.conferente_ids)||req.body.conferente_ids.some(id=>id!==req.user.id)))return res.status(403).json({error:'Seu turno fica vinculado automaticamente ao seu acesso.'});
  const team=assignments.validate(req.user.role==='gestor'?(req.body.conferente_ids ?? [req.user.id]):[req.user.id]);if(team.error)return res.status(400).json(team);
  try {
    const r = q('INSERT INTO shifts(date, client, unit, shift, supervisor, start_time, end_time, meta_vehicles, owner_user_id) VALUES (?,?,?,?,?,?,?,?,?)')
      .run(date, client, unit, shift, supervisor || '', start_time || '', end_time || '', meta_vehicles || 0, req.user.id);
    assignments.save(Number(r.lastInsertRowid),team.ids);
    res.status(201).json(q('SELECT * FROM shifts WHERE id = ?').get(r.lastInsertRowid));
  } catch (e) {
    res.status(409).json({ error: 'Você já abriu um turno para esta data, cliente, unidade e horário de turno.' });
  }
});

app.put('/api/shifts/:id', (req, res) => {
  const s = q('SELECT * FROM shifts WHERE id = ?').get(req.params.id);
  if (!s) return res.status(404).json({ error: 'Turno não encontrado.' });
  const b = req.body || {};
  if (s.status === 'closed') return res.status(400).json({error:'Turno encerrado não pode ser alterado.'});
  if ((b.status !== undefined && b.status !== 'closed') || (b.meta_vehicles !== undefined && !integer(b.meta_vehicles)) || !validTime(b.start_time) || !validTime(b.end_time) || (b.supervisor !== undefined && !text(b.supervisor,100))) return res.status(400).json({error:'Dados do turno inválidos.'});
  if (b.status === 'closed' && q("SELECT COUNT(*) n FROM loadings WHERE shift_id = ? AND status IN ('loading', 'stopped')").get(s.id).n) {
    return res.status(400).json({ error: 'Encerre os carregamentos em andamento antes de encerrar o turno.' });
  }
  q(`UPDATE shifts SET supervisor = COALESCE(?, supervisor), start_time = COALESCE(?, start_time),
     end_time = COALESCE(?, end_time), meta_vehicles = COALESCE(?, meta_vehicles),
     status = COALESCE(?, status) WHERE id = ?`)
    .run(b.supervisor ?? null, b.start_time ?? null, b.end_time ?? null,
      b.meta_vehicles ?? null, b.status ?? null, req.params.id);
  res.json(q('SELECT * FROM shifts WHERE id = ?').get(req.params.id));
});

app.delete('/api/shifts/:id', (req, res) => {
  if (q("SELECT COUNT(*) n FROM loadings WHERE shift_id=? AND status IN ('loading','stopped')").get(req.params.id).n) return res.status(400).json({error:'Encerre os carregamentos antes de excluir o turno.'});
  q('DELETE FROM shifts WHERE id = ?').run(req.params.id);
  res.json({ ok: true });
});

app.post('/api/shifts/:id/headcount', (req, res) => {
  const { role, planned, present } = req.body || {};
  const shift=q('SELECT * FROM shifts WHERE id=?').get(req.params.id);
  if (!shift) return res.status(404).json({error:'Turno não encontrado.'});
  if (shift.status !== 'open') return res.status(400).json({error:'O efetivo de um turno encerrado não pode ser alterado.'});
  if (!integer(planned) || !integer(present)) return res.status(400).json({error:'Previsto e presente devem ser números inteiros iguais ou maiores que zero.'});
  if(req.user.role!=='gestor' && shift.owner_user_id && shift.owner_user_id!==req.user.id && planned!==(q('SELECT planned FROM headcounts WHERE shift_id=? AND role=?').get(shift.id,role)?.planned||0))return res.status(403).json({error:'O efetivo previsto é definido pelo gestor. Você pode atualizar os presentes.'});
  const old=q('SELECT present FROM headcounts WHERE shift_id=? AND role=?').get(shift.id,role)?.present || 0;
  if (workforce(shift.id)-old+present < occupied(shift.id)) return res.status(400).json({error:'O efetivo não pode ficar abaixo das pessoas alocadas. Encerre os carregamentos para liberar a equipe.'});
  if (!ROLES.includes(role)) return res.status(400).json({ error: 'Função inválida. Use: ' + ROLES.join(', ') });
  q(`INSERT INTO headcounts(shift_id, role, planned, present) VALUES (?,?,?,?)
     ON CONFLICT(shift_id, role) DO UPDATE SET planned=excluded.planned, present=excluded.present`)
    .run(req.params.id, role, planned || 0, present || 0);
  res.json({ ok: true, headcount: headcountOf(req.params.id) });
});

app.post('/api/shifts/:id/loadings', (req, res) => {
  const s = q('SELECT * FROM shifts WHERE id = ?').get(req.params.id);
  if (!s) return res.status(404).json({ error: 'Turno não encontrado.' });
  if (s.status !== 'open') return res.status(400).json({ error: 'Turno encerrado. Abra um novo turno.' });
  const { vehicle_number, vehicle_type, dock, product, qty_planned, people, available_at, conferente, crew_names, service_type } = req.body || {};
  if (!text(vehicle_number,80) || !vehicle_number.trim()) return res.status(400).json({error:'Informe o contêiner ou a placa.'});
  if (!integer(people,1)) return res.status(400).json({error:'Para iniciar, informe pelo menos uma pessoa no carregamento.'});
  if (!integer(qty_planned ?? 0) || !text(dock ?? '',80) || !text(product ?? '',200) || !text(crew_names ?? '',1000) || !text(conferente ?? '',100) || !text(available_at ?? '',40) || (vehicle_type !== undefined && !['Contêiner','Carreta'].includes(vehicle_type))) return res.status(400).json({error:'Confira os dados e as quantidades do carregamento.'});
  const service=service_type??'Ovação';
  if(typeof service!=='string'||!q('SELECT name FROM service_types WHERE name=?').get(service))return res.status(400).json({error:'Selecione um tipo de serviço cadastrado.'});
  if(req.user.role==='conferente'){
    if(!service_type||!vehicle_type) return res.status(400).json({error:'Informe o tipo de serviço e de veículo.'});
    if(systemAdmin.settings().require_operation_details&&(!String(dock||'').trim()||!String(product||'').trim()||!integer(qty_planned,1)))return res.status(400).json({error:'Informe serviço, tipo de veículo, doca, produto e quantidade prevista maior que zero.'});
    if(!q('SELECT COALESCE(SUM(planned),0) n FROM headcounts WHERE shift_id=?').get(s.id).n)return res.status(400).json({error:'Informe o efetivo previsto e presente do turno antes de iniciar a operação.'});
  }
  const available=workforce(s.id)-occupied(s.id);
  if (people>available) return res.status(400).json({error:`Efetivo insuficiente: ${Math.max(0,available)} pessoa(s) disponível(is) neste turno. Lance o efetivo presente ou encerre outro carregamento.`});
  const normalized=vehicle_number.trim().toUpperCase().replace(/[^A-Z0-9]/g,'');
  if (!normalized) return res.status(400).json({error:'Informe uma placa ou número de contêiner válido.'});
  if (q("SELECT vehicle_number FROM loadings WHERE status IN ('loading','stopped')").all().some(l=>l.vehicle_number.toUpperCase().replace(/[^A-Z0-9]/g,'')===normalized)) return res.status(409).json({error:'Este veículo já possui um carregamento em andamento.'});
  const r = q(`INSERT INTO loadings(shift_id, vehicle_number, vehicle_type, dock, product,
     qty_planned, people, available_at, started_at, conferente, crew_names, conferente_user_id, service_type, status) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?, 'loading')`)
    .run(req.params.id, vehicle_number.trim(), vehicle_type || 'Contêiner', dock || '', product || '',
      qty_planned || 0, people || 0, available_at || '', nowISO(), req.user.name, String(crew_names || '').trim(), req.user.id, service);
  res.status(201).json(q('SELECT * FROM loadings WHERE id = ?').get(r.lastInsertRowid));
});

app.post('/api/loadings/:id/finish', (req, res) => {
  const l = q('SELECT * FROM loadings WHERE id = ?').get(req.params.id);
  if (!l) return res.status(404).json({ error: 'Carregamento não encontrado.' });
  if (l.status === 'finished' || l.status === 'interrupted') return res.status(400).json({ error: 'Carregamento já encerrado.' });
  if ((req.body?.status !== undefined && !['finished','interrupted'].includes(req.body.status)) || (req.body?.qty_loaded != null && !integer(req.body.qty_loaded))) return res.status(400).json({error:'Informe uma quantidade carregada inteira, igual ou maior que zero.'});
  const status = req.body?.status === 'interrupted' ? 'interrupted' : 'finished';
  if(req.user.role==='conferente'&&systemAdmin.settings().require_finish_quantity&&!integer(req.body?.qty_loaded,status==='finished'?1:0))return res.status(400).json({error:status==='finished'?'Informe a quantidade movimentada, maior que zero. Se não houve produção, selecione Interrompido.':'Informe a quantidade movimentada; use zero se nada foi movimentado.'});
  // Fecha parada aberta, se houver, para não perder o tempo parado.
  const open = q("SELECT * FROM stoppages WHERE loading_id = ? AND status = 'open'").get(l.id);
  if (open) {
    const min = minutesBetween(open.started_at, nowISO());
    q("UPDATE stoppages SET ended_at = ?, duration_min = ?, status = 'closed' WHERE id = ?").run(nowISO(), min, open.id);
  }
  q('UPDATE loadings SET finished_at = ?, status = ?, qty_loaded = COALESCE(?, qty_loaded) WHERE id = ?')
    .run(nowISO(), status, req.body?.qty_loaded ?? null, l.id);
  res.json(q('SELECT * FROM loadings WHERE id = ?').get(l.id));
});

app.post('/api/loadings/:id/stoppages', (req, res) => {
  const l = q('SELECT * FROM loadings WHERE id = ?').get(req.params.id);
  if (!l) return res.status(404).json({ error: 'Carregamento não encontrado.' });
  if (l.status !== 'loading') return res.status(400).json({ error: 'Só é possível parar um carregamento em andamento.' });
  if (!integer(req.body?.people_affected,1) || req.body.people_affected>l.people) return res.status(400).json({error:`Informe de 1 a ${l.people} pessoa(s) parada(s), dentro da equipe do carregamento.`});
  if (q("SELECT id FROM stoppages WHERE loading_id=? AND status='open'").get(l.id)) return res.status(409).json({error:'Este carregamento já possui uma parada aberta.'});
  const cause = q('SELECT * FROM causes WHERE code = ?').get(String(req.body?.cause_code || '').padStart(2, '0'));
  if (!cause) return res.status(400).json({ error: 'Selecione uma causa de parada cadastrada.' });
  const r = q(`INSERT INTO stoppages(loading_id, shift_id, cause_code, people_affected, started_at)
     VALUES (?,?,?,?,?)`).run(l.id, l.shift_id, cause.code, req.body?.people_affected || 0, nowISO());
  q("UPDATE loadings SET status = 'stopped' WHERE id = ?").run(l.id);
  res.status(201).json(q('SELECT * FROM stoppages WHERE id = ?').get(r.lastInsertRowid));
});

app.post('/api/stoppages/:id/end', (req, res) => {
  const st = q('SELECT * FROM stoppages WHERE id = ?').get(req.params.id);
  if (!st) return res.status(404).json({ error: 'Parada não encontrada.' });
  if (st.status !== 'open') return res.status(400).json({ error: 'Parada já encerrada.' });
  const end = nowISO();
  q("UPDATE stoppages SET ended_at = ?, duration_min = ?, status = 'closed' WHERE id = ?")
    .run(end, minutesBetween(st.started_at, end), st.id);
  q("UPDATE loadings SET status = 'loading' WHERE id = ? AND status = 'stopped'").run(st.loading_id);
  res.json(q('SELECT * FROM stoppages WHERE id = ?').get(st.id));
});

app.get('/api/live', (req, res) => {
  const date = today();
  const shifts = q("SELECT * FROM shifts WHERE date = ? ORDER BY unit").all(date).filter(s=>assignments.canAccess(req.user,s.id));
  const out = { date, updated_at: nowISO(), shifts: [] };
  for (const s of shifts) {
    const hc = headcountOf(s.id);
    const present = ROLES.reduce((a, r) => a + (hc[r]?.present || 0), 0);
    const loadings = q('SELECT * FROM loadings WHERE shift_id = ? ORDER BY started_at').all(s.id);
    const items = loadings.map((l) => {
      const open = q("SELECT s.*, c.label, c.group_name FROM stoppages s JOIN causes c ON c.code = s.cause_code WHERE s.loading_id = ? AND s.status = 'open'").get(l.id);
      return {
        ...l,
        stoppage_count: q('SELECT COUNT(*) n FROM stoppages WHERE loading_id = ?').get(l.id).n,
        stopped_min: q('SELECT * FROM stoppages WHERE loading_id = ?').all(l.id).reduce((sum, st) => sum + (st.status === 'open' ? minutesBetween(st.started_at, nowISO()) : st.duration_min || 0), 0),
        elapsed_min: minutesBetween(l.started_at, l.finished_at || nowISO()),
        open_stoppage: open ? { ...open, elapsed_min: minutesBetween(open.started_at, nowISO()) } : null,
      };
    });
    out.shifts.push({
      ...s, conferentes: assignments.assigned(s.id), present, allocated: occupied(s.id), available_people: Math.max(0,present-occupied(s.id)), planned: ROLES.reduce((a, r) => a + (hc[r]?.planned || 0), 0),
      loading: items.filter((i) => i.status === 'loading'),
      stopped: items.filter((i) => i.status === 'stopped'),
      finished: items.filter((i) => i.status === 'finished' || i.status === 'interrupted'),
    });
  }
  res.json(out);
});

app.get('/api/report', (req, res) => {
  if(req.user.role!=='gestor')return res.status(403).json({error:'Relatório disponível apenas para gestores.'});
  const date = req.query.date || today();
  if (!validDate(date)) return res.status(400).json({error:"Data inválida."});
  if(['client','unit'].some(k=>req.query[k]!==undefined&&(typeof req.query[k]!=='string'||req.query[k].length>100)))return res.status(400).json({error:'Filtro inválido.'});
  const r = buildReport(date,req.user,req.query);
  res.json({ ...r, summary: reportSummary(r) });
});

// --- Frontend estático (mesma pasta do projeto) --------------------------
app.use(express.static(path.join(__dirname, '..', 'frontend')));

// --- Erros ----------------------------------------------------------------
app.use((err, _req, res, _next) => {
  if (err.type === "entity.parse.failed") return res.status(400).json({error:"JSON inválido."});
  if (err.type === "entity.too.large") return res.status(413).json({error:"Corpo da requisição acima de 1 MB."});
  logger.write('error','http.error',{...logger.requestContext(_req),...logger.errorInfo(err)});
  res.status(500).json({ error: 'Erro interno do servidor.' });
});

if(process.env.DATABASE_URL)db.exec('COMMIT');
const server = app.listen(PORT, () => {
  console.log(`RDAO Tempo Real rodando em http://localhost:${server.address().port}`);
  console.log(process.env.DATABASE_URL?'Banco PostgreSQL conectado.':`Banco SQLite: ${DB_PATH}`);
  logger.write('info','server.ready',{port:server.address().port,database:process.env.DATABASE_URL?'postgresql':'sqlite'});
});

module.exports = app;
