/* RDAO Tempo Real — ST Logística (frontend).
   Chama a API do backend (mesma origem). Atualiza o painel ao vivo
   a cada 15 s, como no sistema do Muse. */
'use strict';

let authUser=null, csrfToken=null, pollTimer=null, setupRequired=false;
const api = (p, opts) => fetch(p, {
  headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrfToken || '' },
  ...(opts || {}),
}).then(async (r) => {
  const d = await r.json().catch(() => ({}));
  if (r.status===401 && !p.startsWith('/api/auth/')) lockWorkspace();
  if (!r.ok) throw new Error(d.error || `Erro ${r.status}`);
  return d;
});

const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
function operationStatus(operation){
  if(operation.cancelled_at)return 'Cancelado';
  if(operation.status==='stopped')return 'Parado';
  if(operation.status==='finished')return 'Concluído';
  if(operation.status==='interrupted')return 'Interrompido';
  return operation.service_type==='Desova'?'Descarregando':(!operation.service_type||operation.service_type==='Ovação')?'Carregando':'Em operação';
}
const fmtDur = (min) => {const m=Math.max(0,Math.round(min));return `${String(Math.floor(m/60)).padStart(2,'0')}:${String(m%60).padStart(2,'0')}`;};
const todayISO = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const hm = iso => {
  if(!iso)return '--:--';
  const instant=new Date(iso);
  return Number.isFinite(instant.getTime())?instant.toLocaleTimeString('pt-BR',{hour:'2-digit',minute:'2-digit',hourCycle:'h23'}):'--:--';
};

let catalogs = null;
let stopTarget = null;   // loading id da parada em aberto no modal
let stopCode = null;
let stopPeople = 0;
let stopMax=1;

let toastTimer;
function toast(message,error=false){const el=$('#toast');el.textContent=message;el.classList.toggle('error',error);el.hidden=false;clearTimeout(toastTimer);toastTimer=setTimeout(()=>{el.hidden=true;},4500);}
window.addEventListener('unhandledrejection',e=>{toast(e.reason?.message || 'Não foi possível atualizar os dados.',true);});

document.querySelectorAll('#form-shift,#form-loading,#form-finish').forEach(form=>form.addEventListener('invalid',e=>{const details=e.target.closest('details');if(details)details.open=true;},true));
// ---------- relógio ----------
function updateClock(){ $('#clock').textContent = new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }); }
updateClock();setInterval(updateClock,1000);

// ---------- abas ----------
document.querySelectorAll('.tab').forEach((b) => b.addEventListener('click', () => {
  if(!authUser || (authUser.role==='conferente' && !['conferente','shift','account'].includes(b.dataset.tab)))return;
  if(authUser?.role==='gestor' && ['shift','conferente'].includes(b.dataset.tab))return;
  document.querySelectorAll('.tab').forEach((t) => t.classList.remove('active'));
  document.querySelectorAll('.panel').forEach((p) => p.classList.remove('active'));
  b.classList.add('active');
  $('#tab-' + b.dataset.tab).classList.add('active');
  if (b.dataset.tab === 'live') loadLive();
  if (b.dataset.tab === 'report') loadReport();
  if (b.dataset.tab === 'users') loadUsers();
  if(b.dataset.tab==='settings'&&window.loadSettings)window.loadSettings();
  if(b.dataset.tab==='administration'&&window.loadAdministration)window.loadAdministration();
  if(b.dataset.tab==='custom'&&window.loadCustomScreens)window.loadCustomScreens();
  if (b.dataset.tab === 'management' && window.loadManagement) window.loadManagement();
  if (['shift', 'conferente'].includes(b.dataset.tab)) loadShifts();
}));

// ---------- catálogos ----------
async function loadCatalogs() {
  catalogs = await api('/api/catalogs');
  for(const [id,values,label] of [['r-client',catalogs.clients,'Todas as empresas'],['r-unit',catalogs.units,'Todas as unidades']])$('#'+id).innerHTML=`<option value="">${label}</option>`+values.map(v=>`<option>${esc(v)}</option>`).join('');
  $('#f-client').innerHTML = '<option value="">Selecione a empresa</option>'+catalogs.clients.map((c) => `<option>${esc(c)}</option>`).join('');
  $('#f-unit').innerHTML = '<option value="">Selecione a unidade</option>'+catalogs.units.map((c) => `<option>${esc(c)}</option>`).join('');
  $('#list-units').innerHTML = catalogs.units.map((u) => `<li>${esc(u)} <button data-gestor data-kind="unit" data-v="${esc(u)}">remover</button></li>`).join('');
  $('#list-clients').innerHTML = catalogs.clients.map((c) => `<li>${esc(c)} <button data-gestor data-kind="client" data-v="${esc(c)}">remover</button></li>`).join('');
  document.querySelectorAll('#list-units button, #list-clients button').forEach((b) => b.addEventListener('click', async () => {
    if (!confirm(`Remover ${b.dataset.v}?`)) return;
    await api(`/api/catalogs/${b.dataset.kind}/${encodeURIComponent(b.dataset.v)}`, { method: 'DELETE' });
    loadCatalogs();
  }));
  const groups = {};
  catalogs.causes.forEach((c) => { (groups[c.group] = groups[c.group] || []).push(c); });
  renderServices();
  renderCauseCatalog();
}

async function addCatalog(kind, inputEl) {
  const v = inputEl.value.trim();
  if (!v) return;
  await api('/api/catalogs', { method: 'POST', body: JSON.stringify({ kind, value: v }) });
  inputEl.value = '';
  await loadCatalogs();
}
for(const kind of ['unit','client'])$('#form-'+kind).addEventListener('submit',async e=>{e.preventDefault();const b=e.submitter;b.disabled=true;try{await addCatalog(kind,$('#new-'+kind));toast(kind==='unit'?'Unidade cadastrada.':'Empresa cadastrada.');}catch(err){toast(err.message,true);}finally{b.disabled=false;}});

function renderServices(){
  const selected=$('#l-service').value;
  $('#l-service').innerHTML='<option value="">Selecione o serviço</option>'+(catalogs.services||[]).map(name=>`<option>${esc(name)}</option>`).join('');
  if((catalogs.services||[]).includes(selected))$('#l-service').value=selected;
  $('#list-services').innerHTML=(catalogs.services||[]).map(name=>`<li><strong>${esc(name)}</strong><span class="muted">${name==='Ovação'?'Carregamento':name==='Desova'?'Descarregamento':'Disponível na operação'}</span></li>`).join('');
}
$('#form-service').addEventListener('submit',async e=>{e.preventDefault();e.submitter.disabled=true;try{await api('/api/catalogs/services',{method:'POST',body:JSON.stringify({name:$('#new-service').value})});$('#new-service').value='';await loadCatalogs();toast('Tipo de serviço cadastrado.');}catch(err){toast(err.message,true);}finally{e.submitter.disabled=false;}});

