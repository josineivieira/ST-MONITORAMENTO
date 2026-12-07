'use strict';
const path=require('node:path');
const {Worker}=require('node:worker_threads');
// The legacy application has synchronous validation and transaction boundaries.
// A dedicated worker owns one PostgreSQL connection so those boundaries remain
// intact. Queries are serialized; this adapter targets a single service instance.
class PostgresDatabase {
  constructor(url) {
    this.signal=new SharedArrayBuffer(8);
    this.buffer=new SharedArrayBuffer(32*1024*1024);
    this.worker=new Worker(path.join(__dirname,'postgres-worker.js'),{workerData:{url,schema:process.env.DATABASE_SCHEMA}});
    this.worker.on('error',()=>{this.failed=true;});
    this.exec(`CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY, name TEXT NOT NULL, username TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL, role TEXT NOT NULL CHECK(role IN ('gestor','conferente')),
      active INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)`);
  }
  query(sql,args,mode) {
    if(this.failed)throw new Error('Conexão PostgreSQL indisponível. Reinicie o serviço.');
    const {signal,buffer}=this,state=new Int32Array(signal);
    Atomics.store(state,0,0);Atomics.store(state,1,0);
    this.worker.postMessage({sql,args,mode,signal,buffer});
    if(Atomics.wait(state,0,0,30000)==='timed-out'){this.failed=true;this.worker.terminate();throw new Error('Tempo de conexão PostgreSQL excedido. Reinicie o serviço antes de tentar novamente.');}
    const response=JSON.parse(Buffer.from(buffer,0,Atomics.load(state,1)).toString());
    if(response.error)throw Object.assign(new Error(response.error.message),{code:response.error.code});
    return response.value===null&&mode==='get'?undefined:response.value;
  }
  prepare(sql){return {get:(...args)=>this.query(sql,args,'get'),all:(...args)=>this.query(sql,args,'all'),run:(...args)=>this.query(sql,args,'run')};}
  exec(sql){this.query(sql,[],'exec');}
  close(){this.worker.terminate();}
}
module.exports={open:sqlitePath=>process.env.DATABASE_URL?new PostgresDatabase(process.env.DATABASE_URL):new (require('node:sqlite').DatabaseSync)(sqlitePath)};
