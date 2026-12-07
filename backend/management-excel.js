'use strict';
const ExcelJS=require('exceljs');
const path=require('node:path');
const C={navy:'173B60',blue:'234C78',light:'EDF3F8',ink:'24364B',muted:'61758A',green:'107C65',red:'B83B3B',line:'D8E3ED',white:'FFFFFF'};
const F={count:'#,##0',minutes:'#,##0.0" min"',people:'#,##0.0" min-pessoa"',percent:'0.0%',date:'dd/mm/yyyy'};
const date=value=>value?new Date(value+'T12:00:00Z'):null;
const ratio=value=>value==null?null:value/100;
const impact=row=>row.people_minutes_lost??row.people_minutes??row.hh_lost*60;
const displayDate=value=>value.split('-').reverse().join('/');
const fill=color=>({type:'pattern',pattern:'solid',fgColor:{argb:color}});
function buildManagementWorkbook(report,actions=[]){
  const wb=new ExcelJS.Workbook();
  wb.creator='ST Serviços de Logística';wb.subject='Acompanhamento operacional';wb.title='Relatório gerencial';
  wb.created=new Date(report.generated_at);wb.modified=wb.created;
  wb.calcProperties={fullCalcOnLoad:true,calcMode:'autoNoTable',iterate:true,iterateCount:100,iterateDelta:0.001};
  const scope=report.filters,t=report.totals;
  const scopeText=`Empresa: ${scope.client||'Todas'} / Unidade: ${scope.unit||'Todas'} / Turno: ${scope.shift||'Todos'}`;
  function sheet(name,title,widths){
    const ws=wb.addWorksheet(name,{properties:{defaultRowHeight:18,tabColor:{argb:C.blue}},views:[{showGridLines:false,zoomScale:90}],
      pageSetup:{paperSize:9,orientation:'landscape',fitToPage:true,fitToWidth:1,fitToHeight:0,margins:{left:.25,right:.25,top:.3,bottom:.3,header:.15,footer:.15}},
      headerFooter:{oddFooter:'&LST Serviços de Logística&R&P / &N'}});
    ws.getColumn(1).width=2;widths.forEach((width,i)=>ws.getColumn(i+2).width=width);
    const last=widths.length+1;
    ws.getCell('B2').value=title;ws.getCell('B2').font={name:'Arial',size:14,bold:true,color:{argb:C.navy}};
    ws.getRow(2).height=26;
    for(let col=2;col<=last;col++)ws.getCell(2,col).border={bottom:{style:'thin',color:{argb:C.blue}}};
    ws.mergeCells(2,2,2,name==='Resumo'?10:last);
    ws.getCell('B2').alignment={vertical:'middle',wrapText:false};
    ws.getCell('B3').value=name;ws.getCell('B3').font={name:'Arial',size:10,color:{argb:C.muted}};
    ws.mergeCells(5,2,5,last);ws.getCell('B5').value=`Período: ${displayDate(scope.from)} a ${displayDate(scope.to)}`;
    ws.mergeCells(6,2,6,last);ws.getCell('B6').value=scopeText;ws.getRow(6).height=30;
    ws.mergeCells(7,2,7,last);ws.getCell('B7').value=`Fonte: registros do sistema ST. Gerado em ${new Date(report.generated_at).toLocaleString('pt-BR',{timeZone:process.env.TZ||'America/Sao_Paulo'})}.`;
    ws.getCell('B7').font={name:'Arial',size:10,italic:true,color:{argb:C.muted}};
    ws.getRow(7).height=28;
    return ws;
  }
  function band(ws,row,label,last){
    ws.mergeCells(row,2,row,last);const cell=ws.getCell(row,2);cell.value=label;cell.fill=fill(C.navy);cell.font={name:'Arial',size:10,bold:true,color:{argb:C.white}};ws.getRow(row).height=23;
  }
  function table(name,title,columns,rows,note=''){
    const ws=sheet(name,title,columns.map(c=>c.width||20)),last=columns.length+1;
    const values=rows.map(row=>columns.map(c=>c.get(row)??null));
    ws.addTable({name:'ST_'+wb.worksheets.length,ref:'B9',headerRow:true,totalsRow:false,
      style:{theme:'TableStyleMedium2',showRowStripes:true},columns:columns.map(c=>({name:c.label,filterButton:true})),rows:values});
    ws.views=[{state:'frozen',xSplit:2,ySplit:9,showGridLines:false,zoomScale:90}];
    ws.pageSetup.printTitlesRow='1:9';ws.getRow(9).height=34;
    for(let c=2;c<=last;c++){
      const cell=ws.getCell(9,c);cell.fill=fill(C.navy);cell.font={name:'Arial',size:10,bold:true,color:{argb:C.white}};cell.alignment={horizontal:'center',vertical:'middle',wrapText:true};
    }
    rows.forEach((row,i)=>{
      const rn=i+10;
      const lines=Math.max(1,...columns.map(col=>{const value=col.get(row);return typeof value==='string'?Math.ceil(value.length/((col.width||20)*.85)):1;}));
      ws.getRow(rn).height=Math.min(409,Math.max(28,lines*14));
      columns.forEach((col,j)=>{const cell=ws.getCell(rn,j+2);cell.numFmt=col.format||F.count;cell.alignment={horizontal:col.format||typeof col.get(row)==='number'?'right':'left',vertical:'middle',wrapText:true};});
    });
    let end=9+rows.length;
    if(!rows.length){end=11;ws.mergeCells(11,2,11,last);ws.getCell('B11').value='Nenhum registro para os filtros selecionados.';}
    if(note){end+=2;ws.mergeCells(end,2,end,last);ws.getCell(end,2).value=note;ws.getRow(end).height=42;}
    ws.pageSetup.printArea=`B2:${ws.getColumn(last).letter}${end}`;
    return ws;
  }
  const summary=sheet('Resumo','Relatório gerencial',[18,10,10,3,18,10,10,3,18,10,10]);
  const logo=wb.addImage({filename:path.join(__dirname,'..','frontend','assets','st-logo.png'),extension:'png'});
  summary.addImage(logo,{tl:{col:10.2,row:1.2},ext:{width:91,height:60}});
  function card(col,row,label,value,format,hint,color=C.blue){
    summary.mergeCells(row,col,row,col+2);summary.mergeCells(row+1,col,row+1,col+2);summary.mergeCells(row+2,col,row+2,col+2);
    for(let r=row;r<=row+2;r++){const cell=summary.getCell(r,col);cell.fill=fill(C.light);cell.alignment={vertical:'middle',wrapText:true};}
    summary.getCell(row,col).value=label;summary.getCell(row,col).font={name:'Arial',size:10,bold:true,color:{argb:C.muted}};
    const cell=summary.getCell(row+1,col);cell.value=value??'Não disponível';cell.numFmt=format;cell.font={name:'Arial',size:20,bold:true,color:{argb:color}};
    summary.getCell(row+2,col).value=hint;summary.getCell(row+2,col).font={name:'Arial',size:10,color:{argb:C.muted}};
    summary.getRow(row).height=23;summary.getRow(row+1).height=35;summary.getRow(row+2).height=30;
  }
  card(2,9,'VEÍCULOS CONCLUÍDOS',t.done,F.count,`Meta: ${t.meta||'não informada'} veículos`,C.green);
  card(6,9,'CUMPRIMENTO DA META',ratio(t.attainment),F.percent,'Considera somente turnos com meta.');
  card(10,9,'PRODUTOS MOVIMENTADOS',t.products,F.count,'Quantidade das operações concluídas.');
  card(2,14,'TEMPO PARADO',t.stopped_minutes,F.minutes,`${t.stoppages} parada(s) encerrada(s)`,C.red);
  card(6,14,'IMPACTO NA EQUIPE',impact(t),F.people,'Minutos parados × pessoas afetadas.',C.red);
  card(10,14,'TEMPO MÉDIO DE CONCLUSÃO',t.cycle_minutes,F.minutes,'Do início ao fim das operações concluídas.');
  band(summary,19,'COMPARAÇÃO COM O PERÍODO ANTERIOR',12);
  summary.mergeCells('B20:L20');summary.getCell('B20').value=`Anterior: ${displayDate(report.previous.from)} a ${displayDate(report.previous.to)}. Atual: ${displayDate(scope.from)} a ${displayDate(scope.to)}.`;summary.getRow(20).height=30;
  [['Indicador','Período anterior','Período atual'],['Veículos concluídos',report.previous.done,t.done],['Tempo parado (min)',report.previous.stopped_minutes,t.stopped_minutes],['Produtos movimentados',report.previous.products,t.products]].forEach((values,i)=>{
    const r=21+i;summary.mergeCells(r,2,r,5);summary.mergeCells(r,6,r,9);summary.mergeCells(r,10,r,12);
    [2,6,10].forEach((col,j)=>{const cell=summary.getCell(r,col);cell.value=values[j]??null;cell.fill=fill(i===0?C.light:C.white);cell.font={name:'Arial',size:10,bold:i===0,color:{argb:C.ink}};cell.numFmt=i===2?'#,##0.0':F.count;cell.alignment={horizontal:j?'right':'left',vertical:'middle'};});summary.getRow(r).height=23;
  });
  band(summary,27,'EQUIPE E CAPACIDADE',12);
  [['Equipe presente / prevista (soma por turno)',`${t.present} / ${t.planned}`],['Faltas por função (soma por turno)',t.absences],
    ['Capacidade da jornada completa (min-pessoa)',t.hh_available*60],['Perda sobre a capacidade',ratio(t.loss_rate)]].forEach(([label,value],i)=>{
    const row=28+i;summary.mergeCells(row,2,row,9);summary.mergeCells(row,10,row,12);summary.getCell(row,2).value=label;summary.getCell(row,10).value=value??'Não disponível';
    summary.getCell(row,10).numFmt=i===3?F.percent:F.count;summary.getCell(row,10).alignment={horizontal:'right'};summary.getRow(row).height=23;
  });
  band(summary,34,'LEITURA DOS RESULTADOS',12);
  const notes=[...report.alerts.map(a=>a.text),'Tempo parado: soma das paradas encerradas por veículo, inclusive quando simultâneas.','Impacto na equipe: soma de minutos de cada parada multiplicados pelas pessoas afetadas.','Efetivo nas abas de detalhe: soma por turno, não representa pessoas únicas no período.'];
  notes.forEach((text,i)=>{const row=i+35;summary.mergeCells(row,2,row,12);summary.getCell(row,2).value=text;summary.getRow(row).height=31;});
  summary.pageSetup.printArea=`B2:L${34+notes.length}`;
  summary.pageSetup.fitToHeight=1;
  summary.pageSetup.orientation='portrait';
  const metricCols=label=>[
    {label,width:30,get:r=>r.name},{label:'Concluídos',width:15,get:r=>r.done},
    {label:'Meta (veículos)',width:17,get:r=>r.meta},{label:'Meta atingida',width:17,get:r=>ratio(r.attainment),format:F.percent},
    {label:'Produtos movimentados',width:22,get:r=>r.products},{label:'Tempo parado (min)',width:22,get:r=>r.stopped_minutes,format:F.minutes},
    {label:'Impacto (min-pessoa)',width:24,get:impact,format:F.people},{label:'Presenças por turno',width:21,get:r=>r.present}];
  for(const [name,title,label,rows] of [['Unidades','Resultados por unidade','Unidade',report.units],['Empresas','Resultados por empresa','Empresa',report.clients],['Turnos','Resultados por turno','Turno',report.shifts]]){
    const ws=table(name,title,metricCols(label),rows,'Percentual da meta considera apenas os turnos com meta informada. Presenças são somadas por turno.');
    if(rows.length)ws.addConditionalFormatting({ref:`E10:E${9+rows.length}`,rules:[{type:'cellIs',operator:'greaterThanOrEqual',formulae:[1],style:{font:{color:{argb:C.green},bold:true}}},{type:'cellIs',operator:'lessThan',formulae:[1],style:{font:{color:{argb:C.red}}}}]});
  }
  table('Evolução diária','Evolução diária da operação',[
    {label:'Data',width:17,get:r=>date(r.date),format:F.date},{label:'Turnos',width:14,get:r=>r.shifts},
    {label:'Concluídos',width:17,get:r=>r.done},{label:'Meta (veículos)',width:18,get:r=>r.meta},
    {label:'Meta atingida',width:17,get:r=>ratio(r.attainment),format:F.percent},{label:'Produtos movimentados',width:23,get:r=>r.products},
    {label:'Tempo parado (min)',width:22,get:r=>r.stopped_minutes,format:F.minutes},{label:'Impacto (min-pessoa)',width:24,get:impact,format:F.people}],report.trend);
  table('Causas','Causas das paralisações',[
    {label:'Código',width:12,get:r=>String(r.code)},{label:'Causa',width:42,get:r=>r.label},{label:'Grupo',width:26,get:r=>r.group},
    {label:'Ocorrências',width:17,get:r=>r.count},{label:'Tempo parado (min)',width:23,get:r=>r.minutes,format:F.minutes},
    {label:'Impacto (min-pessoa)',width:25,get:r=>r.people_minutes??r.hh*60,format:F.people},
    {label:'Participação na perda',width:24,get:r=>ratio(r.pct),format:F.percent}],report.pareto,
    'Ordenação por impacto na equipe. A participação na perda usa minutos-pessoa, e não apenas o tempo parado do veículo.');
  table('Serviços','Resultados por tipo de serviço',[
    {label:'Serviço',width:30,get:r=>r.name},{label:'Operações',width:18,get:r=>r.total},{label:'Concluídas',width:18,get:r=>r.done},
    {label:'Ativas',width:16,get:r=>r.active},{label:'Produtos movimentados',width:26,get:r=>r.products},
    {label:'Tempo parado (min)',width:25,get:r=>r.stopped_minutes,format:F.minutes}],report.services||[]);
  const statuses={open:'Pendente',doing:'Em andamento',done:'Concluída'};
  table('Plano de ação','Plano de ação da equipe',[
    {label:'Ação',width:44,get:r=>r.title},{label:'Responsável',width:26,get:r=>r.owner},{label:'Prazo',width:17,get:r=>date(r.due_date),format:F.date},
    {label:'Situação',width:21,get:r=>statuses[r.status]||r.status},{label:'Unidade',width:25,get:r=>r.unit||'Todas'},
    {label:'Causa',width:12,get:r=>r.cause_code||''},{label:'Observações',width:50,get:r=>r.notes}],actions,
    'Plano atual da unidade, sem limitar o prazo ao período do relatório. As ações são vinculadas à unidade, não à empresa.');
  for(const ws of wb.worksheets){
    ws.eachRow(row=>row.eachCell(cell=>{cell.font={name:'Arial',size:10,color:{argb:C.ink},...cell.font};cell.alignment={vertical:'middle',wrapText:true,...cell.alignment};}));
  }
  wb.views=[{activeTab:0}];
  return wb;
}
module.exports={buildManagementWorkbook};