function causeKind(code){return code==='24'?'unknown':catalogs?.causes.find(c=>c.code===code)?.group==='Mão de obra'?'labor':'process';}
function renderCauseCatalog(){
  const query=$('#cause-search').value.trim().toLocaleLowerCase('pt-BR');
  const rows=catalogs.causes.filter(c=>[c.code,c.label,c.group].join(' ').toLocaleLowerCase('pt-BR').includes(query));
  $('#cause-count').textContent=`${rows.length} causas`;
  $('#cause-table').innerHTML=`<table><thead><tr><th>Código</th><th>Motivo da parada</th><th>Grupo</th><th>Classificação no relatório</th></tr></thead><tbody>${rows.map(c=>`<tr><td><span class="cause-code">${esc(c.code)}</span></td><td><strong>${esc(c.label)}</strong></td><td>${esc(c.group)}</td><td>${causeKind(c.code)==='labor'?'Mão de obra':causeKind(c.code)==='unknown'?'Não identificada':'Processos'}</td></tr>`).join('')||'<tr><td colspan="4">Nenhuma causa encontrada.</td></tr>'}</tbody></table>`;
}
$('#cause-search').addEventListener('input',renderCauseCatalog);
$('#toggle-cause').addEventListener('click',()=>{toggleForm($('#toggle-cause'),$('#form-cause'),'Nova causa','Cancelar cadastro');if(!$('#form-cause').hidden)$('#cause-label').focus();});
$('#form-cause').addEventListener('submit',async e=>{
  e.preventDefault();const b=e.submitter;b.disabled=true;$('#cause-message').textContent='';
  try{const cause=await api('/api/catalogs/causes',{method:'POST',body:JSON.stringify({label:$('#cause-label').value,group:$('#cause-group').value})});$('#form-cause').reset();$('#cause-search').value='';await loadCatalogs();$('#form-cause').hidden=true;$('#toggle-cause').textContent='Nova causa';$('#toggle-cause').setAttribute('aria-expanded','false');toast(`Causa ${cause.code} cadastrada e disponível na operação.`);}
  catch(err){$('#cause-message').textContent=err.message;$('#cause-message').className='msg err';}finally{b.disabled=false;}
});

