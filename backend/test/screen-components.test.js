'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {defaults,validate,summarize}=require('../screen-components');
const fields=[{key:'unidade',type:'select',label:'Unidade',required:true,options:['A','B']},{key:'quantidade',type:'number',label:'Quantidade',required:true,min:0,max:100}];
test('página combina formulário, indicadores, tabela e gráfico com registros próprios',()=>{
  const ui=defaults(fields);ui.components.unshift({id:'metrics',type:'metrics',title:'Indicadores',span:12,metrics:[{key:'count',label:'Registros'},{key:'sum:quantidade',label:'Quantidade'},{key:'average:quantidade',label:'Média'}]});
  ui.components.push({id:'chart',type:'chart',title:'Por unidade',span:6,chartType:'bars',groupBy:'unidade'});
  assert.equal(validate(ui,fields).source,'entries');
  const data=summarize([{values:{unidade:'A',quantidade:10}},{values:{unidade:'A',quantidade:20}},{values:{unidade:'B',quantidade:30}}],ui);
  assert.equal(data.metrics.count,3);assert.equal(data.metrics['sum:quantidade'],60);assert.equal(data.metrics['average:quantidade'],20);assert.deepEqual(data.charts.chart[0],{label:'A',value:2});
});
test('painel operacional não altera operações e soma só produtos concluídos',()=>{
  const ui={...defaults([]),source:'operations',actions:{create:false,edit:false,delete:false,export:true},components:[{id:'metrics',type:'metrics',title:'Produção',span:12,metrics:[{key:'products',label:'Produtos'}]}]};
  assert.equal(validate(ui,[]).source,'operations');
  const data=summarize([{status:'finished',qty_loaded:50,stopped_min:9},{status:'stopped',qty_loaded:0,stopped_min:3},{status:'interrupted',qty_loaded:10,stopped_min:2}],ui);
  assert.equal(data.metrics.products,50);assert.equal(data.metrics.active,1);assert.equal(data.metrics.stopped,1);assert.equal(data.metrics.stop_minutes,14);
  assert.throws(()=>validate({...ui,actions:{...ui.actions,edit:true}},[]));
});
test('construtor impede campos duplicados, indicador desconhecido e coluna arbitrária',()=>{
  const ui=defaults(fields);ui.components.push({...ui.components[0],id:'duplicate'});assert.throws(()=>validate(ui,fields));
  const table=defaults(fields);table.components[1].columns=['password_hash'];assert.throws(()=>validate(table,fields));
  const metric=defaults(fields);metric.components.push({id:'badmetric',type:'metrics',title:'X',span:12,metrics:[{key:'eval:codigo',label:'X'}]});assert.throws(()=>validate(metric,fields));
});
