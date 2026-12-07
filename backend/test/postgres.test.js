'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {spawn}=require('node:child_process');
const path=require('node:path');
const {Client}=require('pg');
test('PostgreSQL real: fluxo completo em schema isolado',{skip:!process.env.TEST_DATABASE_URL,timeout:240000},async()=>{
  const url=new URL(process.env.TEST_DATABASE_URL);
  const client=new Client({connectionString:url.toString(),...(url.hostname.endsWith('.render.com')&&!url.searchParams.has('sslmode')?{ssl:{rejectUnauthorized:true}}:{})});
  const schema=`test_${Date.now()}_${process.pid}`;
  await client.connect();
  try {
    await client.query(`CREATE SCHEMA "${schema}"`);
    const result=await new Promise(resolve=>{
      const child=spawn(process.execPath,['--test','test/security.test.js'],{cwd:path.join(__dirname,'..'),env:{...process.env,DATABASE_URL:url.toString(),DATABASE_SCHEMA:schema,TEST_USE_POSTGRES:'true'},stdio:['ignore','pipe','pipe']});
      let output='';child.stdout.on('data',d=>output+=d);child.stderr.on('data',d=>output+=d);
      child.once('close',code=>resolve({code,output}));
    });
    assert.equal(result.code,0,result.output);
  }finally{await client.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);await client.end();}
});