// ---------- turnos e efetivo ----------
let shiftCache = [];
let liveData = null;
let selectedShiftId = '';
let operators=[],usersCache=[],focusShiftId='';
const totalHC = (s, key) => catalogs.roles.reduce((n,r) => n + (s.headcount?.[r]?.[key] || 0), 0);
function headcountHTML(s) {
  return catalogs.roles.map((role,i) => {
    const hc = s.headcount?.[role] || {planned:0,present:0};
    return `<div class="role-card"><h4>${esc(role)}</h4><div class="grid2">${['planned','present'].map(key => `<label>${key === 'planned' ? 'Previsto' : 'Presente'}<span class="number-stepper"><button type="button" ${s.status!=='open'||(key==='planned'&&authUser.role!=='gestor'&&s.owner_user_id&&s.owner_user_id!==authUser.id)?'disabled':''} data-hc-step="-1" data-shift="${s.id}" data-role="${i}" data-field="${key}" aria-label="Diminuir ${key === 'planned' ? 'previsto' : 'presente'} de ${esc(role)}">−</button><input type="number" ${s.status!=='open'||(key==='planned'&&authUser.role!=='gestor'&&s.owner_user_id&&s.owner_user_id!==authUser.id)?'disabled':''} min="0" step="1" value="${hc[key]}" data-hc-input data-shift="${s.id}" data-role="${i}" data-field="${key}" aria-label="${key === 'planned' ? 'Previsto' : 'Presente'} de ${esc(role)}"><button type="button" ${s.status!=='open'||(key==='planned'&&authUser.role!=='gestor'&&s.owner_user_id&&s.owner_user_id!==authUser.id)?'disabled':''} data-hc-step="1" data-shift="${s.id}" data-role="${i}" data-field="${key}" aria-label="Aumentar ${key === 'planned' ? 'previsto' : 'presente'} de ${esc(role)}">+</button></span></label>`).join('')}</div><p class="muted">Faltas: ${Math.max(0,hc.planned-hc.present)}</p></div>`;
  }).join('');
}
async function loadOperators(){
  operators=await api('/api/operators');
  const filter=$('#shifts-conferente'),previous=filter.value;
  filter.innerHTML='<option value="">Todos</option>'+operators.map(u=>`<option value="${u.id}">${esc(u.name)}${u.active?'':' (desativado)'}</option>`).join('');filter.value=[...filter.options].some(o=>o.value===previous)?previous:'';
  const box=$('#new-shift-team');const selected=box.children.length?[...box.querySelectorAll('input:checked')].map(i=>Number(i.value)):[authUser.id];
  box.innerHTML=teamChoices(selected);
}
function teamChoices(selected){return operators.filter(u=>u.active).map(u=>`<label class="assignment-choice"><input type="checkbox" value="${u.id}" ${selected.includes(u.id)?'checked':''}><span><strong>${esc(u.name)}</strong><small>${u.role==='gestor'?'Gestor':'Conferente'}</small></span></label>`).join('') || '<p class="muted">Cadastre os acessos da equipe primeiro.</p>';}
async function loadShifts() {
  const date=$('#shifts-date').value||todayISO();
  const [list]=await Promise.all([api(`/api/shifts?date=${date}`),loadOperators()]);shiftCache=list;
  const expanded=new Set([...document.querySelectorAll('[data-headcount][open]')].map(d=>d.dataset.headcount));if(focusShiftId)expanded.add(String(focusShiftId));
  const settings=new Set([...document.querySelectorAll('[data-shift-settings][open]')].map(d=>d.dataset.shiftSettings));
  const unit=$('#shifts-unit').value,status=$('#shifts-status').value,person=$('#shifts-conferente').value;
  const rows=list.filter(s=>(!unit||s.unit===unit)&&(!status||s.status===status)&&(!person||s.conferentes.some(u=>String(u.id)===person)));
  $('#shifts-title').textContent=`${rows.length} turno(s) • ${date.split('-').reverse().join('/')}`;
  $('#shifts-overview').innerHTML=[['Abertos',list.filter(s=>s.status==='open').length],['Encerrados',list.filter(s=>s.status==='closed').length],['Sem vínculo',list.filter(s=>s.status==='open'&&!s.conferentes.some(u=>u.active)).length]].map(([l,n])=>`<div><b>${n}</b><span>${l}</span></div>`).join('');
  $('#shift-list').innerHTML=rows.map(s=>`<article class="card shift-management organized-shift" data-shift-card="${s.id}"><div class="row between"><div><h3>${esc(s.unit)} • ${esc(s.shift)}</h3><span class="muted">${esc(s.client)} • ${s.date.split('-').reverse().join('/')} • Jornada: ${esc(s.start_time||'—')} – ${esc(s.end_time||'—')}</span></div><span class="status-label ${s.status}">${s.status==='open'?'Aberto':'Encerrado'}</span></div><p class="shift-assigned">${s.opened_by?`<strong>Aberto por:</strong> ${esc(s.opened_by)}<br>`:''}<strong>Acessos vinculados:</strong> ${s.conferentes.map(u=>`${esc(u.name)}${u.active?'':' (desativado)'}`).join(', ')||'<span class="assignment-missing">Nenhum. Vincule um acesso nas configurações abaixo.</span>'}</p>${s.supervisor?`<p class="muted">Líder operacional: ${esc(s.supervisor)}</p>`:''}<div class="organized-shift-metrics"><div><b>${totalHC(s,'present')}/${totalHC(s,'planned')}</b><small>Efetivo presente / previsto</small></div><div><b>${s.vehicles_done}/${s.meta_vehicles || "—"}</b><small>Concluídos / meta</small></div><div><b>${s.active_loadings}</b><small>Veículos ativos</small></div></div><div class="row shift-main-actions">${s.status==='open'&&s.date===todayISO()?`<button class="btn primary" data-open-operation="${s.id}">Abrir operação</button>`:''}${s.status==='open'&&authUser.role==='conferente'&&(!s.owner_user_id||s.owner_user_id===authUser.id)?`<button class="btn" data-close-shift="${s.id}">Encerrar meu turno</button>`:''}<span class="muted">${s.status==='closed'?'Histórico preservado; edição bloqueada.':'O efetivo é a quantidade de pessoas da equipe, não a quantidade de usuários vinculados.'}</span></div><details data-headcount="${s.id}" ${expanded.has(String(s.id))||(s.status==='open'&&!totalHC(s,'present'))?'open':''}><summary>${totalHC(s,'present')?'Editar equipe do turno':'2. Informe a equipe para começar'}</summary><p class="muted">Informe os presentes por função. Os valores são salvos automaticamente.</p><div class="role-grid">${headcountHTML(s)}</div></details><details data-gestor data-shift-settings="${s.id}" ${settings.has(String(s.id))?'open':''}><summary>Configurações e vínculo da equipe</summary><fieldset ${s.status==='closed'?'disabled':''} class="shift-settings"><label>Meta de veículos<div class="row"><input type="number" min="0" step="1" id="target-${s.id}" value="${s.meta_vehicles}" aria-label="Meta de veículos de ${esc(s.unit)}"><button class="btn" data-save-target="${s.id}">Salvar meta</button></div></label><h4>Quem pode operar este turno</h4><div class="assignment-choices" data-team-editor="${s.id}">${teamChoices(s.conferentes.map(u=>u.id))}</div><button class="btn" data-save-team="${s.id}">Salvar vínculos</button></fieldset>${s.status==='open'?`<button class="btn close-shift" data-close-shift="${s.id}">Encerrar turno</button>`:''}<button class="delete-shift" data-delete-shift="${s.id}">Excluir turno e registros</button></details></article>`).join('') || `<div class="empty">Nenhum turno encontrado com estes filtros.${authUser.role==='conferente'?' Abra seu turno no botão acima.':''}</div>`;
  const todayShifts=date===todayISO()?list:await api(`/api/shifts?date=${todayISO()}`);renderShiftPicker(todayShifts.filter(s=>s.status==='open'));
  if(focusShiftId){const card=document.querySelector(`[data-shift-card="${focusShiftId}"]`);if(card)card.scrollIntoView({behavior:'smooth',block:'start'});focusShiftId='';}
}
function renderShiftPicker(open) {
  if (!open.some(s=>String(s.id)===selectedShiftId)) selectedShiftId = String(open[0]?.id || '');
  $('#l-shift').innerHTML = open.map(s=>`<option value="${s.id}">${esc(s.unit)} • ${esc(s.shift)}</option>`).join('');
  $('#l-shift').value = selectedShiftId;
  $('#shift-picker').hidden=open.length===1;
  $('#shift-picker-title').hidden=open.length===1;
  $('#shift-picker').innerHTML = open.map(s=>`<button type="button" class="shift-choice ${String(s.id)===selectedShiftId?'selected':''}" data-select-shift="${s.id}" aria-pressed="${String(s.id)===selectedShiftId}"><strong>${esc(s.unit)} • ${esc(s.shift)}</strong><span>${esc(s.client)} • ${s.date.split('-').reverse().join('/')} • ${totalHC(s,'present')} pessoas presentes</span></button>`).join('') || `<p class="empty">${authUser.role==='gestor'?'Crie um turno e vincule a equipe na aba Turnos.':'Você ainda não abriu seu turno hoje. Acesse Meus turnos para começar.'}</p>`;
  $('#toggle-loading').disabled = !selectedShiftId;
  renderConferente();
  updateCapacity();
}
const hcPending=new Set();
async function saveHeadcount(button, value) {
  const key=String(button.dataset.shift);
  if(hcPending.has(key))return;
  if(!Number.isSafeInteger(value)||value<0||value>1000000000){toast("Informe um efetivo válido.",true);return;}
  hcPending.add(key);
  const controls=[...document.querySelectorAll(`[data-shift="${key}"][data-hc-step], [data-shift="${key}"][data-hc-input]`)].filter(x=>!x.disabled);
  controls.forEach(x=>x.disabled=true);
  try {
  const shift = shiftCache.find(s=>s.id===Number(button.dataset.shift));
  const role = catalogs.roles[Number(button.dataset.role)];
  const hc = shift.headcount?.[role] || {planned:0,present:0};
  await api(`/api/shifts/${shift.id}/headcount`,{method:'POST',body:JSON.stringify({role,planned:hc.planned,present:hc.present,[button.dataset.field]:Math.max(0,value)})});
  await loadLive(); await loadShifts();
  } finally {hcPending.delete(key);controls.forEach(x=>x.disabled=false);}
}
$('#shift-list').addEventListener('click',async e=>{
  const b=e.target.closest('button'); if(!b)return;
  try {
    if(b.dataset.openOperation){selectedShiftId=b.dataset.openOperation;document.querySelector('[data-tab="conferente"]').click();return;}
    if(b.dataset.saveTeam){const ids=[...document.querySelector(`[data-team-editor="${b.dataset.saveTeam}"]`).querySelectorAll('input:checked')].map(i=>Number(i.value));await api(`/api/shifts/${b.dataset.saveTeam}/conferentes`,{method:'POST',body:JSON.stringify({user_ids:ids})});await loadShifts();await loadLive();toast('Conferentes vinculados ao turno.');}
    if(b.dataset.hcStep){ const input=b.parentElement.querySelector('input'); await saveHeadcount(b,Number(input.value)+Number(b.dataset.hcStep)); }
    if(b.dataset.saveTarget){ const target=$('#target-'+b.dataset.saveTarget); if(!target.reportValidity())return; await api(`/api/shifts/${b.dataset.saveTarget}`,{method:'PUT',body:JSON.stringify({meta_vehicles:Number(target.value)})}); await loadLive(); await loadShifts(); toast('Meta atualizada.'); }
    if(b.dataset.deleteShift && confirm('Excluir este turno e todos os seus carregamentos e paradas? Esta ação não pode ser desfeita.')){await api(`/api/shifts/${b.dataset.deleteShift}`,{method:'DELETE'});await loadLive();await loadShifts();toast('Turno excluído.');}
    if(b.dataset.closeShift && confirm('Encerrar este turno?')){ await api(`/api/shifts/${b.dataset.closeShift}`,{method:'PUT',body:JSON.stringify({status:'closed'})}); await loadLive(); await loadShifts(); toast('Turno encerrado.'); }
  } catch(err){toast(err.message,true);}
});
$('#shift-list').addEventListener('change',async e=>{
  if(!e.target.matches('[data-hc-input]') || !e.target.reportValidity())return;
  try{await saveHeadcount(e.target,Number(e.target.value));}catch(err){toast(err.message,true);}
});
$('#shift-picker').addEventListener('click',e=>{
  if(e.target.closest('[data-start-shift]')){document.querySelector('[data-tab="shift"]').click();if($('#form-shift').hidden)$('#toggle-shift').click();$('#f-unit').focus();return;}
  const b=e.target.closest('[data-select-shift]');if(!b)return;
  selectedShiftId=b.dataset.selectShift; $('#l-shift').value=selectedShiftId;
  $('#shift-picker').querySelectorAll('button').forEach(x=>{x.classList.toggle('selected',x===b);x.setAttribute('aria-pressed',x===b);});
  renderConferente();
  updateCapacity();
});
function toggleForm(button,form,openText,closeText){form.hidden=!form.hidden;button.textContent=form.hidden?openText:closeText;button.setAttribute('aria-expanded',String(!form.hidden));}
$('#toggle-shift').addEventListener('click',()=>toggleForm($('#toggle-shift'),$('#form-shift'),'＋ Abrir meu turno','✕ Fechar'));
$('#toggle-loading').addEventListener('click',async()=>{
  if($('#form-loading').hidden){const fresh=await api('/api/catalogs');if(!authUser)return;catalogs.services=fresh.services;renderServices();}
  toggleForm($('#toggle-loading'),$('#form-loading'),'＋ Nova operação','✕ Fechar formulário');
  if(!$('#form-loading').hidden){const s=liveData?.shifts.find(s=>String(s.id)===selectedShiftId);$('#l-people').value=Math.max(1,s?.available_people || 0);$('#l-conferente').value=authUser?.name || '';$('#l-vehicle').focus();}updateCapacity();
});
document.querySelectorAll('[data-type]').forEach(b=>b.addEventListener('click',()=>{
  $('#l-type').value=b.dataset.type;document.querySelectorAll('[data-type]').forEach(x=>x.classList.toggle('selected',x===b));
}));
$('#shifts-date').value=todayISO();
for(const id of ['shifts-date','shifts-unit','shifts-status','shifts-conferente'])$('#'+id).addEventListener('change',loadShifts);

