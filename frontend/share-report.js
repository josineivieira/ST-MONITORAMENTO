'use strict';
(() => {
  let exportCanvas=null, exportName='';
  const unique=values=>[...new Set(values.filter(Boolean))];
  const textVehicle=s=>String(s||'Não informado').toUpperCase();
  window.prepareDailyCard=async r=>{
    const clients=unique(r.shifts.map(s=>s.client));
    if(!r.filters?.client&&clients.length>1){$('#r-client').focus();throw new Error('Selecione uma empresa no relatório para gerar o card do cliente.');}
    const company=r.filters?.client||clients[0]||'Empresa não informada';
    const units=unique(r.shifts.map(s=>s.unit));
    const unit=r.filters?.unit||units.join(' / ')||'Unidade não informada';
    const note=$('#r-note').value.trim();
    const status={finished:'Concluído',loading:'Em operação',stopped:'Parado',interrupted:'Interrompido'};
    const lines=[`ST SERVIÇOS DE LOGÍSTICA | RELATÓRIO DO DIA`,`${r.date.split('-').reverse().join('/')} • ${r.is_partial?'Em andamento':'Consolidado'}`,`EMPRESA: ${company}`,`UNIDADE: ${unit}`,'',`Produção: ${r.vehicles_done} ${r.vehicles_done===1?'veículo concluído':'veículos concluídos'}${r.meta_vehicles?` / meta de ${r.meta_vehicles}`:''} • ${num(r.products_loaded)} produtos`,`Equipe: ${r.present} presentes / ${r.planned} previstos`,`Paradas encerradas: ${r.stoppages} • ${num(r.stopped_minutes)} min (soma por veículo)`,'','OPERAÇÕES POR VEÍCULO',...r.loadings.map(l=>`${textVehicle(l.vehicle_number)} • ${l.service_type||'Ovação'} • ${l.vehicle_type} • ${l.unit} • Doca ${l.dock||'—'}\n${operationStatus(l)} • ${num(l.qty_loaded)} movimentados • ${num(l.stopped_min)} min de paradas`),'','OCORRÊNCIAS',...r.stoppage_details.map(st=>`${textVehicle(st.vehicle_number)} • ${st.unit||unit}\n${st.service_type||'Ovação'} • ${st.label} • ${hm(st.started_at)} às ${st.status==='open'?'agora':hm(st.ended_at)} • ${num(st.duration_min)} min${st.status==='open'?' (em andamento)':''}`),...(!r.stoppage_details.length?['Nenhuma parada registrada.']:[]),...(note?['','RELATO DA OPERAÇÃO',note]:[]),'','Paradas em andamento não entram no total encerrado. Tempos simultâneos de veículos diferentes são somados.'];
    $('#report-summary').value=lines.join('\n');
    const canvas=document.createElement('canvas');canvas.width=1080;
    const ctx=canvas.getContext('2d');
    let y=0;const commands=[];
    const rect=(x,top,w,h,color)=>commands.push(()=>{ctx.fillStyle=color;ctx.fillRect(x,top,w,h);});
    const line=(text,x,top,size=24,color='#243c53',weight=400)=>commands.push(()=>{ctx.font=`${weight} ${size}px "Segoe UI",Arial,sans-serif`;ctx.fillStyle=color;ctx.fillText(String(text),x,top);});
    const wrap=(value,x,width,size=24,color='#243c53',weight=400)=>{
      ctx.font=`${weight} ${size}px "Segoe UI",Arial,sans-serif`;
      for(const paragraph of String(value).split('\n')){
        let row='';for(const word of paragraph.split(/\s+/)){
          if(ctx.measureText(row+(row?' ':'')+word).width>width&&row){line(row,x,y,size,color,weight);y+=size*1.45;row='';}
          if(ctx.measureText(word).width>width){for(const char of word){if(ctx.measureText(row+char).width>width){line(row,x,y,size,color,weight);y+=size*1.45;row='';}row+=char;}}
          else row+=(row?' ':'')+word;
        }line(row,x,y,size,color,weight);y+=size*1.45;
      }
    };
    rect(0,0,1080,12,'#214e7b');
    line('ST SERVIÇOS DE LOGÍSTICA',214,65,21,'#51677f',600);
    line('Relatório da operação',214,112,37,'#183b60',650);
    line(r.date.split('-').reverse().join('/')+'  •  '+(r.is_partial?'EM ANDAMENTO':'CONSOLIDADO'),214,151,20,'#708298');
    y=225;line('EMPRESA',56,y,18,'#7a8a9b',600);y+=42;wrap(company,56,968,36,'#183b60',650);
    y+=13;line('UNIDADE',56,y,18,'#7a8a9b',600);y+=36;wrap(unit,56,968,29,'#34536f',600);
    y+=24;const metrics=[['VEÍCULOS CONCLUÍDOS',String(r.vehicles_done)],['PRODUTOS MOVIMENTADOS',num(r.products_loaded)],['TEMPO PARADO',num(r.stopped_minutes)+' min']];
    metrics.forEach(([label,value],i)=>{const x=56+i*329;rect(x,y,310,126,i===0?'#193b60':'#f0f4f8');line(label,x+18,y+31,15,i===0?'#dce8f4':'#677c92',600);line(value,x+18,y+91,43,i===0?'#fff':'#254a6e',650);});
    y+=163;wrap(`Equipe: ${r.present} presentes / ${r.planned} previstos  •  ${r.meta_vehicles?`Meta: ${r.meta_vehicles} veículos`:'Meta não informada'}`,56,968,23,'#586f86');
    y+=8;wrap(`${r.stoppages} ${r.stoppages===1?'parada encerrada':'paradas encerradas'}. Tempo parado somado por veículo.`,56,968,21,'#7a899a');
    const section=title=>{y+=36;rect(56,y,968,2,'#dce5ee');y+=45;line(title,56,y,25,'#183b60',650);y+=39;};
    section('Operações por veículo');
    if(!r.loadings.length)wrap('Nenhum carregamento registrado neste recorte.',56,968,23,'#718195');
    for(const l of r.loadings){
      wrap(textVehicle(l.vehicle_number),56,968,31,'#234e79',700);
      wrap(`${l.service_type||'Ovação'} • ${l.vehicle_type} • ${l.unit} • Doca ${l.dock||'—'}`,56,968,22,'#657d93');
      wrap(`${operationStatus(l)} • ${num(l.qty_loaded)} movimentados • ${num(l.stopped_min)} min de paradas`,56,968,23,'#405d77');y+=20;
    }
    section('Ocorrências e motivos de parada');
    if(!r.stoppage_details.length)wrap('Nenhuma parada registrada.',56,968,24,'#52735e');
    for(const st of r.stoppage_details){
      wrap(`${textVehicle(st.vehicle_number)} • ${st.unit||unit}`,56,968,29,'#234e79',650);
      wrap((st.service_type||'Ovação')+' · '+st.label,56,968,25,'#526b83');
      wrap(`${hm(st.started_at)} às ${st.status==='open'?'agora':hm(st.ended_at)} • ${num(st.duration_min)} min • ${st.people_affected} pessoa(s) afetada(s)${st.status==='open'?' • Em andamento':''}`,56,968,22,'#95662b');y+=20;
    }
    if(note){section('Relato da operação');wrap(note,56,968,24,'#526b83');}
    y+=27;rect(56,y,968,2,'#dce5ee');y+=35;
    wrap('Paradas em andamento não entram no total encerrado. Intervalos simultâneos de veículos diferentes são somados.',56,968,19,'#7c8b9b');
    y+=22;line('RDAO • ST Serviços de Logística',56,y,19,'#7c8b9b');
    canvas.height=Math.ceil(y+44);ctx.fillStyle='#fff';ctx.fillRect(0,0,1080,canvas.height);commands.forEach(draw=>draw());
    try{const logo=new Image();logo.src='assets/st-logo.png';await logo.decode();ctx.drawImage(logo,56,38,126,90);}catch{/* Header remains readable when the logo is unavailable. */}
    const png=canvas.toDataURL('image/png');
    exportCanvas=canvas;exportName=`relatorio-${company}-${unit}-${r.date}`.replace(/[^\p{L}\p{N}._-]+/gu,'-')+'.png';
    $('#client-card-preview').src=png;$('#client-card-preview').alt=`Relatório de ${company}, ${unit}, ${r.date}`;
    $('#client-card-area').hidden=false;$('#download-client-card').hidden=false;
  };
  $('#download-client-card').addEventListener('click',()=>{
    if(!exportCanvas)return;
    exportCanvas.toBlob(blob=>{if(!blob){toast('Não foi possível gerar a imagem.',true);return;}const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=exportName;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);},'image/png');
  });
})();
