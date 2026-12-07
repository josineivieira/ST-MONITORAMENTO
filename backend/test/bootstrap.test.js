'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {spawn}=require('node:child_process');
const {once}=require('node:events');
const {mkdtempSync}=require('node:fs');
const {tmpdir}=require('node:os');
const path=require('node:path');
test('gestor inicial pelo ambiente e senha preservada no reinício',async()=>{
  const file=path.join(mkdtempSync(path.join(tmpdir(),'st-bootstrap-')),'test.db');
  async function start(password){
    const child=spawn(process.execPath,['server.js'],{cwd:path.join(__dirname,'..'),env:{...process.env,DATABASE_URL:'',RENDER:'',PORT:'0',DB_PATH:file,ADMIN_NAME:'Gestor inicial',ADMIN_USERNAME:'gestor',ADMIN_PASSWORD:password},stdio:['ignore','pipe','pipe']});
    let errors='';child.stderr.on('data',d=>errors+=d);
    const base=await new Promise((resolve,reject)=>{
      const timer=setTimeout(()=>{child.kill();reject(new Error(errors||'Inicialização excedeu o prazo.'));},10000);
      child.stdout.on('data',d=>{const match=String(d).match(/http:\/\/localhost:\d+/);if(match){clearTimeout(timer);resolve(match[0]);}});
      child.once('exit',()=>{clearTimeout(timer);reject(new Error(errors));});
    });
    return {base,stop:async()=>{child.kill();await once(child,'exit');}};
  }
  const first=await start('SenhaInicial123!');
  try{
    assert.equal((await fetch(first.base+'/api/health')).status,200);
    assert.equal((await (await fetch(first.base+'/api/auth/status')).json()).setupRequired,false);
    assert.equal((await fetch(first.base+'/api/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username:'gestor',password:'SenhaInicial123!'})})).status,200);
  }finally{await first.stop();}
  const second=await start('OutraSenha123!');
  try{
    assert.equal((await fetch(second.base+'/api/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username:'gestor',password:'SenhaInicial123!'})})).status,200);
    assert.equal((await fetch(second.base+'/api/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username:'gestor',password:'OutraSenha123!'})})).status,401);
  }finally{await second.stop();}
});