$('#f-date').value = todayISO();
$('#form-shift').addEventListener('submit', async (e) => {
  e.preventDefault();
  const msg = $('#shift-msg');
  if($('#f-start').value&&$('#f-start').value===$('#f-end').value){msg.textContent='Informe horários diferentes para início e término da jornada.';msg.className='msg err';return;}
  const team=authUser.role==='gestor'?[...$('#new-shift-team').querySelectorAll('input:checked')].map(i=>Number(i.value)):[authUser.id];if(!team.length){msg.textContent='Selecione quem poderá operar o turno.';msg.className='msg err';return;}
  e.submitter.disabled=true;
  try {
    const created=await api('/api/shifts', {
      method: 'POST',
      body: JSON.stringify({
        date: $('#f-date').value, client: $('#f-client').value, unit: $('#f-unit').value,
        shift: $('#f-shift').value, supervisor: $('#f-supervisor').value,
        start_time: $('#f-start').value, end_time: $('#f-end').value,
        meta_vehicles: Number($('#f-meta').value || 0), conferente_ids:team,
      }),
    });
    selectedShiftId=String(created.id);focusShiftId=String(created.id);
    msg.textContent = 'Turno aberto!'; msg.className = 'msg ok';
    $('#shifts-date').value=$('#f-date').value;
    $('#form-shift').hidden=true; $('#toggle-shift').textContent='＋ Abrir meu turno'; $('#toggle-shift').setAttribute('aria-expanded','false');
    $('#shifts-status').value='open';$('#shifts-unit').value='';$('#shifts-conferente').value='';await loadLive(); await loadShifts(); toast('Turno aberto! Agora informe os presentes na equipe abaixo.');
  } catch (err) { msg.textContent = err.message; msg.className = 'msg err'; }finally{e.submitter.disabled=false;}
});


// ---------- carregamento (START) ----------
$('#form-loading').addEventListener('submit', async (e) => {
  e.preventDefault();
  if(e.submitter.disabled)return;
  const shiftId = $('#l-shift').value;
  const msg = $('#loading-msg');
  if (!updateCapacity()) {msg.textContent='Confira as pessoas disponíveis antes de iniciar.';msg.className='msg err';return;}
  if (!shiftId) { msg.textContent = 'Abra um turno primeiro.'; msg.className = 'msg err'; return; }
  e.submitter.disabled=true;
  try {
    await api(`/api/shifts/${shiftId}/loadings`, {
      method: 'POST',
      body: JSON.stringify({
        service_type: $('#l-service').value, vehicle_number: $('#l-vehicle').value, vehicle_type: $('#l-type').value,
        dock: $('#l-dock').value, product: $('#l-product').value,
        crew_names: $('#l-crew').value,
        qty_planned: Number($('#l-qty').value || 0), people: Number($('#l-people').value || 0),
      }),
    });
    $('#l-vehicle').value = ''; $('#l-dock').value = ''; $('#l-product').value = '';
    msg.textContent = 'Operação iniciada!'; msg.className = 'msg ok';
    await loadLive();
    $('#form-loading').hidden=true;$('#toggle-loading').textContent='＋ Nova operação';$('#toggle-loading').setAttribute('aria-expanded','false');toast('Operação iniciada.');
  } catch (err) { msg.textContent = err.message; msg.className = 'msg err'; }
  finally {updateCapacity();}
});

// ---------- ao vivo ----------
let liveRequest=0;
async function loadLive() {
  const request=++liveRequest,userId=authUser?.id;
  $('#live-refresh').disabled=true;
  try {
    const data=await api('/api/live');
    if(!authUser||authUser.id!==userId||request!==liveRequest)return;
    liveData=data;
    const active=data.shifts.flatMap(s=>[...s.loading,...s.stopped]);
    const working=active.filter(l=>l.status==='loading');
    const serviceStatus=[['Carregando','carregando'],['Descarregando','descarregando'],['Em operação','em outros serviços']].map(([label,text])=>{const n=working.filter(l=>operationStatus(l)===label).length;return n?`${n} ${text}`:'';}).filter(Boolean);
    $('#live-status').textContent=`${serviceStatus.join(' • ')||'0 em operação'} • ${active.filter(l=>l.status==='stopped').length} parado(s) • ${active.reduce((n,l)=>n+l.people,0)} pessoas em operações ativas`;
    $('#live-updated').textContent=`Atualizado às ${hm(data.updated_at)}`;
    $('#live-error').hidden=true;
    document.querySelector('.live-sync').classList.remove('connection-error');
    if(window.renderLiveDashboard)window.renderLiveDashboard(data);
    renderConferente();updateCapacity();
  } catch(err) {
    if(!authUser||request!==liveRequest)return;
    $('#live-error').textContent=`Não foi possível atualizar o painel. ${liveData?'Os dados exibidos são da última atualização.':'Verifique a conexão e toque em atualizar.'}`;
    $('#live-error').hidden=false;
    document.querySelector('.live-sync').classList.add('connection-error');
  } finally {if(request===liveRequest)$('#live-refresh').disabled=false;}
}
window.addEventListener('live-dashboard-ready',()=>{if(liveData)window.renderLiveDashboard(liveData);});
function vehicleHTML(l) { return `        <article class="load-card ${l.status === 'stopped' ? 'stopped' : ''}">
          <div class="load-status"><strong>${operationStatus(l)}</strong><span>desde ${hm(l.started_at)}</span></div>
          <div class="load-body">
            <div class="row between"><div><h3>${esc(l.vehicle_number)}</h3><span class="muted">${esc(l.service_type||'Ovação')} • ${esc(l.vehicle_type)} • Doca ${esc(l.dock || '—')} • ${esc(l.product || 'Sem produto')}</span></div><div class="elapsed"><b>${l.elapsed_min} min</b><span>em operação</span></div></div>
            ${l.crew_names ? `<p class="muted">Equipe: ${esc(l.crew_names)}</p>` : ''}<p class="crew">${l.people} pessoas • Conferente: ${esc(l.conferente || '—')} <span>Meta do veículo: ${l.qty_planned} un.</span></p>
            <p class="stop-total">Parado no total: ${l.stopped_min} min (${l.stoppage_count}x)</p>
            ${l.open_stoppage ? `<div class="stop-detail"><strong>${esc(l.open_stoppage.cause_code)} — ${esc(l.open_stoppage.label)}</strong><span>${esc(l.open_stoppage.group_name)} • ${causeKind(l.open_stoppage.cause_code)==='labor' ? 'Mão de obra' : l.open_stoppage.cause_code === '24' ? 'Não identificada' : 'Processo'} • há <b>${l.open_stoppage.elapsed_min} min</b> • ${l.open_stoppage.people_affected} pessoa(s) parada(s)</span></div>` : ''}
            <div class="load-actions">${l.open_stoppage ? `<button class="btn success" data-resume="${l.open_stoppage.id}">Retomar operação</button>` : `<button class="btn danger" data-stop="${l.id}">Registrar parada</button>`}<button class="btn" data-finish="${l.id}">Encerrar operação</button></div>
          </div>
        </article>`; }
