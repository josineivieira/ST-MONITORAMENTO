'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {EventEmitter}=require('node:events');
const {requestLogger,errorInfo}=require('../logger');
test('logs registram resultado e contexto sem senhas, cookies e filtros',()=>{
  const lines=[],original=console.log;console.log=line=>lines.push(JSON.parse(line));
  try{
    const req={method:'POST',path:'/api/auth/login',route:{path:'/api/auth/login'},params:{},
      body:{password:'senha-secreta'},headers:{cookie:'sessao-secreta'},originalUrl:'/api/auth/login?token=token-secreto',logUser:{id:7,role:'gestor'}};
    const res=new EventEmitter();res.statusCode=200;res.set=()=>{};res.writableFinished=true;
    requestLogger(req,res,()=>{});res.emit('finish');res.emit('close');
    assert.equal(lines.length,1);assert.equal(lines[0].action,'login');assert.equal(lines[0].user_id,7);
    assert.equal(lines[0].status,200);assert.ok(lines[0].request_id);assert.ok(lines[0].duration_ms>=0);
    assert.doesNotMatch(JSON.stringify(lines),/senha-secreta|sessao-secreta|token-secreto/);
    const info=errorInfo(new Error('senha-secreta'));
    assert.doesNotMatch(JSON.stringify(info),/senha-secreta/);assert.match(info.stack,/logger.test.js/);
  }finally{console.log=original;}
});
test('logs incluem requisições interrompidas e omitem health checks bem sucedidos',()=>{
  const lines=[],original=console.log;console.log=line=>lines.push(JSON.parse(line));
  try{
    for(const [path,aborted] of [['/api/health',false],['/api/live',true]]){
      const req={method:'GET',path,params:{},route:{path}},res=new EventEmitter();
      res.statusCode=200;res.set=()=>{};res.writableFinished=!aborted;
      requestLogger(req,res,()=>{});res.emit(aborted?'close':'finish');
    }
    assert.equal(lines.length,1);assert.equal(lines[0].event,'http.aborted');assert.equal(lines[0].status,499);
  }finally{console.log=original;}
});
