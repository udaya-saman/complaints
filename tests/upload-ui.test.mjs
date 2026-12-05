import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const get = path => readFileSync(new URL('../'+path,import.meta.url),'utf8');
const html = get('index.html'), source = get('app.js'), boot = get('startup.js'), styles = get('styles.css');
const block = source.slice(source.indexOf('const MONTH_NAMES ='),source.indexOf('const monthName='))
 + source.slice(source.indexOf('function clearImport()'),source.indexOf('function importFile()'));

function harness() {
 const state = {preview:{period:'2026-11'},importedPeriod:'2026-11'};
 const calls = {routes:[],messages:[],imports:0};
 const make = new Function('state','navigate','alertToast','importFile',block+';return {filenamePeriod,useComplaintFile};');
 const functions = make(state,route=>calls.routes.push(route),message=>calls.messages.push(message),()=>calls.imports++);
 return {...functions,state,calls};
}

test('upload actions retain native file inputs',()=>{
 assert.match(html,/<label[^>]*id="import-excel-button"[^>]*>[^]*?<input[^>]*id="global-excel-file"[^>]*type="file"/);
 assert.match(styles,/\.native-picker input\[type=file\][^}]*position:\s*absolute/);
 assert.match(source,/data-import-input/);
 assert.doesNotMatch(source,/input\.click\(\)|id="start-import"|Earlier imports need rechecking/);
});

test('selection handler queues before startup and dispatches repeated selections',()=>{
 let onChange;
 const events = [], window = {addEventListener(){}};
 const document = {
  addEventListener(type,callback){if(type==='change')onChange=callback;},
  getElementById(){return null;},
  dispatchEvent(event){events.push(event);}
 };
 function CustomEvent(type,{detail}){this.type=type;this.detail=detail;}
 new Function('document','window','CustomEvent','setTimeout',boot)(document,window,CustomEvent,()=>{});
 const file = {name:'test.xlsx'}, input = {type:'file',id:'global-excel-file',files:[file],value:'test.xlsx'};
 onChange({target:input});
 assert.equal(window.hubPendingFile,file);
 assert.equal(input.value,'');
 window.hubReady = true;
 onChange({target:input});
 assert.equal(events[0].detail,file);
});

test('selecting a new file clears the previous extraction',()=>{
 const app = harness();
 app.useComplaintFile({name:'October.xlsx',size:123});
 assert.deepEqual(app.calls.routes,['#/library']);
 assert.equal(app.state.selectedFile.name,'October.xlsx');
 assert.equal(app.state.preview,null);
 assert.equal(app.state.importedPeriod,'');
 assert.equal(app.calls.imports,0);
});

test('unsupported, empty and oversized files display an import error',()=>{
 for(const [name,size] of [['wrong.exe',120],['empty.xlsx',0],['large.xlsx',513*1024*1024]]){
  const app = harness();
  app.useComplaintFile({name,size});
  assert.ok(app.state.importError);
  assert.equal(app.state.selectedFile,null);
  assert.equal(app.calls.imports,0);
 }
});

test('recognized filenames start extraction without a button',()=>{
 const cases = [
  ['PHSL Customer Complaint Report - April 2026 (2).xlsx','2026-04'],
  ['Complaint Report_Jun_2026.xlsm','2026-06'],
  ['2026-09 complaint report.csv','2026-09']
 ];
 for(const [name,period] of cases){
  const app = harness();
  app.useComplaintFile({name,size:100});
  assert.equal(app.state.importPeriod,period);
  assert.equal(app.calls.imports,1);
 }
});

test('ambiguous reporting months require an explicit month',()=>{
 const app = harness();
 app.useComplaintFile({name:'May 2026 - June 2026.xlsx',size:100});
 assert.equal(app.state.importPeriod,'');
 assert.equal(app.calls.imports,0);
});

test('file cannot change during analysis or save',()=>{
 for(const flag of ['importing','saving']){
  const app = harness();
  app.state[flag] = true;
  app.state.selectedFile = {name:'original.xlsx',size:50};
  app.useComplaintFile({name:'other.xlsx',size:40});
  assert.equal(app.state.selectedFile.name,'original.xlsx');
  assert.match(app.calls.messages[0],/Finish the current operation/);
 }
});

test('repair only touches app-scoped cache and never deletes saved database',()=>{
 const repair = get('update.js');
 assert.match(repair,/reg\.scope===root\.href/);
 assert.match(repair,/req\.url\.startsWith\(root\.href\)/);
 assert.doesNotMatch(repair,/indexedDB\.deleteDatabase|localStorage\.clear|sessionStorage\.clear/);
});
