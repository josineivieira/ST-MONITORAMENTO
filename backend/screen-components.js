'use strict';
const operationColumns=['vehicle_number','service_type','unit','client','status','dock','product','qty_planned','qty_loaded','people','stopped_min','started_at','finished_at','conferente'];
const label=(value,max=120)=>typeof value==='string'&&value.length<=max;
function defaults(fields=[]){return {version:1,source:'entries',accent:'#234c78',formColumns:2,filters:{search:true,date:false,company:false,unit:false},actions:{create:true,edit:true,delete:true,export:true},components:[{id:'form',type:'form',title:'Novo registro',span:12,fields:fields.map(f=>f.key)},{id:'table',type:'table',title:'Registros',span:12,columns:fields.map(f=>f.key)}]};}
function validate(ui,fields){
  if(!ui||!['entries','operations'].includes(ui.source)||!/^#[0-9a-fA-F]{6}$/.test(ui.accent)||![1,2].includes(ui.formColumns)||!ui.filters||!ui.actions||['search','date','company','unit'].some(k=>typeof ui.filters[k]!=='boolean')||['create','edit','delete','export'].some(k=>typeof ui.actions[k]!=='boolean'))throw new Error('Confira a fonte de dados, aparência, filtros e ações da tela.');
  if(ui.source==='operations'&&(ui.actions.create||ui.actions.edit||ui.actions.delete))throw new Error('Painéis de operações são de consulta. Use a tela operacional original ou Administração para alterar operações.');
  if(ui.source==='entries'&&(ui.filters.company||ui.filters.unit))throw new Error('Filtros de empresa e unidade são usados pela fonte de operações. Para registros próprios, crie esses campos no formulário e use a busca.');
  if(!Array.isArray(ui.components)||!ui.components.length||ui.components.length>30)throw new Error('Adicione de 1 a 30 componentes.');
  const ids=new Set(),keys=fields.map(f=>f.key),columns=ui.source==='operations'?operationColumns:[...keys,'created_at','author'],formKeys=[];
  const metricKeys=ui.source==='operations'?['count','done','active','stopped','products','stop_minutes']:['count',...fields.filter(f=>f.type==='number').flatMap(f=>['sum:'+f.key,'average:'+f.key])];
  for(const c of ui.components){
    if(!c||!/^[a-z][a-z0-9_-]{0,39}$/.test(c.id)||ids.has(c.id)||!['text','metrics','form','table','chart','divider'].includes(c.type)||!label(c.title)||![4,6,8,12].includes(c.span))throw new Error('Componente ou tamanho de coluna inválido.');ids.add(c.id);
    if(c.type==='text'&&!label(c.body,3000))throw new Error('O texto do componente deve ter até 3.000 caracteres.');
    if(c.type==='metrics'&&(!Array.isArray(c.metrics)||!c.metrics.length||c.metrics.length>4||c.metrics.some(m=>!metricKeys.includes(m.key)||!label(m.label,80))))throw new Error('Selecione de 1 a 4 indicadores compatíveis com os dados.');
    if(c.type==='form'){if(ui.source!=='entries'||!Array.isArray(c.fields)||!c.fields.length||new Set(c.fields).size!==c.fields.length||c.fields.some(key=>!keys.includes(key)))throw new Error('Selecione os campos do formulário.');formKeys.push(...c.fields);}
    if(c.type==='table'&&(!Array.isArray(c.columns)||!c.columns.length||c.columns.length>30||new Set(c.columns).size!==c.columns.length||c.columns.some(key=>!columns.includes(key))))throw new Error('Selecione as colunas da tabela.');
    if(c.type==='chart'&&(!columns.includes(c.groupBy)||!['bars','donut'].includes(c.chartType)))throw new Error('Selecione o agrupamento e o formato do gráfico.');
  }
  if(new Set(formKeys).size!==formKeys.length)throw new Error('Um campo não pode aparecer em dois formulários na mesma tela.');
  if(ui.source==='entries'&&(ui.actions.create||ui.actions.edit)&&(!formKeys.length||fields.some(f=>f.required&&!formKeys.includes(f.key))))throw new Error('Coloque os campos obrigatórios no formulário antes de habilitar o cadastro ou edição.');
  return {...ui,version:1};
}
function summarize(rows,ui){
  const values=r=>ui.source==='entries'?r.values:r;
  const metrics={count:rows.length,done:rows.filter(r=>r.status==='finished').length,active:rows.filter(r=>['loading','stopped'].includes(r.status)).length,stopped:rows.filter(r=>r.status==='stopped').length,products:rows.filter(r=>r.status==='finished').reduce((n,r)=>n+(r.qty_loaded||0),0),stop_minutes:rows.reduce((n,r)=>n+(r.stopped_min||0),0)};
  const charts={};for(const c of ui.components){
    if(c.type==='metrics')for(const m of c.metrics){if(m.key.startsWith('sum:')||m.key.startsWith('average:')){const [kind,key]=m.key.split(':'),numbers=rows.map(r=>values(r)[key]).filter(v=>typeof v==='number'&&Number.isFinite(v));metrics[m.key]=kind==='sum'?numbers.reduce((a,b)=>a+b,0):numbers.length?numbers.reduce((a,b)=>a+b,0)/numbers.length:null;}}
    if(c.type==='chart'){const grouped=new Map();for(const row of rows){let value=values(row)[c.groupBy]??row[c.groupBy];if(c.groupBy==='created_at')value=String(value||'').slice(0,10);const name=value===null||value===undefined||value===''?'Não informado':typeof value==='boolean'?(value?'Sim':'Não'):String(value);grouped.set(name,(grouped.get(name)||0)+1);}const groups=[...grouped].map(([label,value])=>({label,value})).sort((a,b)=>b.value-a.value),head=groups.slice(0,11),rest=groups.slice(11).reduce((n,x)=>n+x.value,0);if(rest)head.push({label:'Outros',value:rest});charts[c.id]=head;}
  }
  return {metrics,charts};
}
module.exports={defaults,validate,summarize,operationColumns};
