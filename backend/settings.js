'use strict';
const crypto=require('node:crypto');
const layout=require('./layout');
const screenComponents=require('./screen-components');
module.exports=function installSettings(app,db,{nowISO,assignments}){
  const q=s=>db.prepare(s),error=(status,message)=>Object.assign(new Error(message),{status});
  const text=(s,max=200)=>typeof s==='string'&&s.trim().length>0&&s.length<=max;
  const integer=(v,min=0)=>Number.isSafeInteger(v)&&v>=min&&v<=1000000000;
  const groups=['Equipamentos','Armazém e produtos','Transporte','Processos','Mão de obra','Segurança','Outras'];
  db.exec(`CREATE TABLE IF NOT EXISTS system_settings(id INTEGER PRIMARY KEY CHECK(id=1),name TEXT NOT NULL,poll_seconds INTEGER NOT NULL DEFAULT 15);
    INSERT OR IGNORE INTO system_settings(id,name) VALUES(1,'Relatório Diário de Acompanhamento Operacional');
    CREATE TABLE IF NOT EXISTS admin_changes(id INTEGER PRIMARY KEY,user_id INTEGER NOT NULL REFERENCES users(id),entity TEXT NOT NULL,entity_id TEXT NOT NULL,action TEXT NOT NULL,reason TEXT NOT NULL,before_json TEXT,after_json TEXT,created_at TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS custom_screens(id INTEGER PRIMARY KEY,title TEXT NOT NULL,description TEXT NOT NULL DEFAULT '',fields_json TEXT NOT NULL,published INTEGER NOT NULL DEFAULT 0,created_at TEXT NOT NULL,updated_at TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS custom_entries(id INTEGER PRIMARY KEY,screen_id INTEGER NOT NULL REFERENCES custom_screens(id) ON DELETE CASCADE,values_json TEXT NOT NULL,created_by INTEGER NOT NULL REFERENCES users(id),created_at TEXT NOT NULL,updated_at TEXT NOT NULL);`);
  for(const name of ['cancelled_at','cancellation_reason'])if(!q('PRAGMA table_info(loadings)').all().some(c=>c.name===name))db.exec(`ALTER TABLE loadings ADD COLUMN ${name} TEXT NOT NULL DEFAULT ''`);
  for(const name of ['require_shift_details','require_operation_details','require_finish_quantity'])if(!q('PRAGMA table_info(system_settings)').all().some(c=>c.name===name))db.exec(`ALTER TABLE system_settings ADD COLUMN ${name} INTEGER NOT NULL DEFAULT 1`);
  if(!q('PRAGMA table_info(system_settings)').all().some(c=>c.name==='layout_json'))db.exec("ALTER TABLE system_settings ADD COLUMN layout_json TEXT NOT NULL DEFAULT '{}'");
  if(!q('PRAGMA table_info(custom_screens)').all().some(c=>c.name==='ui_json'))db.exec("ALTER TABLE custom_screens ADD COLUMN ui_json TEXT NOT NULL DEFAULT '{}'");
  const tx=fn=>{db.exec('BEGIN IMMEDIATE');try{const r=fn();db.exec('COMMIT');return r;}catch(e){db.exec('ROLLBACK');throw e;}};
  const audit=(req,entity,id,action,before,after)=>q('INSERT INTO admin_changes(user_id,entity,entity_id,action,reason,before_json,after_json,created_at) VALUES (?,?,?,?,?,?,?,?)').run(req.user.id,entity,String(id),action,String(req.body?.reason||'Alteração administrativa').slice(0,500),before?JSON.stringify(before):null,after?JSON.stringify(after):null,nowISO());
  const route=(method,path,fn)=>app[method]('/api/admin'+path,(req,res,next)=>{
    if(req.user.role!=='gestor')return res.status(403).json({error:'Configurações exclusivas do gestor.'});
    try{const result=fn(req);res.json(result??{ok:true});}catch(e){if(e.status)return res.status(e.status).json({error:e.message});if(e.code?.startsWith('ERR_SQLITE_CONSTRAINT')||['23505','23503','23514','23502'].includes(e.code)||/UNIQUE constraint|FOREIGN KEY constraint/.test(e.message))return res.status(409).json({error:'Já existe um registro com esses dados ou há vínculos que impedem a alteração.'});next(e);}
  });
  const settings=()=>{const s=q('SELECT name,poll_seconds,require_shift_details,require_operation_details,require_finish_quantity,layout_json FROM system_settings WHERE id=1').get();for(const k of ['require_shift_details','require_operation_details','require_finish_quantity'])s[k]=!!s[k];s.layout={...layout.defaults(),...JSON.parse(s.layout_json)};delete s.layout_json;return s;};
  app.get('/api/preferences',(_req,res)=>res.json({...settings(),layout_definitions:layout.definitions}));
  route('get','/layout',()=>({layout:settings().layout,definitions:layout.definitions}));
  route('put','/layout',req=>{let data;try{data=layout.validate(req.body);}catch(e){throw error(400,e.message);}return tx(()=>{const before=settings().layout;q('UPDATE system_settings SET layout_json=? WHERE id=1').run(JSON.stringify(data));audit(req,'layout',1,'update',before,data);return data;});});
  route('get','/overview',()=>({settings:settings(),counts:{operations:q('SELECT COUNT(*) n FROM loadings').get().n,shifts:q('SELECT COUNT(*) n FROM shifts').get().n,users:q('SELECT COUNT(*) n FROM users').get().n,screens:q('SELECT COUNT(*) n FROM custom_screens').get().n},catalogs:{units:q("SELECT id,value FROM catalog_items WHERE kind='unit' ORDER BY value").all(),clients:q("SELECT id,value FROM catalog_items WHERE kind='client' ORDER BY value").all(),services:q('SELECT name FROM service_types ORDER BY name').all(),causes:q('SELECT code,label,group_name FROM causes ORDER BY code').all()},screens:q('SELECT * FROM custom_screens ORDER BY title').all().map(screen)}));
  route('put','/preferences',req=>{
    const b=req.body||{};if(!text(b.name,120)||!integer(b.poll_seconds,5)||b.poll_seconds>120)throw error(400,'Informe o nome do sistema e atualização de 5 a 120 segundos.');
    const before=settings(),keys=['require_shift_details','require_operation_details','require_finish_quantity'];if(keys.some(k=>b[k]!==undefined&&typeof b[k]!=='boolean'))throw error(400,'Regras de obrigatoriedade inválidas.');
    return tx(()=>{q('UPDATE system_settings SET name=?,poll_seconds=?,require_shift_details=?,require_operation_details=?,require_finish_quantity=? WHERE id=1').run(b.name.trim(),b.poll_seconds,...keys.map(k=>(b[k]??before[k])?1:0));audit(req,'settings',1,'update',before,settings());return settings();});
  });
  route('put','/catalog/:kind/:id',req=>tx(()=>{
    const {kind,id}=req.params,b=req.body||{};if(!['unit','client'].includes(kind)||!text(b.value,100))throw error(400,'Nome de cadastro inválido.');
    const old=q('SELECT * FROM catalog_items WHERE kind=? AND id=?').get(kind,id);if(!old)throw error(404,'Cadastro não encontrado.');
    q('UPDATE catalog_items SET value=? WHERE id=?').run(b.value.trim(),old.id);
    const column=kind==='unit'?'unit':'client';q(`UPDATE shifts SET ${column}=? WHERE ${column}=?`).run(b.value.trim(),old.value);
    if(kind==='unit')q('UPDATE management_actions SET unit=? WHERE unit=?').run(b.value.trim(),old.value);
    audit(req,kind,id,'rename',old,{value:b.value.trim()});
  }));
  route('delete','/catalog/:kind/:id',req=>tx(()=>{
    const {kind,id}=req.params;if(!['unit','client'].includes(kind))throw error(400,'Cadastro inválido.');
    const old=q('SELECT * FROM catalog_items WHERE kind=? AND id=?').get(kind,id);if(!old)throw error(404,'Cadastro não encontrado.');
    if(q(`SELECT id FROM shifts WHERE ${kind==='unit'?'unit':'client'}=? LIMIT 1`).get(old.value)||(kind==='unit'&&q('SELECT id FROM management_actions WHERE unit=? LIMIT 1').get(old.value)))throw error(409,'Este cadastro está em uso. Edite o nome para manter os vínculos.');
    q('DELETE FROM catalog_items WHERE id=?').run(id);audit(req,kind,id,'delete',old,null);
  }));
  route('put','/services/:name',req=>tx(()=>{
    const old=req.params.name,name=req.body?.name;if(!text(name,80))throw error(400,'Informe o nome do serviço.');
    if(!q('SELECT name FROM service_types WHERE name=?').get(old))throw error(404,'Serviço não encontrado.');
    q('UPDATE service_types SET name=? WHERE name=?').run(name.trim(),old);q('UPDATE loadings SET service_type=? WHERE service_type=?').run(name.trim(),old);audit(req,'service',old,'rename',{name:old},{name:name.trim()});
  }));
  route('delete','/services/:name',req=>tx(()=>{
    const name=req.params.name;if(['Ovação','Desova'].includes(name))throw error(409,'Os serviços iniciais são mantidos como referência. Você pode editar o nome.');
    if(q('SELECT id FROM loadings WHERE service_type=? LIMIT 1').get(name))throw error(409,'Serviço em uso por operações.');
    q('DELETE FROM service_types WHERE name=?').run(name);audit(req,'service',name,'delete',{name},null);
  }));
  route('put','/causes/:code',req=>tx(()=>{
    const old=q('SELECT * FROM causes WHERE code=?').get(req.params.code),b=req.body||{};if(!old)throw error(404,'Causa não encontrada.');
    if(!text(b.label,160)||!groups.includes(b.group))throw error(400,'Informe o motivo e um grupo válido.');
    q('UPDATE causes SET label=?,group_name=? WHERE code=?').run(b.label.trim(),b.group,old.code);audit(req,'cause',old.code,'update',old,b);
  }));
  route('delete','/causes/:code',req=>tx(()=>{
    const code=req.params.code;if(Number(code)<=25)throw error(409,'As causas iniciais podem ser editadas, mas não excluídas.');
    if(q('SELECT id FROM stoppages WHERE cause_code=? LIMIT 1').get(code)||q('SELECT id FROM management_actions WHERE cause_code=? LIMIT 1').get(code))throw error(409,'Esta causa está em uso por paradas ou ações.');
    const old=q('SELECT * FROM causes WHERE code=?').get(code);q('DELETE FROM causes WHERE code=?').run(code);audit(req,'cause',code,'delete',old,null);
  }));
  route('get','/operations',req=>{
    const {date='',client='',unit='',status='',search=''}=req.query;
    if([date,client,unit,status,search].some(v=>typeof v!=='string'||v.length>120))throw error(400,'Filtro inválido.');
    const offset=Number(req.query.offset||0);if(!integer(offset))throw error(400,'Página inválida.');
    const where="WHERE (?='' OR s.date=?) AND (?='' OR s.client=?) AND (?='' OR s.unit=?) AND (?='' OR l.status=?) AND (?='' OR l.vehicle_number LIKE ? OR l.conferente LIKE ?)";
    const args=[date,date,client,client,unit,unit,status,status,search,'%'+search+'%','%'+search+'%'];
    return {total:q('SELECT COUNT(*) n FROM loadings l JOIN shifts s ON s.id=l.shift_id '+where).get(...args).n,rows:q('SELECT l.*,s.date,s.unit,s.client,s.shift FROM loadings l JOIN shifts s ON s.id=l.shift_id '+where+' ORDER BY l.id DESC LIMIT 50 OFFSET ?').all(...args,offset)};
  });
  route('get','/operations/:id',req=>{
    const l=q('SELECT l.*,s.date,s.client,s.unit,s.shift FROM loadings l JOIN shifts s ON s.id=l.shift_id WHERE l.id=?').get(req.params.id);if(!l)throw error(404,'Operação não encontrada.');return {...l,stoppages:q('SELECT * FROM stoppages WHERE loading_id=? ORDER BY id').all(l.id)};
  });
  route('put','/operations/:id',req=>tx(()=>{
    const l=q('SELECT * FROM loadings WHERE id=?').get(req.params.id),b=req.body||{};if(!l)throw error(404,'Operação não encontrada.');
    if(!text(b.reason,500)||!text(b.vehicle_number,80)||!text(b.dock,80)||!text(b.product,200)||!['Carreta','Contêiner'].includes(b.vehicle_type)||!integer(b.qty_planned)||!integer(b.qty_loaded)||!integer(b.people,1)||!q('SELECT name FROM service_types WHERE name=?').get(b.service_type))throw error(400,'Confira os campos da operação e informe o motivo da correção.');
    const norm=v=>v.toUpperCase().replace(/[^A-Z0-9]/g,'');if(!norm(b.vehicle_number))throw error(400,'Identificação de veículo inválida.');
    if(['loading','stopped'].includes(l.status)){
      if(q("SELECT id,vehicle_number FROM loadings WHERE id<>? AND status IN ('loading','stopped')").all(l.id).some(x=>norm(x.vehicle_number)===norm(b.vehicle_number)))throw error(409,'O veículo já tem outra operação ativa.');
      const present=q('SELECT COALESCE(SUM(present),0) n FROM headcounts WHERE shift_id=?').get(l.shift_id).n,allocated=q("SELECT COALESCE(SUM(people),0) n FROM loadings WHERE shift_id=? AND id<>? AND status IN ('loading','stopped')").get(l.shift_id,l.id).n;
      if(b.people>present-allocated)throw error(409,'A equipe informada supera o efetivo disponível.');
    }
    if(q('SELECT id FROM stoppages WHERE loading_id=? AND people_affected>? LIMIT 1').get(l.id,b.people))throw error(409,'Há paradas com mais pessoas afetadas que a equipe informada.');
    q('UPDATE loadings SET vehicle_number=?,vehicle_type=?,service_type=?,dock=?,product=?,qty_planned=?,qty_loaded=?,people=?,crew_names=? WHERE id=?').run(b.vehicle_number.trim().toUpperCase(),b.vehicle_type,b.service_type,b.dock.trim(),b.product.trim(),b.qty_planned,b.qty_loaded,b.people,String(b.crew_names||'').slice(0,1000),l.id);
    audit(req,'operation',l.id,'update',l,q('SELECT * FROM loadings WHERE id=?').get(l.id));
  }));
  route('post','/operations/:id/cancel',req=>tx(()=>{
    const l=q('SELECT * FROM loadings WHERE id=?').get(req.params.id);if(!l)throw error(404,'Operação não encontrada.');if(!['loading','stopped'].includes(l.status))throw error(409,'Somente operações em andamento podem ser canceladas.');if(!text(req.body?.reason,500))throw error(400,'Informe o motivo do cancelamento.');
    const now=nowISO();for(const st of q("SELECT * FROM stoppages WHERE loading_id=? AND status='open'").all(l.id)){const minutes=Math.max(0,Math.round((new Date(now)-new Date(st.started_at))/60000));q("UPDATE stoppages SET status='closed',ended_at=?,duration_min=? WHERE id=?").run(now,minutes,st.id);}
    q("UPDATE loadings SET status='interrupted',finished_at=?,cancelled_at=?,cancellation_reason=? WHERE id=?").run(now,now,req.body.reason.trim(),l.id);audit(req,'operation',l.id,'cancel',l,q('SELECT * FROM loadings WHERE id=?').get(l.id));
  }));
  route('delete','/operations/:id',req=>tx(()=>{
    const l=q('SELECT * FROM loadings WHERE id=?').get(req.params.id);if(!l)throw error(404,'Operação não encontrada.');if(!text(req.body?.reason,500)||req.body.confirm!==l.vehicle_number)throw error(400,'Informe o motivo e digite a identificação exata do veículo para excluir.');
    audit(req,'operation',l.id,'delete',{...l,stoppages:q('SELECT * FROM stoppages WHERE loading_id=?').all(l.id)},null);q('DELETE FROM loadings WHERE id=?').run(l.id);
  }));
  route('put','/stoppages/:id',req=>tx(()=>{
    const st=q('SELECT * FROM stoppages WHERE id=?').get(req.params.id),b=req.body||{};if(!st)throw error(404,'Parada não encontrada.');if(st.status!=='closed')throw error(409,'Retome ou cancele a operação antes de corrigir uma parada aberta.');
    const l=q('SELECT * FROM loadings WHERE id=?').get(st.loading_id);if(!q('SELECT code FROM causes WHERE code=?').get(b.cause_code)||!integer(b.people_affected,1)||b.people_affected>l.people||!integer(b.duration_min)||!text(b.reason,500))throw error(400,'Confira causa, pessoas, duração e motivo.');
    const end=new Date(new Date(st.started_at).getTime()+b.duration_min*60000);if(!Number.isFinite(end.getTime())||end.getTime()>Date.now()+60000||(l.finished_at&&end>new Date(l.finished_at)))throw error(400,'A duração supera o fim da operação ou o horário atual.');
    if(q('SELECT * FROM stoppages WHERE loading_id=? AND id<>?').all(l.id,st.id).some(other=>new Date(st.started_at)<new Date(other.ended_at||nowISO())&&new Date(other.started_at)<end))throw error(409,'A duração informada sobrepõe outra parada da mesma operação.');
    const pad=n=>String(n).padStart(2,'0'),ended=`${end.getFullYear()}-${pad(end.getMonth()+1)}-${pad(end.getDate())}T${pad(end.getHours())}:${pad(end.getMinutes())}:${pad(end.getSeconds())}`;
    q('UPDATE stoppages SET cause_code=?,people_affected=?,duration_min=?,ended_at=? WHERE id=?').run(b.cause_code,b.people_affected,b.duration_min,ended,st.id);audit(req,'stoppage',st.id,'update',st,q('SELECT * FROM stoppages WHERE id=?').get(st.id));
  }));
  route('get','/shifts',req=>{
    const date=req.query.date||'';if(typeof date!=='string'||date.length>10)throw error(400,'Data inválida.');
    return q("SELECT s.*,u.name owner_name,(SELECT COUNT(*) FROM loadings l WHERE l.shift_id=s.id AND l.status IN ('loading','stopped')) active FROM shifts s LEFT JOIN users u ON u.id=s.owner_user_id WHERE (?='' OR s.date=?) ORDER BY s.date DESC,s.id DESC LIMIT 100").all(date,date).map(s=>({...s,headcounts:q('SELECT * FROM headcounts WHERE shift_id=?').all(s.id),users:assignments.assigned(s.id)}));
  });
  route('put','/shifts/:id',req=>tx(()=>{
    const old=q('SELECT * FROM shifts WHERE id=?').get(req.params.id),b=req.body||{};if(!old)throw error(404,'Turno não encontrado.');
    if(!/^\d{4}-\d{2}-\d{2}$/.test(b.date)||Number.isNaN(Date.parse(b.date))||new Date(b.date).toISOString().slice(0,10)!==b.date||!text(b.unit,100)||!text(b.client,100)||!['Comercial','2º Turno','3º Turno'].includes(b.shift)||!integer(b.meta_vehicles)||!['open','closed'].includes(b.status)||!text(b.reason,500))throw error(400,'Confira os dados do turno e o motivo da alteração.');
    if(!q("SELECT id FROM catalog_items WHERE kind='unit' AND value=?").get(b.unit)||!q("SELECT id FROM catalog_items WHERE kind='client' AND value=?").get(b.client))throw error(400,'Selecione empresa e unidade cadastradas.');
    if(!/^([01]\d|2[0-3]):[0-5]\d$/.test(b.start_time)||!/^([01]\d|2[0-3]):[0-5]\d$/.test(b.end_time)||b.start_time===b.end_time)throw error(400,'Informe a jornada com início e fim diferentes.');
    if(b.status==='closed'&&q("SELECT id FROM loadings WHERE shift_id=? AND status IN ('loading','stopped') LIMIT 1").get(old.id))throw error(409,'Encerre ou cancele as operações antes de fechar o turno.');
    q('UPDATE shifts SET date=?,unit=?,client=?,shift=?,meta_vehicles=?,start_time=?,end_time=?,supervisor=?,status=? WHERE id=?').run(b.date,b.unit,b.client,b.shift,b.meta_vehicles,b.start_time,b.end_time,String(b.supervisor||'').slice(0,100),b.status,old.id);audit(req,'shift',old.id,'update',old,q('SELECT * FROM shifts WHERE id=?').get(old.id));
  }));
  route('get','/users',()=>q('SELECT id,name,username,role,active FROM users ORDER BY name').all());
  route('delete','/shifts/:id',req=>tx(()=>{
    const s=q('SELECT * FROM shifts WHERE id=?').get(req.params.id);if(!s)throw error(404,'Turno não encontrado.');
    if(req.body?.confirm!=='EXCLUIR'||!text(req.body?.reason,500))throw error(400,'Digite EXCLUIR e informe o motivo.');
    if(q("SELECT id FROM loadings WHERE shift_id=? AND status IN ('loading','stopped') LIMIT 1").get(s.id))throw error(409,'Encerre ou cancele as operações ativas antes de excluir o turno.');
    audit(req,'shift',s.id,'delete',{...s,loadings:q('SELECT * FROM loadings WHERE shift_id=?').all(s.id),stoppages:q('SELECT * FROM stoppages WHERE shift_id=?').all(s.id),headcounts:q('SELECT * FROM headcounts WHERE shift_id=?').all(s.id)},null);q('DELETE FROM shifts WHERE id=?').run(s.id);
  }));
  route('put','/shifts/:id/team',req=>tx(()=>{
    const s=q('SELECT * FROM shifts WHERE id=?').get(req.params.id);if(!s)throw error(404,'Turno não encontrado.');
    const result=assignments.validate(req.body?.user_ids);if(result.error)throw error(400,result.error);
    const old=assignments.assigned(s.id),oldIds=new Set(old.map(u=>u.id));
    if(q("SELECT conferente_user_id FROM loadings WHERE shift_id=? AND status IN ('loading','stopped')").all(s.id).some(l=>oldIds.has(l.conferente_user_id)&&!result.ids.includes(l.conferente_user_id)))throw error(409,'Encerre ou cancele as operações do usuário antes de remover o vínculo.');
    q('DELETE FROM shift_conferentes WHERE shift_id=?').run(s.id);assignments.save(s.id,result.ids);audit(req,'shift_team',s.id,'update',old,assignments.assigned(s.id));
  }));
  route('put','/shifts/:id/headcounts',req=>tx(()=>{
    const s=q('SELECT * FROM shifts WHERE id=?').get(req.params.id),b=req.body||{};if(!s)throw error(404,'Turno não encontrado.');
    const roles=['Batedores','Conferentes','Bipadores','Apoios operacionais','Líderes'];if(!Array.isArray(b.rows)||b.rows.length!==roles.length||new Set(b.rows.map(h=>h.role)).size!==roles.length||b.rows.some(h=>!roles.includes(h.role)||!integer(h.planned)||!integer(h.present))||!text(b.reason,500))throw error(400,'Confira o efetivo por função e o motivo.');
    const allocated=q("SELECT COALESCE(SUM(people),0) n FROM loadings WHERE shift_id=? AND status IN ('loading','stopped')").get(s.id).n;if(b.rows.reduce((n,h)=>n+h.present,0)<allocated)throw error(409,'O efetivo presente não pode ficar abaixo da equipe alocada.');
    const old=q('SELECT * FROM headcounts WHERE shift_id=?').all(s.id);for(const h of b.rows)q('INSERT INTO headcounts(shift_id,role,planned,present) VALUES(?,?,?,?) ON CONFLICT(shift_id,role) DO UPDATE SET planned=excluded.planned,present=excluded.present').run(s.id,h.role,h.planned,h.present);audit(req,'headcount',s.id,'update',old,b.rows);
  }));
  route('put','/users/:id',req=>tx(()=>{
    const old=q('SELECT id,name,username,role,active FROM users WHERE id=?').get(req.params.id),b=req.body||{};if(!old)throw error(404,'Usuário não encontrado.');
    if(!text(b.name,100)||!text(b.username,64)||!/^[a-zA-Z0-9._-]{3,64}$/.test(b.username)||!['gestor','conferente'].includes(b.role)||typeof b.active!=='boolean')throw error(400,'Confira nome, usuário, perfil e situação.');
    if(old.id===req.user.id&&(!b.active||b.role!=='gestor'))throw error(409,'Mantenha seu próprio acesso de gestor ativo.');
    if(old.role==='gestor'&&(!b.active||b.role!=='gestor')&&q("SELECT COUNT(*) n FROM users WHERE role='gestor' AND active=1 AND id<>?").get(old.id).n===0)throw error(409,'É necessário manter pelo menos um gestor ativo.');
    if(!b.active&&q("SELECT id FROM loadings WHERE conferente_user_id=? AND status IN ('loading','stopped') LIMIT 1").get(old.id))throw error(409,'Encerre ou cancele as operações deste usuário antes de desativá-lo.');
    if(b.password!==undefined&&b.password!==''&&(typeof b.password!=='string'||b.password.length<10||b.password.length>128))throw error(400,'A nova senha deve ter de 10 a 128 caracteres.');
    q('UPDATE users SET name=?,username=?,role=?,active=? WHERE id=?').run(b.name.trim(),b.username.toLowerCase(),b.role,b.active?1:0,old.id);
    if(b.password){const salt=crypto.randomBytes(16).toString('hex'),hash=salt+':'+crypto.scryptSync(b.password,salt,64).toString('hex');q('UPDATE users SET password_hash=? WHERE id=?').run(hash,old.id);}
    if(b.password||old.role!==b.role||old.username!==b.username.toLowerCase()||!b.active)q('DELETE FROM sessions WHERE user_id=?').run(old.id);
    audit(req,'user',old.id,'update',old,{id:old.id,name:b.name,username:b.username,role:b.role,active:b.active,password_changed:!!b.password});
  }));
  route('get','/audit',()=>q('SELECT a.id,a.entity,a.entity_id,a.action,a.reason,a.created_at,u.name user_name FROM admin_changes a JOIN users u ON u.id=a.user_id ORDER BY a.id DESC LIMIT 100').all());
  function screen(row){const fields=JSON.parse(row.fields_json),stored=JSON.parse(row.ui_json||'{}');return {...row,fields,ui:stored.source?stored:screenComponents.defaults(fields),published:!!row.published,fields_json:undefined,ui_json:undefined};}
  function validateFields(fields,allowEmpty=false){
    if(!Array.isArray(fields)||(!allowEmpty&&fields.length<1)||fields.length>25)throw error(400,'Adicione de 1 a 25 campos ao formulário.');
    const ids=new Set();for(const f of fields){if(!/^[a-z][a-z0-9_]{0,39}$/.test(f.key)||ids.has(f.key)||!text(f.label,100)||!['text','textarea','number','date','select','checkbox'].includes(f.type)||typeof f.required!=='boolean')throw error(400,'Confira os nomes, tipos e identificadores dos campos.');ids.add(f.key);if(f.type==='select'&&(!Array.isArray(f.options)||!f.options.length||f.options.length>50||f.options.some(x=>!text(x,100))))throw error(400,'Adicione as opções do campo de seleção.');if(f.type==='number'&&((f.min!==null&&!Number.isFinite(f.min))||(f.max!==null&&!Number.isFinite(f.max))||(f.min!==null&&f.max!==null&&f.min>f.max)))throw error(400,'Limites numéricos inválidos.');}
    for(const f of fields)if(f.condition&&(!ids.has(f.condition.field)||f.condition.field===f.key||fields.find(x=>x.key===f.condition.field)?.condition||!['string','number','boolean'].includes(typeof f.condition.equals)))throw error(400,'A condição deve usar outro campo sem condição própria.');return fields;
  }
  route('get','/screens',()=>q('SELECT * FROM custom_screens ORDER BY title').all().map(screen));
  const saveScreen=req=>tx(()=>{
    const b=req.body||{},fields=validateFields(b.fields,b.ui?.source==='operations'||(b.ui&&!b.ui.actions?.create&&!b.ui.actions?.edit));if(!text(b.title,100)||typeof b.description!=='string'||b.description.length>2000||typeof b.published!=='boolean')throw error(400,'Confira título, descrição e publicação da tela.');
    let ui;try{ui=screenComponents.validate(b.ui||screenComponents.defaults(fields),fields);}catch(e){throw error(400,e.message);}
    const old=req.params.id?q('SELECT * FROM custom_screens WHERE id=?').get(req.params.id):null;if(req.params.id&&!old)throw error(404,'Tela não encontrada.');
    if(old&&screen(old).ui.source!==ui.source&&q('SELECT id FROM custom_entries WHERE screen_id=? LIMIT 1').get(old.id))throw error(409,'Esta tela já tem registros próprios. Crie outra página para usar uma fonte de dados diferente.');
    if(old&&q('SELECT id FROM custom_entries WHERE screen_id=? LIMIT 1').get(old.id)){for(const prev of JSON.parse(old.fields_json))if(!fields.some(f=>f.key===prev.key&&f.type===prev.type))throw error(409,'Telas com registros devem manter os campos existentes e seus tipos. Você pode renomear, ajustar regras e adicionar campos.');}
    const now=nowISO();let id=old?.id;if(old)q('UPDATE custom_screens SET title=?,description=?,fields_json=?,ui_json=?,published=?,updated_at=? WHERE id=?').run(b.title.trim(),b.description,JSON.stringify(fields),JSON.stringify(ui),b.published?1:0,now,id);else id=Number(q('INSERT INTO custom_screens(title,description,fields_json,ui_json,published,created_at,updated_at) VALUES (?,?,?,?,?,?,?)').run(b.title.trim(),b.description,JSON.stringify(fields),JSON.stringify(ui),b.published?1:0,now,now).lastInsertRowid);
    audit(req,'screen',id,old?'update':'create',old,screen(q('SELECT * FROM custom_screens WHERE id=?').get(id)));return screen(q('SELECT * FROM custom_screens WHERE id=?').get(id));
  });
  route('post','/screens',saveScreen);route('put','/screens/:id',saveScreen);
  route('delete','/screens/:id',req=>tx(()=>{const old=q('SELECT * FROM custom_screens WHERE id=?').get(req.params.id);if(!old)throw error(404,'Tela não encontrada.');if(q('SELECT id FROM custom_entries WHERE screen_id=? LIMIT 1').get(old.id))throw error(409,'Esta tela tem registros. Despublique para retirá-la do menu sem apagar o histórico.');q('DELETE FROM custom_screens WHERE id=?').run(old.id);audit(req,'screen',old.id,'delete',old,null);}));
  route('get','/screens/:id/entries',req=>{const s=q('SELECT * FROM custom_screens WHERE id=?').get(req.params.id);if(!s)throw error(404,'Tela não encontrada.');return {screen:screen(s),rows:q('SELECT e.*,u.name author FROM custom_entries e JOIN users u ON u.id=e.created_by WHERE screen_id=? ORDER BY e.id DESC LIMIT 100').all(s.id).map(e=>({...e,values:JSON.parse(e.values_json),values_json:undefined}))};});
  function screenData(s,query={}){
    const filters={date:query.date||'',search:query.search||'',client:query.client||'',unit:query.unit||''};
    if(Object.values(filters).some(v=>typeof v!=='string'||v.length>120)||filters.date&&(!/^\d{4}-\d{2}-\d{2}$/.test(filters.date)||Number.isNaN(Date.parse(filters.date))||new Date(filters.date).toISOString().slice(0,10)!==filters.date))throw error(400,'Filtro inválido.');
    let rows;
    if(s.ui.source==='operations'){
      rows=q(`SELECT l.*,s.date,s.unit,s.client,s.shift,COALESCE((SELECT SUM(st.duration_min) FROM stoppages st WHERE st.loading_id=l.id AND st.status='closed'),0) stopped_min FROM loadings l JOIN shifts s ON s.id=l.shift_id WHERE (?='' OR s.date=?) AND (?='' OR s.client=?) AND (?='' OR s.unit=?) AND (?='' OR l.vehicle_number LIKE ? OR l.product LIKE ? OR l.conferente LIKE ?) ORDER BY l.id DESC`).all(filters.date,filters.date,filters.client,filters.client,filters.unit,filters.unit,filters.search,'%'+filters.search+'%','%'+filters.search+'%','%'+filters.search+'%');
    }else rows=q(`SELECT e.*,u.name author FROM custom_entries e JOIN users u ON u.id=e.created_by WHERE screen_id=? AND (?='' OR substr(e.created_at,1,10)=?) AND (?='' OR e.values_json LIKE ?) ORDER BY e.id DESC`).all(s.id||-1,filters.date,filters.date,filters.search,'%'+filters.search+'%').map(e=>({...e,values:JSON.parse(e.values_json),values_json:undefined}));
    const offset=Number(query.offset||0);if(!integer(offset))throw error(400,'Página inválida.');
    return {screen:s,...screenComponents.summarize(rows,s.ui),total:rows.length,rows:query.export==='1'?rows:rows.slice(offset,offset+100),offset,filters};
  }
  route('get','/screens/:id/data',req=>{const s=q('SELECT * FROM custom_screens WHERE id=?').get(req.params.id);if(!s)throw error(404,'Tela não encontrada.');const normalized=screen(s);if(req.query.export==='1'&&!normalized.ui.actions.export)throw error(403,'A exportação está desabilitada nesta tela.');return screenData(normalized,req.query);});
  route('post','/screens/preview',req=>{const b=req.body||{},fields=validateFields(b.fields,b.ui?.source==='operations'||(b.ui&&!b.ui.actions?.create&&!b.ui.actions?.edit));let ui;try{ui=screenComponents.validate(b.ui,fields);}catch(e){throw error(400,e.message);}const existing=b.id?q('SELECT * FROM custom_screens WHERE id=?').get(b.id):null;return screenData({id:existing?.id||null,title:b.title||'Prévia',description:b.description||'',fields,ui,published:false},b.filters||{});});
  function validateValues(fields,values){
    if(!values||typeof values!=='object'||Array.isArray(values))throw error(400,'Preencha os campos do formulário.');const out={};
    for(const f of fields){if(f.condition&&String(values[f.condition.field]??'')!==String(f.condition.equals))continue;const v=values[f.key];if(v===undefined||v===null||v===''||(typeof v==='string'&&!v.trim())){if(f.required)throw error(400,'Preencha: '+f.label);continue;}if(f.type==='checkbox'){if(typeof v!=='boolean'||(f.required&&!v))throw error(400,'Confirme: '+f.label);}else if(f.type==='number'){if(typeof v!=='number'||!Number.isFinite(v)||(f.min!==null&&v<f.min)||(f.max!==null&&v>f.max))throw error(400,'Valor fora dos limites: '+f.label);}else if(typeof v!=='string'||v.length>5000||(f.type==='date'&&(!/^\d{4}-\d{2}-\d{2}$/.test(v)||Number.isNaN(Date.parse(v))||new Date(v).toISOString().slice(0,10)!==v))||(f.type==='select'&&!f.options.includes(v)))throw error(400,'Confira: '+f.label);out[f.key]=v;}
    return out;
  }
  route('post','/screens/:id/entries',req=>tx(()=>{const s=q('SELECT * FROM custom_screens WHERE id=? AND published=1').get(req.params.id);if(!s)throw error(409,'Publique a tela antes de registrar dados.');if(screen(s).ui.source!=='entries'||!screen(s).ui.actions.create)throw error(403,'O cadastro está desabilitado nesta tela.');const values=validateValues(JSON.parse(s.fields_json),req.body?.values),now=nowISO();const id=Number(q('INSERT INTO custom_entries(screen_id,values_json,created_by,created_at,updated_at) VALUES (?,?,?,?,?)').run(s.id,JSON.stringify(values),req.user.id,now,now).lastInsertRowid);audit(req,'entry',id,'create',null,values);return {id,values};}));
  route('put','/entries/:id',req=>tx(()=>{const old=q('SELECT e.*,s.fields_json,s.ui_json,s.published FROM custom_entries e JOIN custom_screens s ON s.id=e.screen_id WHERE e.id=?').get(req.params.id);if(!old)throw error(404,'Registro não encontrado.');if(!old.published)throw error(409,'Publique a tela para editar registros.');if(!screen(old).ui.actions.edit)throw error(403,'A edição está desabilitada nesta tela.');const values=validateValues(JSON.parse(old.fields_json),req.body?.values);q('UPDATE custom_entries SET values_json=?,updated_at=? WHERE id=?').run(JSON.stringify(values),nowISO(),old.id);audit(req,'entry',old.id,'update',JSON.parse(old.values_json),values);}));
  route('delete','/entries/:id',req=>tx(()=>{const old=q('SELECT * FROM custom_entries WHERE id=?').get(req.params.id);if(!old)throw error(404,'Registro não encontrado.');const ownerScreen=q('SELECT * FROM custom_screens WHERE id=?').get(old.screen_id);if(!screen(ownerScreen).ui.actions.delete)throw error(403,'A exclusão está desabilitada nesta tela.');if(!text(req.body?.reason,500))throw error(400,'Informe o motivo da exclusão.');q('DELETE FROM custom_entries WHERE id=?').run(old.id);audit(req,'entry',old.id,'delete',JSON.parse(old.values_json),null);}));
  return {settings};
};
