'use strict';
const {randomUUID}=require('node:crypto');
function write(level,event,fields={}){
  const line=JSON.stringify({time:new Date().toISOString(),level,event,...fields});
  (level==='error'?console.error:console.log)(line);
}
// Error messages and SQL details can contain supplied values. Keep diagnostic
// codes and source locations without logging credentials, headers or bodies.
function errorInfo(error){
  return {error_type:error?.name||'Error',error_code:error?.code||error?.type||null,
    stack:String(error?.stack||'').split('\n').slice(1,9).filter(line=>/^\s+at /.test(line)).join('\n')};
}
function routeName(req){return req.route?.path||'/api/[unmatched]';}
function actionName(req){
  const route=routeName(req);
  const actions={'POST /api/auth/login':'login','POST /api/auth/logout':'logout',
    'POST /api/shifts':'shift.create','POST /api/shifts/:id/loadings':'operation.start',
    'POST /api/loadings/:id/finish':'operation.finish','POST /api/loadings/:id/stoppages':'stoppage.start',
    'POST /api/stoppages/:id/end':'stoppage.end'};
  return actions[`${req.method} ${route}`]||(['POST','PUT','DELETE','PATCH'].includes(req.method)?'record.change':'read');
}
function requestContext(req){
  const ids={};for(const [key,value] of Object.entries(req.params||{}))if(/id$/i.test(key)&&/^\d+$/.test(String(value)))ids[key]=String(value);
  return {request_id:req.requestId,method:req.method,route:routeName(req),action:actionName(req),user_id:req.user?.id||req.logUser?.id||null,role:req.user?.role||req.logUser?.role||null,...(Object.keys(ids).length?{ids}:{})};
}
function requestLogger(req,res,next){
  const start=process.hrtime.bigint();req.requestId=randomUUID();res.set('X-Request-Id',req.requestId);
  let completed=false;
  function finish(aborted){
    if(completed)return;completed=true;
    if(req.path==='/api/health'&&res.statusCode<400&&!aborted)return;
    const status=aborted?499:res.statusCode;
    const duration_ms=Math.round(Number(process.hrtime.bigint()-start)/1e6);
    if(req.method==='GET'&&req.path==='/api/live'&&status>=200&&status<300&&duration_ms<1000)return;
    write(status>=500?'error':status>=400||duration_ms>=1000?'warn':'info',aborted?'http.aborted':'http.request',{
      ...requestContext(req),status,duration_ms,
      outcome:status<400?'success':'failure'});
  }
  res.once('finish',()=>finish(false));res.once('close',()=>finish(!res.writableFinished));next();
}
module.exports={write,errorInfo,requestContext,requestLogger};
