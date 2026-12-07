'use strict';
const crypto = require('node:crypto');
const { promisify } = require('node:util');
const derive = promisify(crypto.scrypt);
const digest = value => crypto.createHash('sha256').update(value).digest('hex');
const wrap = fn => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
const safe = u => ({ id: u.id, name: u.name, username: u.username, role: u.role, active: !!u.active });
async function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  return `${salt}:${(await derive(password, salt, 64)).toString('hex')}`;
}
async function matches(password, hash) {
  const [salt, stored] = hash.split(':');
  const actual = await derive(password, salt, 64);
  const expected = Buffer.from(stored, 'hex');
  return actual.length === expected.length && crypto.timingSafeEqual(actual, expected);
}
module.exports = function installAuth(app, db) {
  db.exec(`CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY, name TEXT NOT NULL, username TEXT NOT NULL UNIQUE,
    password_hash TEXT NOT NULL, role TEXT NOT NULL CHECK(role IN ('gestor','conferente')),
    active INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
    CREATE TABLE IF NOT EXISTS sessions (
    token_hash TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    csrf TEXT NOT NULL, expires_at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS audit_log (
    id INTEGER PRIMARY KEY, user_id INTEGER REFERENCES users(id), method TEXT NOT NULL,
    path TEXT NOT NULL, status INTEGER NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);`);
  const q = sql => db.prepare(sql);
  if(!q('SELECT id FROM users LIMIT 1').get()&&process.env.ADMIN_USERNAME){
    const initial={name:process.env.ADMIN_NAME||'Gestor',username:process.env.ADMIN_USERNAME,password:process.env.ADMIN_PASSWORD};
    if(!validateUser(initial))throw new Error('Confira ADMIN_NAME, ADMIN_USERNAME e ADMIN_PASSWORD (senha de 5 a 128 caracteres).');
    const salt=crypto.randomBytes(16).toString('hex');
    const hash=`${salt}:${crypto.scryptSync(initial.password,salt,64).toString('hex')}`;
    q("INSERT INTO users(name,username,password_hash,role) VALUES (?,?,?,'gestor')").run(initial.name.trim(),initial.username.toLowerCase(),hash);
    console.log('Primeiro gestor criado pelas variáveis de ambiente.');
  }
  const attempts = new Map();
  const maxAge = 12 * 60 * 60 * 1000;
  const cookie = req => `Path=/; HttpOnly; SameSite=Strict${req.secure || process.env.COOKIE_SECURE === 'true' ? '; Secure' : ''}`;
  function startSession(req, res, user) {
    req.logUser={id:user.id,role:user.role};
    q('DELETE FROM sessions WHERE expires_at < ?').run(Date.now());
    const token = crypto.randomBytes(32).toString('hex');
    const csrf = crypto.randomBytes(32).toString('hex');
    q('INSERT INTO sessions VALUES (?,?,?,?)').run(digest(token), user.id, csrf, Date.now() + maxAge);
    res.setHeader('Set-Cookie', `rdao_session=${token}; Max-Age=${maxAge/1000}; ${cookie(req)}`);
    return { user: safe(user), csrf };
  }
  function validateUser(b) {
    return typeof b.name === 'string' && b.name.trim().length >= 2 && b.name.length <= 100 &&
      typeof b.username === 'string' && /^[a-zA-Z0-9._-]{3,64}$/.test(b.username) &&
      typeof b.password === 'string' && b.password.length >= 5 && b.password.length <= 128;
  }
  function local(req) { return ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress); }
  const manager = (req, res, next) => req.user?.role === 'gestor' ? next() : res.status(403).json({ error: 'Somente o gestor pode realizar esta ação.' });
  app.use('/api', (req, res, next) => {
    res.set('Cache-Control', 'no-store');
    res.set('X-Content-Type-Options', 'nosniff');
    if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method)) {
      const origin = req.get('Origin');
      if ((origin && origin !== `${req.protocol}://${req.get('host')}`) || req.get('Sec-Fetch-Site') === 'cross-site') return res.status(403).json({ error: 'Origem da solicitação inválida.' });
      if (req.method !== 'DELETE' && !req.is('application/json')) return res.status(415).json({ error: 'Envie os dados em JSON.' });
    }
    const raw = (req.headers.cookie || '').split(';').map(x=>x.trim()).find(x=>x.startsWith('rdao_session='))?.slice(13);
    if (raw && /^[a-f0-9]{64}$/.test(raw)) {
      const session = q('SELECT s.*, u.name, u.username, u.role, u.active FROM sessions s JOIN users u ON u.id=s.user_id WHERE token_hash=? AND expires_at>? AND u.active=1').get(digest(raw), Date.now());
      if (session) { req.user = { ...session, id: session.user_id }; req.session = session; }
    }
    if (req.user && !['GET','HEAD','OPTIONS'].includes(req.method)) {
      if (req.get('X-CSRF-Token') !== req.session.csrf) return res.status(403).json({ error: 'Sessão inválida. Atualize a página e tente novamente.' });
      res.once('finish', () => {
        try{q('INSERT INTO audit_log(user_id,method,path,status) VALUES (?,?,?,?)').run(req.user.id,req.method,req.originalUrl.split('?')[0],res.statusCode);}
        catch(err){const logger=require('./logger');logger.write('error','audit.write_failed',{...logger.requestContext(req),...logger.errorInfo(err)});}
      });
    }
    next();
  });
  app.get('/api/auth/status', (req, res) => res.json({ setupRequired: !q('SELECT id FROM users LIMIT 1').get(), canSetup: local(req), user: req.user ? safe(req.user) : null, csrf: req.session?.csrf || null }));
  app.post('/api/auth/setup', wrap(async (req, res) => {
    if (!local(req)) return res.status(403).json({ error: 'Crie o primeiro gestor pelo computador do servidor (localhost).' });
    if (q('SELECT id FROM users LIMIT 1').get()) return res.status(409).json({ error: 'O gestor inicial já foi criado. Entre com sua conta.' });
    const b = req.body || {};
    if (!validateUser(b)) return res.status(400).json({ error: 'Informe nome, usuário com 3 a 64 letras/números e senha de 5 a 128 caracteres.' });
    const hash = await hashPassword(b.password);
    // Revalida após o cálculo da senha para impedir dois cadastros iniciais simultâneos.
    if (q('SELECT id FROM users LIMIT 1').get()) return res.status(409).json({ error: 'O gestor inicial já foi criado.' });
    const r = q("INSERT INTO users(name,username,password_hash,role) VALUES (?,?,?,'gestor')").run(b.name.trim(), b.username.toLowerCase(), hash);
    res.status(201).json(startSession(req, res, q('SELECT * FROM users WHERE id=?').get(r.lastInsertRowid)));
  }));
  app.post('/api/auth/login', wrap(async (req, res) => {
    const b = req.body || {};
    if (typeof b.username !== 'string' || typeof b.password !== 'string' || b.password.length > 128 || b.username.length > 64) return res.status(400).json({ error: 'Informe usuário e senha.' });
    for (const [k,v] of attempts) if (v.until < Date.now()) attempts.delete(k);
    const key = `${req.socket.remoteAddress}:${b.username.toLowerCase()}`;
    if (attempts.size > 10000 || attempts.get(key)?.count >= 5) return res.status(429).json({ error: 'Muitas tentativas. Aguarde 15 minutos e tente novamente.' });
    const user = q('SELECT * FROM users WHERE username=? AND active=1').get(b.username.toLowerCase());
    const valid = await matches(b.password, user?.password_hash || `${'0'.repeat(32)}:${'0'.repeat(128)}`);
    if (!user || !valid) {
      const previous = attempts.get(key) || { count: 0, until: Date.now() + 15*60*1000 };
      previous.count++; attempts.set(key,previous);
      return res.status(401).json({ error: 'Usuário ou senha incorretos.' });
    }
    // Uma conta desativada durante o cálculo da senha não pode obter nova sessão.
    if (!q('SELECT id FROM users WHERE id=? AND active=1 AND password_hash=?').get(user.id,user.password_hash)) return res.status(401).json({ error: 'Usuário ou senha incorretos.' });
    attempts.delete(key);
    res.json(startSession(req, res, user));
  }));
  app.use('/api', (req, res, next) => {
    if (req.path === '/health') return next();
    if (!req.user) return res.status(401).json({ error: 'Entre com sua conta para continuar.' });
    next();
  });
  app.post('/api/auth/logout', (req, res) => {
    q('DELETE FROM sessions WHERE token_hash=?').run(req.session.token_hash);
    res.setHeader('Set-Cookie', `rdao_session=; Max-Age=0; ${cookie(req)}`);
    res.json({ ok: true });
  });
  app.post('/api/auth/password', wrap(async (req, res) => {
    const b=req.body || {};
    if (typeof b.current !== 'string' || b.current.length>128 || typeof b.password !== 'string' || b.password.length<5 || b.password.length>128) return res.status(400).json({ error: 'A nova senha deve ter de 5 a 128 caracteres.' });
    const user=q('SELECT * FROM users WHERE id=?').get(req.user.id);
    if (!await matches(b.current,user.password_hash)) return res.status(400).json({ error: 'Senha atual incorreta.' });
    const nextHash=await hashPassword(b.password);
    const updated=q('UPDATE users SET password_hash=? WHERE id=? AND password_hash=? AND active=1').run(nextHash,user.id,user.password_hash);
    if(!updated.changes)return res.status(409).json({error:'Sua conta foi alterada durante a solicitação. Entre novamente antes de trocar a senha.'});
    q('DELETE FROM sessions WHERE user_id=? AND token_hash<>?').run(user.id,req.session.token_hash);
    res.json({ok:true});
  }));
  app.get('/api/users', manager, (_req,res)=>res.json(q('SELECT id,name,username,role,active FROM users ORDER BY name').all().map(u=>({...safe(u),open_shifts:q("SELECT COUNT(*) n FROM shift_conferentes sc JOIN shifts s ON s.id=sc.shift_id WHERE sc.user_id=? AND s.status='open'").get(u.id).n}))));
  app.post('/api/users', manager, wrap(async (req,res)=>{
    const b=req.body || {};
    if(!validateUser(b) || !['gestor','conferente'].includes(b.role)) return res.status(400).json({error:'Confira nome, usuário, perfil e senha (mínimo 5 caracteres).'});
    const hash=await hashPassword(b.password);
    if(q('SELECT id FROM users WHERE username=?').get(b.username.toLowerCase())) return res.status(409).json({error:'Este usuário já existe.'});
    const r=q('INSERT INTO users(name,username,password_hash,role) VALUES (?,?,?,?)').run(b.name.trim(),b.username.toLowerCase(),hash,b.role);
    res.status(201).json(safe(q('SELECT * FROM users WHERE id=?').get(r.lastInsertRowid)));
  }));
  app.put('/api/users/:id', manager, (req,res)=>{
    const user=q('SELECT * FROM users WHERE id=?').get(req.params.id);
    if(!user)return res.status(404).json({error:'Usuário não encontrado.'});
    if(user.id===req.user.id)return res.status(400).json({error:'Sua própria conta não pode ser desativada aqui.'});
    if(typeof req.body?.active!=='boolean')return res.status(400).json({error:'Informe se a conta está ativa.'});
    if(!req.body.active && q("SELECT COUNT(*) n FROM loadings WHERE conferente_user_id=? AND status IN ('loading','stopped')").get(user.id).n)return res.status(409).json({error:'Encerre os carregamentos deste usuário antes de desativar o acesso.'});
    q('UPDATE users SET active=? WHERE id=?').run(req.body.active?1:0,user.id);
    q('DELETE FROM sessions WHERE user_id=?').run(user.id);
    res.json({ok:true});
  });
  app.use('/api', (req,res,next)=>{
    if(req.method!=='GET' && (req.path.startsWith('/catalogs') || (req.method==='DELETE' && req.path.startsWith('/shifts/'))))return manager(req,res,next);
    next();
  });
};
