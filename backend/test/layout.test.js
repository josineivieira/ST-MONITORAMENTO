'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {defaults,definitions,validate}=require('../layout');
test('layout aceita textos, ordem e visibilidade de seções conhecidas',()=>{
  const layout=defaults();layout.screens.live={title:'Central de operações',menu:'Monitoramento',description:'Operações de hoje',labels:{},blocks:[...definitions.live.blocks].reverse().map(key=>({key,visible:key!=='heading'}))};
  assert.equal(validate(layout).screens.live.blocks[0].key,'operations');
  assert.equal(validate(layout).screens.live.title,'Central de operações');
});
test('layout rejeita estilos arbitrários, seções desconhecidas e campos de outras telas',()=>{
  assert.throws(()=>validate({...defaults(),accent:'red;display:none'}));
  assert.throws(()=>validate({...defaults(),font_size:100}));
  assert.throws(()=>validate({...defaults(),screens:JSON.parse('{"constructor":{}}')}));
  const layout=defaults();layout.screens.live={title:'Painel',labels:{password:'Senha'},blocks:definitions.live.blocks.map(key=>({key,visible:true}))};
  assert.throws(()=>validate(layout));layout.screens.live.labels={};layout.screens.live.blocks[0].key='settings';assert.throws(()=>validate(layout));
});
