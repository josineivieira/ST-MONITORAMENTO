'use strict';
(() => {
  let current=null,initialized=false,version=0,actionRows=[],editingId=null;
  const $m=s=>document.querySelector(s);
  const show=n=>n===null||n===undefined?'—':num(n);
  const date=s=>s.split('-').reverse().join('/');
  const shiftDate=(s,n)=>{const d=new Date(s+'T12:00:00');d.setDate(d.getDate()+n);return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;};
  const options=(id,values)=>{const el=$m(id),selected=el.value;el.innerHTML=el.options[0].outerHTML+values.map(v=>`<option value="${esc(v)}">${esc(v)}</option>`).join('');if(values.includes(selected))el.value=selected;};
  function init(){
    if(initialized)return;initialized=true;
    $m('#mg-to').value=todayISO();$m('#mg-from').value=shiftDate(todayISO(),-6);
    options('#mg-unit',catalogs.units);options('#action-unit',catalogs.units);options('#mg-client',catalogs.clients);options('#mg-shift',catalogs.shifts);
    $m('#action-cause').innerHTML='<option value="">Sem causa específica</option>'+catalogs.causes.map(c=>`<option value="${c.code}">${c.code} — ${esc(c.label)}</option>`).join('');
    $m('#action-due').value=shiftDate(todayISO(),7);
  }
  const params=()=>new URLSearchParams({from:$m('#mg-from').value,to:$m('#mg-to').value,unit:$m('#mg-unit').value,client:$m('#mg-client').value,shift:$m('#mg-shift').value});
  function delta(value,previous,unit,lower=false){
    if(!current.previous.shifts||value===null||previous===null)return '<span class="metric-change neutral">Sem base comparável</span>';
    const d=Math.round((value-previous)*100)/100;
    return `<span class="metric-change ${d===0?'neutral':(lower?d<0:d>0)?'positive':'negative'}">${d>0?'+':''}${show(d)} ${unit} ante o período anterior</span>`;
  }
  function trend(rows){
    const w=1000,h=220,left=44,right=20,top=20,bottom=185,max=Math.max(1,...rows.flatMap(d=>[d.done,d.meta]));
    const x=i=>left+i*(w-left-right)/Math.max(1,rows.length-1),y=v=>bottom-v/max*(bottom-top);
    return `<svg viewBox="0 0 ${w} ${h}" class="trend-chart" role="img" aria-labelledby="trend-title"><title id="trend-title">Veículos concluídos e metas por data do turno</title>${[...new Set([0,Math.ceil(max/2),max])].map(v=>`<path d="M${left} ${y(v)}H${w-right}" class="chart-grid"/><text x="${left-8}" y="${y(v)+4}" text-anchor="end">${show(v)}</text>`).join('')}<polyline class="line-target" points="${rows.map((d,i)=>`${x(i)},${y(d.meta)}`).join(' ')}"/><polyline class="line-done" points="${rows.map((d,i)=>`${x(i)},${y(d.done)}`).join(' ')}"/>${rows.map((d,i)=>`<circle cx="${x(i)}" cy="${y(d.done)}" r="3" class="trend-point"><title>${date(d.date)}: ${d.done} concluídos; meta ${d.meta}; ${d.shifts} turno(s)</title></circle>`).join('')}${rows.filter((_,i)=>i%Math.max(1,Math.ceil(rows.length/7))===0||i===rows.length-1).map(d=>`<text x="${x(rows.indexOf(d))}" y="${h-9}" text-anchor="middle">${d.date.slice(8)}/${d.date.slice(5,7)}</text>`).join('')}</svg>`;
  }

  function ranking(title,rows){return `<section class="card analysis-panel management-ranking"><h3>${title}</h3><div class="table-scroll"><table><thead><tr><th>Grupo</th><th>Concluídos / meta</th><th>Meta atingida</th><th>Tempo parado</th><th>Equipe presente / prevista</th></tr></thead><tbody>${rows.map(r=>`<tr><td><strong>${esc(r.name)}</strong><small>${r.open_shifts?'Há turnos em andamento':'Turnos encerrados'}${r.without_target?` · ${r.without_target} sem meta`:''}</small></td><td>${r.done} / ${r.meta||'—'}</td><td><span class="attainment-value">${show(r.attainment)}${r.attainment===null?'':'%'}</span></td><td>${num(r.stopped_minutes)} min</td><td>${r.present} / ${r.planned}</td></tr>`).join('')||'<tr><td colspan="5">Sem turnos no período selecionado.</td></tr>'}</tbody></table></div></section>`;}
  function render(r){
    current=r;const t=r.totals,p=r.previous;
    const causes=[...r.pareto].sort((a,b)=>b.minutes-a.minutes),top=causes[0];
    const scope=[date(r.filters.from)+' a '+date(r.filters.to),r.filters.unit||'Todas as unidades',r.filters.client||'Todas as empresas',r.filters.shift||'Todos os turnos'];
    const compare=(value,previous,unit,lower=false)=>delta(value,previous,unit,lower);
    const categories=[['Processos',r.pareto.filter(c=>c.kind==='process')],['Mão de obra',r.pareto.filter(c=>c.kind==='labor')],['Não identificada',r.pareto.filter(c=>c.kind==='unknown')]];
    $m('#management-out').innerHTML=`<div class="management-scope"><span>${scope.map(esc).join(' · ')}</span><small>Comparativo: ${date(p.from)} a ${date(p.to)} · ${t.shifts} turnos · ${t.open_shifts} em andamento · Atualizado às ${new Date(r.generated_at).toLocaleTimeString('pt-BR',{hour:'2-digit',minute:'2-digit'})}</small></div>
      ${!t.shifts?'<div class="empty">Nenhum turno encontrado. Ajuste o período ou os filtros.</div>':''}
      ${metricCards([['Veículos concluídos',num(t.done),compare(t.done,p.done,'veículos'),'production'],['Meta atingida',`${show(t.attainment)}<em>${t.attainment===null?'':'%'}</em>`,`${t.targeted_done} de ${t.meta} veículos em turnos com meta`],['Tempo parado',`${num(t.stopped_minutes)} <em>min</em>`,compare(t.stopped_minutes,p.stopped_minutes,'min',true),'downtime'],['Equipe presente',`${t.present} <em>/ ${t.planned}</em>`,`${t.absences} faltas por função · soma dos turnos`]])}
      <div class="report-reading"><span class="reading-mark"></span><div><strong>${!t.shifts?'Selecione um período com operação':t.attainment===null?'Há turnos sem meta definida':t.attainment>=100?'A produção alcançou a meta do período':`${t.gap} veículos faltantes nas metas dos turnos`}</strong><p>${top?`${esc(top.label)} concentra ${num(top.minutes)} min de tempo parado (${num(t.stopped_minutes?top.minutes/t.stopped_minutes*100:0)}% do total).`:'Nenhuma parada encerrada no período.'} ${t.open_shifts?'Os resultados ainda incluem turnos em andamento.':''}</p></div></div>
      <div class="management-secondary"><span><b>${t.active}</b> veículos ativos</span><span><b>${t.interrupted}</b> interrompidos</span><span><b>${show(t.cycle_minutes)} min</b> tempo médio dos veículos concluídos</span><span><b>${num(t.products)}</b> produtos carregados</span></div>
      <section class="card analysis-panel management-trend"><div class="analysis-title"><div><h3>Produção ao longo do período</h3><p>Veículos concluídos e meta por dia</p></div><div class="chart-legend"><span class="legend-done">Concluídos</span><span class="legend-target">Meta</span></div></div>${trend(r.trend)}<details><summary>Ver números por dia</summary><div class="table-scroll"><table><thead><tr><th>Data</th><th>Turnos</th><th>Concluídos</th><th>Meta</th><th>Tempo parado</th></tr></thead><tbody>${r.trend.map(d=>`<tr><td>${date(d.date)}</td><td>${d.shifts}</td><td>${d.done}</td><td>${d.meta||'—'}</td><td>${num(d.stopped_minutes)} min</td></tr>`).join('')}</tbody></table></div></details></section>
      <div class="analysis-grid"><section class="card analysis-panel"><h3>Principais motivos de parada</h3><p class="panel-caption">Ordenados por duração. Soma das paradas encerradas por veículo.</p>${causeBars(causes)}</section><section class="card analysis-panel"><h3>Onde se concentra o tempo parado</h3><p class="panel-caption">Participação por tipo de ocorrência</p><div class="loss-distribution">${categories.map(([label,items])=>{const m=items.reduce((n,c)=>n+c.minutes,0);return `<div><span>${label}</span><strong>${num(m)} <small>min</small></strong><i style="--share:${t.stopped_minutes?m/t.stopped_minutes*100:0}%"></i><small>${num(t.stopped_minutes?m/t.stopped_minutes*100:0)}% do total</small></div>`;}).join('')}</div><div class="team-impact"><span>Impacto acumulado na equipe</span><strong>${num(minutePeople(t))} <small>min-pessoa</small></strong><p>Duração das paradas × pessoas afetadas.</p></div>${timeExplanation()}</section></div>
      <section class="card analysis-panel"><h3>Resultado por tipo de serviço</h3><div class="table-scroll"><table><thead><tr><th>Serviço</th><th>Operações</th><th>Concluídas</th><th>Ativas</th><th>Produtos movimentados</th><th>Tempo parado</th></tr></thead><tbody>${(r.services||[]).map(x=>`<tr><td><strong>${esc(x.name)}</strong></td><td>${x.total}</td><td>${x.done}</td><td>${x.active}</td><td>${num(x.products)}</td><td>${num(x.stopped_minutes)} min</td></tr>`).join('')||'<tr><td colspan="6">Sem operações neste período.</td></tr>'}</tbody></table></div></section>
      ${ranking('Resultado por unidade',r.units)}<details class="card analysis-panel"><summary>Comparar turnos e clientes</summary>${ranking('Por turno',r.shifts)}${ranking('Por cliente',r.clients)}</details>
      <section class="card analysis-panel"><h3>Causas e ações de melhoria</h3><p class="panel-caption">Crie uma ação com responsável e prazo para acompanhar a correção.</p><div class="table-scroll"><table><thead><tr><th>Causa</th><th>Ocorrências</th><th>Tempo parado</th><th>Impacto na equipe</th><th>Acompanhamento</th></tr></thead><tbody>${causes.map(c=>`<tr><td><strong>${esc(c.code)} · ${esc(c.label)}</strong><small>${esc(c.group)}</small></td><td>${c.count}</td><td>${num(c.minutes)} min</td><td>${num(c.people_minutes??c.hh*60)} min-pessoa</td><td><button class="btn" data-action-cause="${esc(c.code)}">Criar ação</button></td></tr>`).join('')||'<tr><td colspan="5">Nenhuma parada encerrada no período.</td></tr>'}</tbody></table></div></section>
      <details class="card analysis-panel supporting-data"><summary>Conferência dos dados e capacidade da equipe${r.alerts.length?` · ${r.alerts.length} avisos`:''}</summary>${r.alerts.map(a=>`<p class="data-alert ${a.level}">${esc(a.text)}</p>`).join('')}<div class="supporting-metrics"><p><b>${show(t.coverage)}${t.coverage===null?'':'%'}</b> de cobertura do efetivo previsto</p><p><b>${num(t.hh_available*60)} min-pessoa</b> de capacidade na jornada completa</p><p><b>${show(t.loss_rate)}${t.loss_rate===null?'':'%'}</b> da capacidade comprometida por paradas</p></div><p class="muted">A capacidade considera a jornada completa, inclusive em turnos abertos. Quando a jornada não foi informada, usa 480 minutos por pessoa. Efetivo é somado por turno; uma pessoa em dois turnos entra duas vezes. O percentual de meta usa somente turnos com meta definida.</p></details>`;
  }
  window.loadManagement=async()=>{
    if(authUser?.role!=='gestor')return;init();
    const requestVersion=++version,query=params(),message=$m('#mg-message'),button=$m('#management-filters button[type="submit"]');
    message.className='msg';message.textContent='Atualizando indicadores…';button.disabled=true;
    try{
      const r=await api('/api/management?'+query);
      if(requestVersion!==version||!authUser)return;
      for(const [id,values] of [['#mg-unit',r.units.map(x=>x.name)],['#action-unit',r.units.map(x=>x.name)],['#mg-client',r.clients.map(x=>x.name)],['#mg-shift',r.shifts.map(x=>x.name)]]){const el=$m(id);for(const value of values)if(![...el.options].some(o=>o.value===value)){const o=document.createElement('option');o.value=value;o.textContent=value;el.append(o);}}
      render(r);message.textContent='';await loadActions(r.filters.unit);
    }catch(e){if(requestVersion===version){message.textContent=e.message;message.className='msg err';}}
    finally{if(requestVersion===version)button.disabled=false;}
  };
  window.clearManagement=()=>{version++;current=null;initialized=false;actionRows=[];editingId=null;$m('#form-action').reset();$m('#form-action').hidden=true;$m('#action-toggle').textContent='＋ Nova ação';$m('#action-toggle').setAttribute('aria-expanded','false');};
  $m('#management-filters').addEventListener('submit',e=>{e.preventDefault();window.loadManagement();});
  $m('#management-filters').addEventListener('change',()=>{$m('#mg-message').textContent='Filtros alterados. Clique em Aplicar filtros para atualizar os resultados.';});
  document.querySelectorAll('[data-mg-days]').forEach(b=>b.addEventListener('click',()=>{$m('#mg-to').value=todayISO();$m('#mg-from').value=shiftDate(todayISO(),1-Number(b.dataset.mgDays));window.loadManagement();}));
  function actionForm(code='',record=null){if(!record&&editingId){$m('#form-action').reset();$m('#action-due').value=shiftDate(todayISO(),7);}editingId=record?.id||null;$m('#form-action').hidden=false;$m('#action-toggle').textContent='✕ Fechar ação';$m('#action-toggle').setAttribute('aria-expanded','true');$m('#action-unit').value=current?.filters.unit||'';$m('#action-cause').value=code;if(code)$m('#action-title').value='Investigar: '+(catalogs.causes.find(c=>c.code===code)?.label||code);if(record){for(const [id,key] of [['#action-title','title'],['#action-owner','owner'],['#action-due','due_date'],['#action-unit','unit'],['#action-cause','cause_code'],['#action-notes','notes']])$m(id).value=record[key]||'';}$m('#form-action button[type="submit"]').textContent=record?'Salvar alterações':'Salvar ação';$m('#form-action').scrollIntoView({behavior:'smooth',block:'center'});$m('#action-title').focus();}
  $m('#management-out').addEventListener('click',e=>{const b=e.target.closest('[data-action-cause]');if(b)actionForm(b.dataset.actionCause);});
  $m('#action-toggle').addEventListener('click',()=>{if($m('#form-action').hidden)actionForm();else{$m('#form-action').hidden=true;$m('#action-toggle').textContent='＋ Nova ação';$m('#action-toggle').setAttribute('aria-expanded','false');}});
  async function loadActions(unit=''){
    const requestVersion=version;const rows=await api('/api/actions?'+new URLSearchParams({unit}));if(authUser?.role!=='gestor'||version!==requestVersion||current?.filters.unit!==unit)return;actionRows=rows;
    const today=todayISO(),overdue=rows.filter(a=>a.status!=='done'&&a.due_date<today).length;
    $m('#action-list').innerHTML=`<p class="action-counts">${rows.filter(a=>a.status!=='done').length} pendentes • <strong>${overdue} atrasadas</strong> • ${rows.filter(a=>a.status==='done').length} concluídas</p>`+rows.map(a=>`<article class="card management-action ${a.status!=='done'&&a.due_date<today?'overdue':''}"><div><h4>${esc(a.title)}</h4><p>${esc(a.owner)} • Prazo ${date(a.due_date)} • ${esc(a.unit||'Corporativa')}${a.cause_code?' • Causa '+esc(a.cause_code):''}${a.status!=='done'&&a.due_date<today?' • ATRASADA':''}</p>${a.notes?`<p class="muted">${esc(a.notes)}</p>`:''}<small>Criada por ${esc(a.created_by_name)}</small><button type="button" class="btn action-edit" data-action-edit="${a.id}">Editar</button></div><label>Status<select data-action-status="${a.id}">${[['open','Aberta'],['doing','Em andamento'],['done','Concluída']].map(([v,l])=>`<option value="${v}" ${v===a.status?'selected':''}>${l}</option>`).join('')}</select></label></article>`).join('')+(rows.length?'':'<p class="empty">Nenhuma ação registrada para esta unidade.</p>');
  }
  $m('#form-action').addEventListener('submit',async e=>{
    e.preventDefault();e.submitter.disabled=true;$m('#action-message').textContent='';
    try{await api(editingId?'/api/actions/'+editingId:'/api/actions',{method:editingId?'PUT':'POST',body:JSON.stringify({title:$m('#action-title').value,owner:$m('#action-owner').value,due_date:$m('#action-due').value,unit:$m('#action-unit').value,cause_code:$m('#action-cause').value,notes:$m('#action-notes').value})});editingId=null;$m('#form-action').reset();$m('#action-due').value=shiftDate(todayISO(),7);$m('#form-action').hidden=true;$m('#action-toggle').textContent='＋ Nova ação';$m('#action-toggle').setAttribute('aria-expanded','false');await loadActions(current?.filters.unit||'');toast('Ação registrada.');}
    catch(err){$m('#action-message').textContent=err.message;$m('#action-message').className='msg err';}finally{e.submitter.disabled=false;}
  });
  $m('#action-list').addEventListener('click',e=>{const b=e.target.closest('[data-action-edit]');if(b){const a=actionRows.find(a=>a.id===Number(b.dataset.actionEdit));if(a)actionForm('',a);}});
  $m('#action-list').addEventListener('change',async e=>{
    const select=e.target.closest('[data-action-status]');if(!select)return;select.disabled=true;
    try{await api('/api/actions/'+select.dataset.actionStatus,{method:'PUT',body:JSON.stringify({status:select.value})});await loadActions(current?.filters.unit||'');toast('Status atualizado.');}catch(err){toast(err.message,true);await loadActions(current?.filters.unit||'');}
  });
  $m('#mg-excel').addEventListener('click',async()=>{
    if(!current){toast('Aplique os filtros antes de exportar.',true);return;}
    const button=$m('#mg-excel'),userId=authUser?.id,filters={...current.filters};
    button.disabled=true;button.textContent='Preparando Excel…';
    try{
      const response=await fetch('/api/management.xlsx?'+new URLSearchParams(filters),{headers:{Accept:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'}});
      if(response.status===401)lockWorkspace();
      if(!response.ok){const error=await response.json().catch(()=>({}));throw new Error(error.error||'Não foi possível exportar o Excel.');}
      const blob=await response.blob();
      if(authUser?.id!==userId)return;
      const url=URL.createObjectURL(blob),link=document.createElement('a');
      link.href=url;link.download='st-gerencial-'+filters.from+'-'+filters.to+'.xlsx';document.body.append(link);link.click();link.remove();
      setTimeout(()=>URL.revokeObjectURL(url),1000);toast('Excel preparado para download.');
    }catch(err){toast(err.message,true);}finally{button.disabled=false;button.textContent='Exportar Excel';}
  });
  $m('#mg-summary').addEventListener('click',()=>{
    if(!current){toast('Aplique os filtros antes de gerar o resumo.',true);return;}
    const r=current,t=r.totals,p=r.previous;
    const top=[...r.pareto].sort((a,b)=>b.minutes-a.minutes);
    const lines=[
      `RELATÓRIO DIÁRIO DE ACOMPANHAMENTO OPERACIONAL | ${date(r.filters.from)} a ${date(r.filters.to)}`,
      `${r.filters.unit||'Todas as unidades'} · ${r.filters.client||'Todas as empresas'} · ${r.filters.shift||'Todos os turnos'}`,
      `Produção: ${t.done} veículos concluídos. Meta atingida: ${show(t.attainment)}${t.attainment===null?'':'%'} (${t.targeted_done}/${t.meta} nos turnos com meta).`,
      `Tempo parado: ${num(t.stopped_minutes)} min, em ${t.stoppages} paradas encerradas.`,
      `Impacto na equipe: ${num(minutePeople(t))} min-pessoa (duração × pessoas afetadas).`,
      `Equipe: ${t.present}/${t.planned} presentes/previstos, somados por turno. Faltas por função: ${t.absences}.`,
      p.shifts?`Período anterior: ${p.done} veículos concluídos e ${num(p.stopped_minutes)} min parados.`:'Sem período anterior para comparação.',
      'Serviços realizados:',...(r.services||[]).map(x=>`• ${x.name}: ${x.done} concluídas / ${x.total} operações • ${num(x.stopped_minutes)} min de paradas`),
      'Principais causas por tempo parado:',...top.slice(0,5).map(c=>`• ${c.label}: ${num(c.minutes)} min · ${c.count} ocorrência(s)`),
      ...r.alerts.map(a=>'Aviso: '+a.text),
      'Tempo parado soma as paradas de cada veículo, inclusive simultâneas. Paradas abertas ainda não entram no total consolidado.'
    ];
    $m('#client-card-area').hidden=true;$m('#download-client-card').hidden=true;$m('#summary-text').open=true;
    $m('#report-summary').value=lines.join('\n');window.reportSummaryTrigger=$m('#mg-summary');$m('#report-modal-title').textContent='Resumo executivo';$m('#report-modal').hidden=false;document.body.classList.add('modal-open');$m('#report-close').focus();
  });
  $m('#mg-daily').addEventListener('click',()=>{if(!current){toast('Aplique os filtros primeiro.',true);return;}$('#r-date').value=current.filters.to;$('#r-client').value=current.filters.client||'';$('#r-unit').value=current.filters.unit||'';$('#r-note').value='';document.querySelector('[data-tab="report"]').click();});
  $m('#mg-print').addEventListener('click',()=>{if(!current){toast('Aplique os filtros antes de imprimir.',true);return;}window.print();});
})();
