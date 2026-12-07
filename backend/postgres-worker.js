'use strict';
const {parentPort,workerData}=require('node:worker_threads');
const {Client,types}=require('pg');
const {translate,splitStatements}=require('./postgres-sql');
const logger=require('./logger');
const {normalizeDatabaseRow}=require('./time');
types.setTypeParser(20,value=>{const n=Number(value);if(!Number.isSafeInteger(n))throw new Error('Número fora do limite seguro.');return n;});
types.setTypeParser(1700,Number);
let client,failure;
const ready=(async()=>{
  const url=new URL(workerData.url);
  const externalRender=url.hostname.endsWith('.render.com');
  client=new Client({connectionString:workerData.url,connectionTimeoutMillis:10000,statement_timeout:20000,...(externalRender&&!url.searchParams.has('sslmode')?{ssl:{rejectUnauthorized:true}}:{})});
  client.on('error',err=>{logger.write('error','database.disconnected',logger.errorInfo(err));failure=new Error('Conexão PostgreSQL interrompida. Reinicie o serviço.');});
  await client.connect();
  if(workerData.schema){if(!/^[a-z][a-z0-9_]*$/.test(workerData.schema))throw new Error('Schema inválido.');await client.query(`SET search_path TO "${workerData.schema}"`);}
})().catch(err=>{logger.write('error','database.connect_failed',logger.errorInfo(err));failure=new Error('Não foi possível conectar ao PostgreSQL. Confira DATABASE_URL e a rede.');});
parentPort.on('message',async ({sql,args,mode,signal,buffer})=>{
  const state=new Int32Array(signal),bytes=new Uint8Array(buffer);
  let response;
  const started=Date.now();
  try {
    await ready;if(failure)throw failure;
    if(mode==='exec') {
      for(const part of splitStatements(sql)){const statement=translate(part);if(statement)await client.query(statement);}
      response={value:null};
    }else{
      let statement=translate(sql);
      const insert=statement.match(/^INSERT INTO (\w+)/i);
      if(mode==='run'&&insert&&!['sessions','shift_conferentes','service_types','causes'].includes(insert[1]))statement+=' RETURNING id';
      const result=await client.query(statement,args);
      result.rows=result.rows.map(normalizeDatabaseRow);
      response={value:mode==='get'?result.rows[0]??null:mode==='all'?result.rows:{changes:result.rowCount,lastInsertRowid:result.rows[0]?.id??0}};
    }
  }catch(error){
    logger.write('error','database.query_failed',logger.errorInfo(error));
    const constraint=['23505','23503','23514','23502'].includes(error.code);
    response={error:{message:constraint?'constraint: registro duplicado ou vínculo inválido.':error.message,code:error.code}};
  }
  if(Date.now()-started>=1000)logger.write('warn','database.slow_query',{duration_ms:Date.now()-started,mode});
  let encoded=Buffer.from(JSON.stringify(response));
  if(encoded.length>bytes.length)encoded=Buffer.from(JSON.stringify({error:{message:'Resultado muito grande. Reduza o período consultado.'}}));
  bytes.set(encoded);Atomics.store(state,1,encoded.length);Atomics.store(state,0,1);Atomics.notify(state,0);
});
