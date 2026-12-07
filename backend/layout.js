'use strict';
const definitions={
  live:{blocks:['heading','metrics','filters','operations'],fields:[]},
  conferente:{blocks:['heading','picker','context','new-operation','operations'],fields:['l-service','l-vehicle','l-dock','l-product','l-qty','l-people','l-crew']},
  shift:{blocks:['heading','filters','overview','form','list'],fields:['f-date','f-client','f-unit','f-shift','f-supervisor','f-start','f-end','f-meta']},
  report:{blocks:['filters','notes','results'],fields:['r-date','r-client','r-unit','r-note']},
  management:{blocks:['heading','filters','results','actions','method'],fields:['mg-from','mg-to','mg-unit','mg-client','mg-shift']},
  users:{blocks:['heading','roles','overview','filters','form','list'],fields:['users-search','users-role','users-status','user-name','user-username','user-role','user-password']},
  catalogs:{blocks:['heading','companies','services','causes'],fields:['new-client','new-unit','new-service','cause-label','cause-group','cause-search']},
  account:{blocks:['heading','identity','password'],fields:['password-current','password-new','password-confirm']}
};
const defaults=()=>({accent:'#234c78',density:'compact',font_size:14,radius:5,screens:{}});
function validate(data){
  if(!data||!/^#[0-9a-fA-F]{6}$/.test(data.accent)||!['compact','comfortable'].includes(data.density)||!Number.isInteger(data.font_size)||data.font_size<12||data.font_size>18||!Number.isInteger(data.radius)||data.radius<0||data.radius>16||!data.screens||typeof data.screens!=='object'||Array.isArray(data.screens))throw new Error('Confira a cor, densidade, tamanho da fonte e bordas.');
  for(const [key,s] of Object.entries(data.screens)){
    const d=Object.hasOwn(definitions,key)?definitions[key]:null;if(!d||!s||typeof s!=='object'||['title','menu','description'].some(k=>s[k]!==undefined&&(typeof s[k]!=='string'||s[k].length>(k==='description'?500:100))))throw new Error('Configuração de tela inválida.');
    if(!Array.isArray(s.blocks)||s.blocks.length!==d.blocks.length||new Set(s.blocks.map(b=>b.key)).size!==d.blocks.length||s.blocks.some(b=>!d.blocks.includes(b.key)||typeof b.visible!=='boolean'))throw new Error('Confira as seções da tela.');
    if(!s.labels||typeof s.labels!=='object'||Array.isArray(s.labels)||Object.entries(s.labels).some(([id,label])=>!d.fields.includes(id)||typeof label!=='string'||label.length>100))throw new Error('Rótulo de campo inválido.');
  }
  return {accent:data.accent,density:data.density,font_size:data.font_size,radius:data.radius,screens:data.screens};
}
module.exports={definitions,defaults,validate};
