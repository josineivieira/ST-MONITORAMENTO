'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const ExcelJS=require('exceljs');
const {aggregate}=require('../management');
const {buildManagementWorkbook}=require('../management-excel');
function fixture(empty=false){
  const shifts=empty?[]:[{id:1,date:'2026-12-07',unit:'CD TUCUNARÉ',client:'TCL SEMP',shift:'Comercial',status:'closed',start_time:'08:00',end_time:'17:00',meta_vehicles:2}];
  const ops=empty?[]:[{id:1,shift_id:1,service_type:'Ovação',status:'finished',qty_loaded:50,people:3,started_at:'2026-12-07T08:00:00Z',finished_at:'2026-12-07T09:00:00Z'},
    {id:2,shift_id:1,service_type:'Desova',status:'finished',qty_loaded:198,people:3,started_at:'2026-12-07T09:00:00Z',finished_at:'2026-12-07T10:00:00Z'}];
  const stops=empty?[]:[{id:1,shift_id:1,loading_id:1,cause_code:'01',status:'closed',duration_min:9,people_affected:3},
    {id:2,shift_id:1,loading_id:2,cause_code:'01',status:'closed',duration_min:6,people_affected:3}];
  const data=aggregate(shifts,ops,stops,empty?[]:[{shift_id:1,planned:3,present:3}],{'01':{label:'Falta de empilhadeira',group_name:'Equipamentos'}});
  const t=data.totals;
  return {...data,filters:{from:'2026-12-07',to:'2026-12-07',client:'TCL SEMP',unit:'CD TUCUNARÉ',shift:''},previous:{from:'2026-12-06',to:'2026-12-06',done:1,products:98,stopped_minutes:5},
    units:empty?[]:[{name:'CD TUCUNARÉ',...t}],clients:empty?[]:[{name:'TCL SEMP',...t}],shifts:empty?[]:[{name:'Comercial',...t}],trend:[{date:'2026-12-07',...t}],alerts:[],generated_at:'2026-12-07T15:00:00Z'};
}
test('Excel salva indicadores, tipos, filtros, logo e todas as abas',async()=>{
  const report=fixture(),wb=buildManagementWorkbook(report,[{title:'=HYPERLINK("malicioso")',owner:'Liderança',due_date:'2026-12-08',status:'open',unit:'CD TUCUNARÉ',cause_code:'01',notes:'Conferir equipamento'}]);
  const buffer=await wb.xlsx.writeBuffer(),saved=new ExcelJS.Workbook();await saved.xlsx.load(buffer);
  assert.equal(saved.worksheets.length,8);
  const summary=saved.getWorksheet('Resumo');assert.equal(summary.getCell('B10').value,2);assert.equal(summary.getCell('J10').value,248);
  assert.equal(summary.getCell('B15').value,15);assert.equal(summary.getCell('F15').value,45);assert.equal(summary.getCell('F10').value,1);
  assert.equal(summary.getImages().length,1);assert.match(summary.getCell('B6').value,/TCL SEMP.*CD TUCUNARÉ/);
  assert.equal(saved.getWorksheet('Causas').getCell('B10').value,'01');
  assert.equal(saved.getWorksheet('Plano de ação').getCell('B10').type,ExcelJS.ValueType.String);
  assert.ok(saved.getWorksheet('Evolução diária').getCell('B10').value instanceof Date);
  assert.equal(saved.getWorksheet('Unidades').getCell('C10').value,report.totals.done);
  assert.equal(saved.getWorksheet('Unidades').getCell('G10').value,report.totals.stopped_minutes);
  for(const ws of saved.worksheets){assert.equal(ws.views[0].showGridLines,false);assert.equal(ws.pageSetup.orientation,ws.name==='Resumo'?'portrait':'landscape');}
  if(process.env.EXCEL_PREVIEW_PATH)require('node:fs').writeFileSync(process.env.EXCEL_PREVIEW_PATH,buffer);
});
test('Excel sem dados mantém taxas indisponíveis e estrutura válida',async()=>{
  const wb=buildManagementWorkbook(fixture(true));
  assert.equal(wb.getWorksheet('Resumo').getCell('F10').value,'Não disponível');
  assert.equal(wb.getWorksheet('Resumo').getCell('B10').value,0);
  const saved=new ExcelJS.Workbook();await saved.xlsx.load(await wb.xlsx.writeBuffer());
  assert.equal(saved.worksheets.length,8);assert.match(saved.getWorksheet('Causas').getCell('B11').value,/Nenhum registro/);
});
