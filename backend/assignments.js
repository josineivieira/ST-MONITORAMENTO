'use strict';
module.exports=function installAssignments(app,db){
  const q=sql=>db.prepare(sql);
  db.exec(`CREATE TABLE IF NOT EXISTS shift_conferentes(
    shift_id INTEGER NOT NULL REFERENCES shifts(id) ON DELETE CASCADE,
    user_id INTEGER NOT NULL REFERENCES users(id), PRIMARY KEY(shift_id,user_id));
    CREATE INDEX IF NOT EXISTS idx_shift_conferentes_user ON shift_conferentes(user_id,shift_id);`);
  if(!q('PRAGMA table_info(loadings)').all().some(c=>c.name==='conferente_user_id'))db.exec('ALTER TABLE loadings ADD COLUMN conferente_user_id INTEGER REFERENCES users(id)');
  if(!q('PRAGMA table_info(shifts)').all().some(c=>c.name==='owner_user_id')) {
    db.exec('ALTER TABLE shifts ADD COLUMN owner_user_id INTEGER REFERENCES users(id)');
    db.exec('DROP INDEX IF EXISTS idx_shifts_unique');
    db.exec('CREATE UNIQUE INDEX idx_shifts_unique ON shifts(date,client,unit,shift,COALESCE(owner_user_id,0))');
  }
  const canAccess=(user,id)=>user.role==='gestor'||!!q('SELECT 1 FROM shifts WHERE id=? AND owner_user_id=?').get(id,user.id)||!!q('SELECT 1 FROM shift_conferentes WHERE shift_id=? AND user_id=?').get(id,user.id);
  const assigned=id=>q('SELECT u.id,u.name,u.role,u.active FROM shift_conferentes sc JOIN users u ON u.id=sc.user_id WHERE sc.shift_id=? ORDER BY u.name').all(id);
  function validate(ids){
    if(!Array.isArray(ids)||!ids.length||ids.length>100||ids.some(id=>!Number.isSafeInteger(id)||id<1))return {error:'Vincule pelo menos um conferente ou gestor ativo ao turno.'};
    ids=[...new Set(ids)];
    if(ids.some(id=>!q('SELECT id FROM users WHERE id=? AND active=1').get(id)))return {error:'Selecione somente usuários ativos da equipe.'};
    return {ids};
  }
  function save(id,ids){for(const uid of ids)q('INSERT INTO shift_conferentes(shift_id,user_id) VALUES (?,?)').run(id,uid);}
  const manager=(req,res,next)=>req.user.role==='gestor'?next():res.status(403).json({error:'O gestor organiza os turnos e os vínculos da equipe.'});
  app.get('/api/operators',(req,res)=>res.json(req.user.role==='gestor'?q('SELECT id,name,role,active FROM users ORDER BY active DESC,name').all():[{id:req.user.id,name:req.user.name,role:req.user.role,active:1}]));
  app.post('/api/shifts/:id/conferentes',manager,(req,res)=>{
    const shift=q('SELECT * FROM shifts WHERE id=?').get(req.params.id);
    if(!shift)return res.status(404).json({error:'Turno não encontrado.'});
    if(shift.status!=='open')return res.status(400).json({error:'O vínculo de um turno encerrado não pode ser alterado.'});
    const result=validate(req.body?.user_ids);if(result.error)return res.status(400).json(result);
    const active=q("SELECT conferente_user_id FROM loadings WHERE shift_id=? AND status IN ('loading','stopped') AND conferente_user_id IS NOT NULL").all(shift.id);
    const previous=new Set(assigned(shift.id).map(u=>u.id));
    if(active.some(l=>previous.has(l.conferente_user_id)&&!result.ids.includes(l.conferente_user_id)))return res.status(409).json({error:'Encerre os carregamentos do conferente antes de retirar seu vínculo.'});
    db.exec('BEGIN IMMEDIATE');try{q('DELETE FROM shift_conferentes WHERE shift_id=?').run(shift.id);save(shift.id,result.ids);db.exec('COMMIT');}catch(e){db.exec('ROLLBACK');throw e;}
    res.json({ok:true,conferentes:assigned(shift.id)});
  });
  app.use('/api',(req,res,next)=>{
    if(req.user?.role==='gestor')return next();
    if(/^\/shifts\/\d+$/.test(req.path)&&req.method==='DELETE')return manager(req,res,next);
    let shiftId;
    const shift=req.path.match(/^\/shifts\/(\d+)/),loading=req.path.match(/^\/loadings\/(\d+)/),stop=req.path.match(/^\/stoppages\/(\d+)/);
    if(shift)shiftId=Number(shift[1]);
    else if(loading)shiftId=q('SELECT shift_id FROM loadings WHERE id=?').get(loading[1])?.shift_id;
    else if(stop)shiftId=q('SELECT shift_id FROM stoppages WHERE id=?').get(stop[1])?.shift_id;
    if(shiftId&&!canAccess(req.user,shiftId))return res.status(403).json({error:'Este turno não está vinculado ao seu acesso. Solicite o vínculo ao gestor.'});
    if(shiftId && req.method==='PUT' && /^\/shifts\/\d+$/.test(req.path)){const s=q('SELECT owner_user_id FROM shifts WHERE id=?').get(shiftId);if(s?.owner_user_id && s.owner_user_id!==req.user.id)return res.status(403).json({error:'Somente o responsável pelo turno ou o gestor pode alterar seu planejamento.'});}
    next();
  });
  return {canAccess,assigned,validate,save};
};