function bindLoadingActions(root,active) {
  root.querySelectorAll('[data-stop]').forEach(b=>b.addEventListener('click',()=>{const l=active.find(l=>l.id===Number(b.dataset.stop));openStopModal(l.id,l.vehicle_number,l.people);}));
  root.querySelectorAll('[data-resume]').forEach(b=>b.addEventListener('click',()=>resumeStoppage(Number(b.dataset.resume))));
  root.querySelectorAll('[data-finish]').forEach(b=>b.addEventListener('click',()=>finishLoading(Number(b.dataset.finish))));
}
function renderConferente(){
  const s=liveData?.shifts.find(s=>String(s.id)===selectedShiftId);
  const active=s?[...s.loading,...s.stopped]:[];
  const root=$('#conferente-loadings');
  root.innerHTML=active.map(vehicleHTML).join('') || '<p class="muted">Nenhuma operação em andamento neste turno. Toque em “Nova operação” quando o veículo estiver na doca.</p>';
  bindLoadingActions(root,active);
}

window.resumeStoppage = async (id) => {
  try { await api(`/api/stoppages/${id}/end`, { method: 'POST' }); await loadLive(); toast('Carregamento retomado.'); }
  catch (err) { alert(err.message); }
};
let finishTarget = null;
window.finishLoading = (id) => {
  finishTarget = id;
  $('#form-finish').reset();
  $('#finish-msg').textContent = '';
  $('#finish-qty').min=window.operationalPreferences?.require_finish_quantity===false?'0':'1';
  $('#finish-modal').hidden = false;
  $('#finish-qty').focus();
};
$('#finish-status').addEventListener('change',()=>{$('#finish-qty').min=$('#finish-status').value==='finished'&&window.operationalPreferences?.require_finish_quantity!==false?'1':'0';});
$('#finish-cancel').addEventListener('click', () => { $('#finish-modal').hidden = true; });
$('#form-finish').addEventListener('submit', async e => {
  e.preventDefault();
  const button = e.submitter;
  button.disabled = true;
  try {
    await api(`/api/loadings/${finishTarget}/finish`, {
      method: 'POST', body: JSON.stringify({ status: $('#finish-status').value, qty_loaded: $('#finish-qty').value === '' ? null : Number($('#finish-qty').value) }),
    });
    $('#finish-modal').hidden = true;
    await loadLive(); toast('Carregamento encerrado.');
  } catch (err) { $('#finish-msg').textContent = err.message; }
  finally { button.disabled = false; }
});
document.addEventListener('keydown', e => {
  if (e.key === 'Escape') document.querySelectorAll('.modal').forEach(m => { m.hidden = true; });
});

// ---------- modal de parada ----------
window.openStopModal = async (loadingId, vehicle, people) => {
  const refreshed=await api('/api/catalogs');
  if(!authUser)return;
  catalogs.causes=refreshed.causes;
  stopTarget = loadingId; stopCode = null; stopPeople = Math.max(1,people || 1); stopMax=Math.max(1,people || 1);
  $('#stop-vehicle').textContent = '— ' + vehicle;
  $('#stop-people').textContent = stopPeople;
  $('#btn-stop-confirm').disabled = true;
  const groups = {};
  catalogs.causes.forEach((c) => { (groups[c.group] = groups[c.group] || []).push(c); });
  $('#stop-groups').innerHTML = Object.entries(groups).map(([g, cs]) => `
    <div class="cause-group"><h4>${esc(g)}</h4><div class="cause-btns">
      ${cs.map((c) => `<button type="button" class="cause-btn" data-code="${c.code}"><b>${c.code}</b> — ${esc(c.label)}</button>`).join('')}
    </div></div>`).join('');
  document.querySelectorAll('.cause-btn').forEach((b) => b.addEventListener('click', () => {
    document.querySelectorAll('.cause-btn').forEach((x) => x.classList.remove('sel'));
    b.classList.add('sel');
    stopCode = b.dataset.code;
    $('#btn-stop-confirm').disabled = false;
  }));
  $('#stop-modal').hidden = false;
};
$('#stop-minus').addEventListener('click', () => { stopPeople = Math.max(1, stopPeople - 1); $('#stop-people').textContent = stopPeople; });
$('#stop-plus').addEventListener('click', () => { stopPeople = Math.min(stopMax,stopPeople+1); $('#stop-people').textContent = stopPeople; });
$('#btn-stop-cancel').addEventListener('click', () => { $('#stop-modal').hidden = true; });
$('#btn-stop-confirm').addEventListener('click', async () => {
  const button=$('#btn-stop-confirm');if(button.disabled)return;button.disabled=true;
  try{
    await api(`/api/loadings/${stopTarget}/stoppages`, {method:'POST',body:JSON.stringify({cause_code:stopCode,people_affected:stopPeople})});
    $('#stop-modal').hidden=true;await loadLive();toast('Parada registrada.');
  }catch(err){toast(err.message,true);}finally{button.disabled=!stopCode;}
});

// ---------- relatório ----------
$('#r-date').value = todayISO();
const num = n => Number(n || 0).toLocaleString('pt-BR',{maximumFractionDigits:1});
const hours = n => Number(n || 0).toLocaleString('pt-BR',{minimumFractionDigits:1,maximumFractionDigits:1});

