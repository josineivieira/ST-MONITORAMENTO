'use strict';
const DAY=86400000;
const round=n=>Math.round((n+Number.EPSILON)*100)/100;
const pct=(a,b)=>b?round(a/b*100):null;
const labor=code=>['18','19','20','21'].includes(code);
const classify=(code,causes={})=>code==='24'?'unknown':(causes[code]?.group_name?causes[code].group_name==='Mão de obra':labor(code))?'labor':'process';
const validDate=s=>typeof s==='string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s)) && new Date(s).toISOString().slice(0,10)===s;
const iso=n=>new Date(n).toISOString().slice(0,10);
function aggregate(shifts,loadings,stops,headcounts,causes,now=Date.now()) {
  const ids=new Set(shifts.map(s=>s.id));
  loadings=loadings.filter(l=>ids.has(l.shift_id));stops=stops.filter(s=>ids.has(s.shift_id));headcounts=headcounts.filter(h=>ids.has(h.shift_id));
  const byShift=rows=>{const map=new Map();for(const r of rows){if(!map.has(r.shift_id))map.set(r.shift_id,[]);map.get(r.shift_id).push(r);}return map;};
  const teamByShift=byShift(headcounts),loadsByShift=byShift(loadings),stopsByShift=byShift(stops);
  const t={shifts:shifts.length,open_shifts:0,meta:0,done:0,targeted_done:0,gap:0,products:0,planned:0,present:0,absences:0,hh_available:0,hh_lost:0,hh_process:0,hh_labor:0,hh_unknown:0,stoppages:0,stopped_minutes:0,people_minutes_lost:0,active:0,interrupted:0,open_stoppages:0,open_hh:0,estimated_shifts:0,without_target:0,without_headcount:0,invalid_staffing:0,inconsistent_capacity:0};
  for(const s of shifts){
    const team=teamByShift.get(s.id)||[];
    const present=team.reduce((n,h)=>n+h.present,0);
    t.planned+=team.reduce((n,h)=>n+h.planned,0);t.present+=present;t.absences+=team.reduce((n,h)=>n+Math.max(0,h.planned-h.present),0);
    const finished=(loadsByShift.get(s.id)||[]).filter(l=>l.status==='finished');
    if(s.meta_vehicles>0){t.meta+=s.meta_vehicles;t.targeted_done+=finished.length;t.gap+=Math.max(0,s.meta_vehicles-finished.length);}else t.without_target++;
    if(s.status==='open')t.open_shifts++;
    let hours=8;
    if(!s.start_time||!s.end_time)t.estimated_shifts++;
    else{const m=v=>{const [h,m]=v.split(':').map(Number);return h*60+m;};let d=m(s.end_time)-m(s.start_time);if(d<=0)d+=1440;hours=d/60;}
    t.hh_available+=present*hours;
    if(!present)t.without_headcount++;
    const loss=(stopsByShift.get(s.id)||[]).filter(x=>x.status==='closed').reduce((n,x)=>n+(x.duration_min||0)*x.people_affected/60,0);
    if(loss>present*hours+.01)t.inconsistent_capacity++;
  }
  const byCause=new Map();
  for(const l of loadings){
    if(l.status==='finished'){t.done++;t.products+=l.qty_loaded;}
    if(['loading','stopped'].includes(l.status))t.active++;
    if(l.status==='interrupted')t.interrupted++;
    if(l.people<1)t.invalid_staffing++;
  }
  for(const st of stops){
    if(st.status==='open'){t.open_stoppages++;t.open_hh+=Math.max(0,(now-new Date(st.started_at).getTime())/3600000)*st.people_affected;continue;}
    const minutes=st.duration_min||0,hh=minutes/60*st.people_affected;
    t.people_minutes_lost+=minutes*st.people_affected;t.hh_lost+=hh;t['hh_'+classify(st.cause_code,causes)]+=hh;t.stoppages++;t.stopped_minutes+=minutes;
    const c=byCause.get(st.cause_code)||{code:st.cause_code,label:causes[st.cause_code]?.label||st.cause_code,group:causes[st.cause_code]?.group_name||'Outras',kind:classify(st.cause_code,causes),count:0,hh:0,minutes:0,people_minutes:0};
    c.people_minutes+=minutes*st.people_affected;c.hh+=hh;c.count++;c.minutes+=minutes;byCause.set(c.code,c);
  }
  t.attainment=pct(t.targeted_done,t.meta);t.loss_rate=pct(t.hh_lost,t.hh_available);t.coverage=pct(t.present,t.planned);
  t.hh_productive=Math.max(0,t.hh_available-t.hh_lost);t.productivity=t.hh_productive&& !t.inconsistent_capacity ? round(t.products/t.hh_productive):null;
  const cycles=loadings.filter(l=>l.status==='finished'&&l.finished_at).map(l=>Math.max(0,(new Date(l.finished_at)-new Date(l.started_at))/60000));
  t.cycle_minutes=cycles.length?round(cycles.reduce((a,b)=>a+b,0)/cycles.length):null;
  let cumulative=0;
  const pareto=[...byCause.values()].sort((a,b)=>b.hh-a.hh||b.count-a.count).map(c=>{const before=cumulative;cumulative+=c.hh;return{...c,hh:round(c.hh),pct:pct(c.hh,t.hh_lost)||0,cumulative:pct(cumulative,t.hh_lost)||0,priority:t.hh_lost>0&&before/t.hh_lost<.8};});
  for(const k of Object.keys(t))if(typeof t[k]==='number')t[k]=round(t[k]);
  const services=[...new Set(loadings.map(l=>l.service_type||'Ovação'))].map(name=>{
    const ops=loadings.filter(l=>(l.service_type||'Ovação')===name),opIds=new Set(ops.map(l=>l.id));
    return {name,total:ops.length,done:ops.filter(l=>l.status==='finished').length,active:ops.filter(l=>['loading','stopped'].includes(l.status)).length,products:ops.filter(l=>l.status==='finished').reduce((n,l)=>n+l.qty_loaded,0),stopped_minutes:stops.filter(st=>st.status==='closed'&&opIds.has(st.loading_id)).reduce((n,st)=>n+(st.duration_min||0),0)};
  });
  return {totals:t,pareto,services};
}
module.exports=function installManagement(app,db){
  const q=sql=>db.prepare(sql);
  db.exec(`CREATE TABLE IF NOT EXISTS management_actions(
    id INTEGER PRIMARY KEY, title TEXT NOT NULL, owner TEXT NOT NULL, due_date TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'open' CHECK(status IN ('open','doing','done')),
    cause_code TEXT REFERENCES causes(code), unit TEXT NOT NULL DEFAULT '', notes TEXT NOT NULL DEFAULT '',
    created_by INTEGER NOT NULL REFERENCES users(id), created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);`);
  const manager=(req,res,next)=>req.user?.role==='gestor'?next():res.status(403).json({error:'Área exclusiva da gerência.'});
  function report(filters){
    const {from,to,unit='',client='',shift=''}=filters;
    if(!validDate(from)||!validDate(to)||from>to||(Date.parse(to)-Date.parse(from))/DAY>92)throw new Error('Selecione um período válido de até 93 dias.');
    for(const v of [unit,client,shift])if(typeof v!=='string'||v.length>100)throw new Error('Filtro inválido.');
    const days=Math.round((Date.parse(to)-Date.parse(from))/DAY)+1;
    const previousTo=iso(Date.parse(from)-DAY),previousFrom=iso(Date.parse(from)-days*DAY);
    const all=q('SELECT * FROM shifts WHERE date BETWEEN ? AND ? ORDER BY date,unit').all(previousFrom,to).filter(s=>(!unit||s.unit===unit)&&(!client||s.client===client)&&(!shift||s.shift===shift));
    const loadings=q('SELECT l.* FROM loadings l JOIN shifts s ON s.id=l.shift_id WHERE s.date BETWEEN ? AND ?').all(previousFrom,to);
    const stops=q('SELECT st.* FROM stoppages st JOIN shifts s ON s.id=st.shift_id WHERE s.date BETWEEN ? AND ?').all(previousFrom,to);
    const hc=q('SELECT h.* FROM headcounts h JOIN shifts s ON s.id=h.shift_id WHERE s.date BETWEEN ? AND ?').all(previousFrom,to);
    const causes=Object.fromEntries(q('SELECT * FROM causes').all().map(c=>[c.code,c]));
    const summarize=rows=>aggregate(rows,loadings,stops,hc,causes);
    const current=all.filter(s=>s.date>=from),previous=summarize(all.filter(s=>s.date<from));
    const result=summarize(current);
    const groups=key=>[...new Set(current.map(s=>s[key]))].map(value=>({name:value,...summarize(current.filter(s=>s[key]===value)).totals})).sort((a,b)=>b.hh_lost-a.hh_lost);
    const trend=Array.from({length:days},(_,i)=>{const date=iso(Date.parse(from)+i*DAY);return {date,...summarize(current.filter(s=>s.date===date)).totals};});
    const alerts=[];const t=result.totals;
    if(t.open_shifts)alerts.push({level:'info',text:`${t.open_shifts} turno(s) aberto(s): resultado parcial. A jornada completa ainda entra na capacidade de referência.`});
    if(t.without_target)alerts.push({level:'warning',text:`${t.without_target} turno(s) sem meta. Seus veículos são exibidos no realizado total, mas ficam fora do percentual de cumprimento.`});
    if(t.estimated_shifts)alerts.push({level:'warning',text:`${t.estimated_shifts} turno(s) com jornada estimada em 8h. A capacidade da equipe depende dessa estimativa.`});
    if(t.without_headcount)alerts.push({level:'warning',text:`${t.without_headcount} turno(s) sem efetivo presente informado.`});
    if(t.open_stoppages)alerts.push({level:'info',text:`${t.open_stoppages} parada(s) aberta(s), com ${Math.round(t.open_hh*60)} min-pessoa em andamento; ainda não incluídas nas perdas consolidadas.`});
    if(t.hh_unknown)alerts.push({level:'warning',text:`${Math.round(t.hh_unknown*60)} min-pessoa sem causa identificada. Revise a classificação antes de concluir sobre as perdas.`});
    if(t.inconsistent_capacity)alerts.push({level:'warning',text:`${t.inconsistent_capacity} turno(s) com perda superior à capacidade registrada. A produtividade foi suprimida até a conferência dos dados.`});
    if(t.invalid_staffing)alerts.push({level:'warning',text:`${t.invalid_staffing} carregamento(s) histórico(s) sem equipe registrada; a análise de pessoas pode estar incompleta.`});
    const suggestions={Equipamentos:'Validar disponibilidade e condição dos equipamentos com a manutenção e a operação.', 'Armazém e produtos':'Revisar separação, endereçamento e abastecimento da doca.', Transporte:'Alinhar programação, manobra e disponibilidade de veículos.', Processos:'Revisar liberação, conferência e etapas administrativas.', 'Mão de obra':'Conferir dimensionamento e evidências da parada com a liderança.', Segurança:'Revisar a ocorrência com a equipe de segurança.',Outras:'Detalhar a causa e validar a classificação da perda.'};
    return {...result,filters:{from,to,unit,client,shift},previous:{from:previousFrom,to:previousTo,...previous.totals},trend,units:groups('unit'),clients:groups('client'),shifts:groups('shift'),alerts,priorities:result.pareto.filter(c=>c.priority).slice(0,5).map(c=>({...c,suggestion:suggestions[c.group]||suggestions.Outras})),generated_at:new Date().toISOString()};
  }
  app.get('/api/management',manager,(req,res)=>{try{res.json(report(req.query));}catch(e){if(/período|Filtro/.test(e.message))return res.status(400).json({error:e.message});throw e;}});
  app.get('/api/management.xlsx',manager,async(req,res,next)=>{
    try{
      const data=report(req.query);
      const units=new Set(data.units.map(u=>u.name));
      const actions=q('SELECT * FROM management_actions ORDER BY due_date,id').all().filter(a=>!a.unit||(!data.filters.unit&&!data.filters.client)||units.has(a.unit)||a.unit===data.filters.unit);
      const {buildManagementWorkbook}=require('./management-excel');
      const buffer=await buildManagementWorkbook(data,actions).xlsx.writeBuffer();
      res.set('Content-Type','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      res.set('Content-Disposition',`attachment; filename="st-gerencial-${data.filters.from}-${data.filters.to}.xlsx"`);
      res.send(Buffer.from(buffer));
    }catch(err){if(/período|Filtro/.test(err.message))return res.status(400).json({error:err.message});next(err);}
  });
  app.get('/api/actions',manager,(req,res)=>{
    const rows=q('SELECT a.*,u.name AS created_by_name FROM management_actions a JOIN users u ON u.id=a.created_by ORDER BY CASE WHEN a.status=\'done\' THEN 1 ELSE 0 END,a.due_date,a.id DESC').all();
    res.json(rows.filter(a=>!req.query.unit||a.unit===req.query.unit||a.unit===''));
  });
  app.post('/api/actions',manager,(req,res)=>{
    const b=req.body||{};
    if(!['title','owner'].every(k=>typeof b[k]==='string'&&b[k].trim().length>=2&&b[k].length<=200)||!validDate(b.due_date)||typeof(b.notes??'')!=='string'||(b.notes||'').length>2000||typeof(b.unit??'')!=='string'||(b.unit||'').length>100)return res.status(400).json({error:'Informe ação, responsável e prazo válidos.'});
    const cause=b.cause_code||null;
    if(cause&&!q('SELECT code FROM causes WHERE code=?').get(cause))return res.status(400).json({error:'Causa inválida.'});
    const r=q('INSERT INTO management_actions(title,owner,due_date,cause_code,unit,notes,created_by) VALUES (?,?,?,?,?,?,?)').run(b.title.trim(),b.owner.trim(),b.due_date,cause,b.unit||'',b.notes||'',req.user.id);
    res.status(201).json(q('SELECT * FROM management_actions WHERE id=?').get(r.lastInsertRowid));
  });
  app.put('/api/actions/:id',manager,(req,res)=>{
    const a=q('SELECT * FROM management_actions WHERE id=?').get(req.params.id);if(!a)return res.status(404).json({error:'Ação não encontrada.'});
    const b=req.body||{},next={...a,...Object.fromEntries(['title','owner','due_date','status','cause_code','unit','notes'].filter(k=>b[k]!==undefined).map(k=>[k,b[k]]))};
    if(!['open','doing','done'].includes(next.status)||!['title','owner'].every(k=>typeof next[k]==='string'&&next[k].trim().length>=2&&next[k].length<=200)||!validDate(next.due_date)||typeof next.notes!=='string'||next.notes.length>2000||typeof next.unit!=='string'||next.unit.length>100)return res.status(400).json({error:'Confira ação, responsável, prazo e status.'});
    const cause=next.cause_code||null;if(cause&&!q('SELECT code FROM causes WHERE code=?').get(cause))return res.status(400).json({error:'Causa inválida.'});
    q('UPDATE management_actions SET title=?,owner=?,due_date=?,status=?,cause_code=?,unit=?,notes=?,updated_at=CURRENT_TIMESTAMP WHERE id=?').run(next.title.trim(),next.owner.trim(),next.due_date,next.status,cause,next.unit,next.notes,a.id);
    res.json({ok:true});
  });
  return {report};
};
module.exports.aggregate=aggregate;