const minutePeople = (r, key='lost') => r['people_minutes_'+key] ?? (r['hh_'+key] || 0)*60;
function causeBars(causes) {
  const max=Math.max(1,...causes.map(c=>c.minutes));
  return causes.length?`<div class="cause-bars">${[...causes].sort((a,b)=>b.minutes-a.minutes).slice(0,8).map((c,i)=>`<div class="cause-bar-row"><div class="cause-bar-heading"><span><small>${String(i+1).padStart(2,'0')}</small> ${esc(c.label)}</span><strong>${num(c.minutes)} <small>min</small></strong></div><div class="cause-track"><i style="width:${c.minutes/max*100}%"></i></div><p>Código ${esc(c.code)} · ${c.count} ocorrência(s) · ${num(c.people_minutes ?? c.hh*60)} min-pessoa</p></div>`).join('')}</div>`:'<p class="empty">Nenhuma parada encerrada no período.</p>';
}
function metricCards(rows) { return `<div class="insight-metrics">${rows.map(([label,value,hint,tone=''])=>`<article class="insight-metric ${tone}"><span>${label}</span><strong>${value}</strong><small>${hint}</small></article>`).join('')}</div>`; }
function timeExplanation() {return `<details class="time-help"><summary>Como os tempos são calculados?</summary><p><b>Tempo parado (min):</b> soma da duração das paradas encerradas de cada veículo. Paradas simultâneas de veículos diferentes são somadas.</p><p><b>Impacto na equipe (min-pessoa):</b> duração × pessoas afetadas. Exemplo: 10 minutos com 3 pessoas = 30 min-pessoa. Não significa que o veículo ficou 30 minutos parado.</p><p>Paradas em andamento aparecem nos detalhes, mas ainda não entram nos totais consolidados.</p></details>`;}
let dailyReportVersion=0, dailyCardReport=null;
async function loadReport() {
  if(authUser?.role!=='gestor')return;
  const request=++dailyReportVersion;
  const query=new URLSearchParams({date:$('#r-date').value||todayISO(),client:$('#r-client').value,unit:$('#r-unit').value});
  const r=await api('/api/report?'+query);
  if(($('#r-client').value||$('#r-unit').value)&&!r.filters)throw new Error('Reinicie o servidor para ativar os relatórios por empresa e unidade.');
  if(request!==dailyReportVersion||authUser?.role!=='gestor')return false;
  const top=[...r.pareto].sort((a,b)=>b.minutes-a.minutes)[0];
  const closed=r.stoppage_details.filter(st=>st.status!=='open');
  const groups=[['Processos',closed.filter(st=>causeKind(st.cause_code)==='process')],['Mão de obra',closed.filter(st=>causeKind(st.cause_code)==='labor')],['Não identificada',closed.filter(st=>st.cause_code==='24')]];
  $('#report-out').innerHTML=`<div class="insight-heading"><div><span class="report-date">${r.date.split('-').reverse().join('/')}</span><h2>Resultado do dia</h2><p class="daily-scope">${esc(r.filters?.client||'Todas as empresas')} · ${esc(r.filters?.unit||'Todas as unidades')}</p></div><span class="report-state ${r.is_partial?'partial':''}">${r.is_partial?'Em andamento':'Consolidado'}</span></div>
    ${metricCards([['Veículos concluídos',num(r.vehicles_done),r.meta_vehicles?`Meta: ${r.meta_vehicles} veículos · ${num(r.pct_meta)}% atingidos`:'Meta não informada','production'],['Tempo parado',`${num(r.stopped_minutes)} <em>min</em>`,`${r.stoppages} ${r.stoppages===1?'parada encerrada':'paradas encerradas'} · soma dos veículos`,'downtime'],['Equipe presente',`${r.present} <em>/ ${r.planned}</em>`,`${r.absences} ${r.absences===1?'falta':'faltas'} por função · soma dos turnos`],['Produtos movimentados',num(r.products_loaded),'Quantidade nos veículos concluídos']])}
    <div class="report-reading"><span class="reading-mark"></span><div><strong>${!r.meta_vehicles?'Defina uma meta para acompanhar o resultado':r.meta_met?'Meta do dia atingida':r.is_partial?'Produção em andamento':'Meta do dia não atingida'}</strong><p>${r.meta_vehicles?`${r.vehicles_done} veículos concluídos de ${r.meta_vehicles} previstos. `:''}${top?`Maior tempo parado: ${esc(top.label)}, com ${num(top.minutes)} min.`:'Nenhuma parada encerrada registrada.'}</p></div></div>
    <div class="analysis-grid"><section class="card analysis-panel"><div class="analysis-title"><div><h3>O que mais parou a operação</h3><p>Principais causas por tempo parado, em minutos.</p></div></div>${causeBars(r.pareto)}</section>
    <section class="card analysis-panel"><h3>Distribuição das paradas</h3><p class="panel-caption">Tempo por tipo de ocorrência</p><div class="loss-distribution">${groups.map(([label,stops])=>{const m=stops.reduce((n,st)=>n+st.duration_min,0);return `<div><span>${label}</span><strong>${num(m)} <small>min</small></strong><i style="--share:${r.stopped_minutes?m/r.stopped_minutes*100:0}%"></i><small>${num(r.stopped_minutes?m/r.stopped_minutes*100:0)}% do tempo parado</small></div>`;}).join('')}</div><div class="team-impact"><span>Impacto total na equipe</span><strong>${num(minutePeople(r))} <small>min-pessoa</small></strong><p>Considera o tempo e a quantidade de pessoas afetadas.</p></div>${timeExplanation()}</section></div>
    <section class="card analysis-panel"><h3>Resultado por turno</h3><div class="table-scroll"><table><thead><tr><th>Unidade / turno</th><th>Cliente</th><th>Concluídos / meta</th><th>Presentes / previstos</th><th>Tempo parado</th><th>Impacto na equipe</th></tr></thead><tbody>${r.shifts.map(s=>`<tr><td><strong>${esc(s.unit)}</strong><small>${esc(s.shift)} · ${s.status==='open'?'Aberto':'Encerrado'}</small></td><td>${esc(s.client)}</td><td>${s.vehicles_done} / ${s.meta_vehicles||'—'}</td><td>${s.present} / ${s.planned}</td><td>${num(s.stopped_minutes)} min</td><td>${num(minutePeople(s))} min-pessoa</td></tr>`).join('')||'<tr><td colspan="6">Nenhum turno nesta data.</td></tr>'}</tbody></table></div></section>
    <section class="card analysis-panel"><h3>Operações do dia</h3><div class="table-scroll"><table><thead><tr><th>Veículo / doca</th><th>Conferente</th><th>Situação</th><th>Tempo total</th><th>Tempo parado</th><th>Quantidade</th></tr></thead><tbody>${r.loadings.map(l=>`<tr><td><strong class="vehicle-identifier">${esc(l.vehicle_number)}</strong><small>${esc(l.service_type||'Ovação')} · ${esc(l.unit)} · Doca ${esc(l.dock||'—')}</small></td><td>${esc(l.conferente||'—')}</td><td>${operationStatus(l)}</td><td>${num(l.elapsed_min)} min</td><td>${num(l.stopped_min)} min</td><td>${l.qty_loaded} / ${l.qty_planned}</td></tr>`).join('')||'<tr><td colspan="6">Nenhum carregamento no dia.</td></tr>'}</tbody></table></div></section>
    <section class="card analysis-panel"><h3>Registro das paradas</h3><div class="table-scroll"><table><thead><tr><th>Causa / veículo</th><th>Início / fim</th><th>Duração</th><th>Pessoas afetadas</th><th>Impacto na equipe</th></tr></thead><tbody>${r.stoppage_details.map(st=>`<tr><td><strong class="vehicle-identifier">${esc(st.vehicle_number)}</strong><span class="stop-cause-label">${esc(st.service_type||'Ovação')} · ${esc(st.label)}</span><small>${esc(st.unit||'—')} · ${esc(st.cause_code)} · ${st.status==='open'?'Em andamento':'Encerrada'}</small></td><td>${hm(st.started_at)} / ${hm(st.ended_at)}</td><td>${num(st.duration_min)} min</td><td>${st.people_affected}</td><td>${num(st.duration_min*st.people_affected)} min-pessoa</td></tr>`).join('')||'<tr><td colspan="5">Nenhuma parada no dia.</td></tr>'}</tbody></table></div></section>`;
  dailyCardReport=r;
  $('#report-summary').value=r.summary+($('#r-note').value.trim()?'\n\nRelato complementar:\n'+$('#r-note').value.trim():'');
  return true;
}
$('#btn-report').addEventListener('click',async()=>{
  window.reportSummaryTrigger=$('#btn-report');$('#report-modal-title').textContent='Card para o cliente';const button=$('#btn-report');button.disabled=true;try{if(!await loadReport())return;await window.prepareDailyCard(dailyCardReport);}finally{button.disabled=false;}$('#summary-text').open=false;$('#report-modal').hidden=false;document.body.classList.add('modal-open');$('#report-close').focus();
});
function closeReportSummary(){ $('#report-modal').hidden=true;document.body.classList.remove('modal-open');(window.reportSummaryTrigger || $('#btn-report')).focus(); }
$('#report-close').addEventListener('click',closeReportSummary);
$('#report-modal').addEventListener('click',e=>{if(e.target===$('#report-modal'))closeReportSummary();});
$('#report-modal').addEventListener('keydown',e=>{
  if(e.key==='Escape'){e.stopPropagation();closeReportSummary();}
  if(e.key==='Tab'){
    const focusables=[...$('#report-modal').querySelectorAll('button,textarea,summary')].filter(el=>el.checkVisibility());
    const i=focusables.indexOf(document.activeElement);
    if(e.shiftKey && i===0){e.preventDefault();focusables[focusables.length-1].focus();}
    if(!e.shiftKey && i===focusables.length-1){e.preventDefault();focusables[0].focus();}
  }
});
for(const id of ['r-date','r-client','r-unit'])$('#'+id).addEventListener('change',()=>{$('#r-note').value='';loadReport();});
$('#report-today').addEventListener('click',()=>{$('#r-note').value='';$('#r-date').value=todayISO();loadReport();});
$('#report-yesterday').addEventListener('click',()=>{$('#r-note').value='';const d=new Date();d.setDate(d.getDate()-1);$('#r-date').value=`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;loadReport();});
$('#btn-copy').addEventListener('click',async()=>{try{await navigator.clipboard.writeText($('#report-summary').value);toast('Resumo copiado!');}catch{$('#summary-text').open=true;$('#report-summary').focus();$('#report-summary').select();toast('Texto selecionado. Use Copiar no menu ou Ctrl+C.',true);}});

// Campos numéricos grandes, com ajuste por toque.
for(const id of ['f-meta','l-qty','l-people']){
  const input=$('#'+id);const wrapper=document.createElement('span');wrapper.className='number-stepper';input.before(wrapper);
  const label=input.parentElement.textContent.trim(); input.setAttribute('aria-label',label);
  const minus=document.createElement('button');minus.type='button';minus.textContent='−';minus.setAttribute('aria-label','Diminuir '+label);
  const plus=document.createElement('button');plus.type='button';plus.textContent='+';plus.setAttribute('aria-label','Aumentar '+label);
  wrapper.append(minus,input,plus);const step=delta=>{const old=input.value;try{delta>0?input.stepUp():input.stepDown();if(!input.checkValidity()){input.value=old;toast('Quantidade fora dos limites permitidos.',true);}input.dispatchEvent(new Event('input',{bubbles:true}));}catch{toast('Quantidade inválida.',true);}};minus.addEventListener('click',()=>step(-1));plus.addEventListener('click',()=>step(1));
}

// ---------- acesso e capacidade operacional ----------
function updateCapacity(){
  const s=liveData?.shifts.find(s=>String(s.id)===selectedShiftId);
  $('#operation-context').innerHTML=s?`<div class="operation-context card"><div><strong>${esc(s.unit)} • ${esc(s.shift)}</strong><span>${esc(s.client)} • ${s.date.split('-').reverse().join('/')} • Registro por ${esc(authUser?.name||'')}</span></div><button class="btn" id="operation-headcount">${authUser?.role==='gestor'?'Ver efetivo':'Informar presentes'}</button></div>`:'';
  $('#l-conferente').value=authUser?.name||'';
  const available=s?.available_people || 0;
  const count=Number($('#l-people').value);
  const valid=Number.isInteger(count) && count>=1 && count<=available;
  $('#l-people').max=String(available);
  $('#form-loading button[type="submit"]').disabled=!s || !valid;
  $('#toggle-loading').disabled=!s || available<1;
  $('#loading-capacity').textContent=!s?'Selecione um turno aberto.':`${s.present} presentes • ${s.allocated} alocados • ${available} disponíveis. ${available<1?'Use Informar presentes acima ou encerre um carregamento para liberar pessoas.':''}`;
  $('#loading-capacity').classList.toggle('blocked',available<1);
  return valid;
}
$('#l-people').addEventListener('input',updateCapacity);
$('#operation-context').addEventListener('click',e=>{if(!e.target.closest('#operation-headcount'))return;focusShiftId=selectedShiftId;$('#shifts-date').value=todayISO();$('#shifts-unit').value='';$('#shifts-status').value='open';$('#shifts-conferente').value='';document.querySelector('[data-tab="shift"]').click();});
// Os botões de +/− também revalidam a capacidade.
$('#l-people').parentElement.addEventListener('click',()=>queueMicrotask(updateCapacity));
function showAuth(setup=false,canSetup=true){
  $('#startup-screen').hidden=true;
  setupRequired=setup;
  $('#workspace').hidden=true;$('#auth-screen').hidden=false;
  $('#auth-title').textContent=setup?'Crie sua conta de gestor':'Acesse sua operação';
  $('#auth-description').textContent=setup?'Primeiro acesso: cadastre o gestor responsável. Depois, cadastre os acessos da equipe. Cada conferente abre seu próprio turno.':'Entre para acompanhar os carregamentos, registrar a equipe e analisar os resultados.';
  $('#auth-name-label').hidden=!setup;$('#auth-name').required=setup;
  $('#auth-confirm-label').hidden=!setup;$('#auth-confirm').required=setup;
  $('#auth-password').minLength=setup?5:1;$('#auth-password').autocomplete=setup?'new-password':'current-password';
  $('#auth-submit').textContent=setup?'Criar conta de gestor':'Entrar';$('#auth-submit').disabled=setup&&!canSetup;
  if(setup&&!canSetup)$('#auth-msg').textContent='Crie o primeiro gestor no computador do servidor, acessando localhost:3000.';
}
function lockWorkspace(){
  window.clearSettings?.();
  if(window.clearLiveDashboard)window.clearLiveDashboard();
  if(window.clearManagement)window.clearManagement();
  clearInterval(pollTimer);pollTimer=null;authUser=null;csrfToken=null;liveData=null;shiftCache=[];selectedShiftId='';operators=[];usersCache=[];
  for(const id of ['live-list','live-kpis','shift-list','shift-picker','conferente-loadings','report-out','user-list','management-out','action-list','users-overview','shifts-overview','operation-context','live-aside'])$('#'+id).replaceChildren();
  document.querySelectorAll('.modal').forEach(m=>m.hidden=true);document.body.classList.remove('modal-open');
  document.querySelectorAll('#workspace form').forEach(f=>f.reset());$('#report-summary').value='';
  $('#form-loading').hidden=true;$('#form-shift').hidden=true;
  $('#toggle-loading').textContent='＋ Nova operação';$('#toggle-loading').setAttribute('aria-expanded','false');
  $('#toggle-shift').textContent='＋ Abrir meu turno';$('#toggle-shift').setAttribute('aria-expanded','false');
  document.querySelectorAll('[data-type]').forEach(b=>b.classList.toggle('selected',b.dataset.type===$('#l-type').value));
  $('#form-auth').reset();showAuth();
}
async function unlockWorkspace(session){
  $('#startup-screen').hidden=false;$('#auth-screen').hidden=true;$('#workspace').hidden=true;
  try{
  authUser=session.user;csrfToken=session.csrf;document.body.dataset.role=authUser.role;
  for(const id of ['f-start','f-end','f-meta'])$('#'+id).required=authUser.role==='conferente';
  $('#f-meta').min=authUser.role==='conferente'?'1':'0';
  if(authUser.role==='conferente')$('#f-meta').value='';
  $('#session-name').textContent=authUser.name;
  $('#session-role').textContent=authUser.role==='gestor'?'Gestor':'Conferente';
  $('#session-avatar').textContent=authUser.name.trim().split(/\s+/).map(part=>part[0]).slice(0,2).join('').toUpperCase();
  $('#shift-tab-label').textContent=authUser.role==='gestor'?'Turnos':'Meus turnos';
  $('#shifts-heading').textContent=authUser.role==='gestor'?'Organização dos turnos':'Meus turnos';
  $('#shifts-description').textContent=authUser.role==='gestor'?'Acompanhe os turnos abertos por cada conferente e os resultados da equipe.':'Abra seu turno e informe o efetivo da equipe.';
  $('#account-identity').textContent=`${authUser.name} • usuário ${authUser.username} • ${authUser.role}`;
  $('#auth-password').value='';$('#auth-confirm').value='';$('#auth-msg').textContent='';
  const initialTab=authUser.role==='conferente'?'conferente':'live';
  document.querySelectorAll('.tab').forEach(t=>t.classList.toggle('active',t.dataset.tab===initialTab));
  document.querySelectorAll('.panel').forEach(p=>p.classList.toggle('active',p.id==='tab-'+initialTab));
  $('#f-date').value=todayISO();$('#shifts-date').value=todayISO();$('#r-date').value=todayISO();$('#users-search').value='';$('#users-role').value='';$('#users-status').value='active';$('#shifts-status').value='open';$('#shifts-conferente').value='';focusShiftId='';
  $('#nav-operation-label').textContent=authUser.role==='gestor'?'Acompanhamento':'Operação';
  await loadCatalogs();$('#shifts-unit').innerHTML='<option value="">Todas</option>'+catalogs.units.map(u=>`<option>${esc(u)}</option>`).join('');await loadLive();if(authUser.role==='conferente')await loadShifts();
  if(!authUser||authUser.id!==session.user.id)return;
  clearInterval(pollTimer);pollTimer=setInterval(()=>{if(authUser)loadLive();},15000);
  try{const preferences=await api('/api/preferences');window.applyPreferences?.(preferences);if(authUser?.role==='gestor')await window.refreshScreensMenu?.();}catch(err){toast(err.message,true);}
  if(authUser?.id===session.user.id){updateClock();$('#workspace').hidden=false;}
  }catch(err){showAuth();throw err;}finally{$('#startup-screen').hidden=true;}
}
$('#form-auth').addEventListener('submit',async e=>{
  e.preventDefault();const b=$('#auth-submit');b.disabled=true;$('#auth-msg').textContent='';
  try{
    if(setupRequired && $('#auth-password').value!==$('#auth-confirm').value)throw new Error('As senhas não coincidem.');
    const session=await api(setupRequired?'/api/auth/setup':'/api/auth/login',{method:'POST',body:JSON.stringify({name:$('#auth-name').value,username:$('#auth-username').value.trim(),password:$('#auth-password').value})});
    await unlockWorkspace(session);
  }catch(err){$('#auth-msg').textContent=err.message;}
  finally{b.disabled=false;}
});
$('#logout').addEventListener('click',async()=>{try{await api('/api/auth/logout',{method:'POST',body:'{}'});lockWorkspace();}catch(err){toast(err.message,true);}});
async function loadUsers(){if(authUser?.role!=='gestor')return;usersCache=await api('/api/users');renderUsers();}
function renderUsers(){
  const term=$('#users-search').value.trim().toLocaleLowerCase('pt-BR'),role=$('#users-role').value,status=$('#users-status').value;
  const rows=usersCache.filter(u=>(!term||(u.name+' '+u.username).toLocaleLowerCase('pt-BR').includes(term))&&(!role||u.role===role)&&(!status||(status==='active'?u.active:!u.active)));
  $('#users-overview').innerHTML=[['Conferentes ativos',usersCache.filter(u=>u.active&&u.role==='conferente').length],['Gestores ativos',usersCache.filter(u=>u.active&&u.role==='gestor').length],['Desativados',usersCache.filter(u=>!u.active).length]].map(([l,n])=>`<div><b>${n}</b><span>${l}</span></div>`).join('');
  $('#users-result').textContent=`${rows.length} acesso(s) encontrado(s)`;
  $('#user-list').innerHTML=rows.map(u=>`<article class="card user-card"><div class="user-avatar">${esc(u.name.split(' ').filter(Boolean).map(p=>p[0]).slice(0,2).join('').toUpperCase())}</div><div class="user-info"><h3>${esc(u.name)} ${u.id===authUser.id?'<small>Você</small>':''}</h3><p class="muted">Usuário: ${esc(u.username)}</p><div class="user-badges"><span>${u.role==='gestor'?'Gestor':'Conferente'}</span><span class="${u.active?'active':'inactive'}">${u.active?'Ativo':'Desativado'}</span><span>${u.open_shifts} turno(s) aberto(s)</span></div></div><div class="user-actions">${u.id!==authUser.id?`<button class="btn ${u.active?'subtle-danger':''}" data-user-active="${u.id}" data-active="${!u.active}">${u.active?'Desativar acesso':'Reativar acesso'}</button>`:''}</div></article>`).join('') || '<div class="empty">Nenhum acesso corresponde aos filtros.</div>';
}
for(const id of ['users-search','users-role','users-status'])$('#'+id).addEventListener(id==='users-search'?'input':'change',renderUsers);
$('#toggle-user').addEventListener('click',()=>toggleForm($('#toggle-user'),$('#form-user'),'＋ Cadastrar acesso','✕ Fechar cadastro'));
$('#form-user').addEventListener('submit',async e=>{
  e.preventDefault();e.submitter.disabled=true;const msg=$('#user-msg');
  try{await api('/api/users',{method:'POST',body:JSON.stringify({name:$('#user-name').value,username:$('#user-username').value,role:$('#user-role').value,password:$('#user-password').value})});$('#form-user').reset();$('#users-search').value='';$('#users-role').value='';$('#users-status').value='active';$('#form-user').hidden=true;$('#toggle-user').textContent='＋ Cadastrar acesso';$('#toggle-user').setAttribute('aria-expanded','false');await loadUsers();await loadOperators();toast('Acesso cadastrado. Agora vincule a pessoa ao turno.');}
  catch(err){msg.textContent=err.message;msg.className='msg err';}finally{e.submitter.disabled=false;}
});
$('#user-list').addEventListener('click',async e=>{
  const b=e.target.closest('[data-user-active]');if(!b)return;b.disabled=true;
  try{await api('/api/users/'+b.dataset.userActive,{method:'PUT',body:JSON.stringify({active:b.dataset.active==='true'})});await loadUsers();await loadOperators();}catch(err){toast(err.message,true);b.disabled=false;}
});
$('#form-password').addEventListener('submit',async e=>{
  e.preventDefault();e.submitter.disabled=true;const msg=$('#password-msg');
  try{if($('#password-new').value!==$('#password-confirm').value)throw new Error('As senhas não coincidem.');await api('/api/auth/password',{method:'POST',body:JSON.stringify({current:$('#password-current').value,password:$('#password-new').value})});$('#form-password').reset();msg.className='msg ok';msg.textContent='Senha alterada. As outras sessões foram encerradas.';}
  catch(err){msg.className='msg err';msg.textContent=err.message;}finally{e.submitter.disabled=false;}
});
(async()=>{try{const session=await api('/api/auth/status');if(session.user)await unlockWorkspace(session);else showAuth(session.setupRequired,session.canSetup);}catch(err){showAuth();$('#auth-msg').textContent='Não foi possível conectar ao servidor. Atualize a página para tentar novamente.';}})();
