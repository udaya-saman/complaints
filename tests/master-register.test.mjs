import {test} from 'node:test';
import assert from 'node:assert/strict';
import {File} from 'node:buffer';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {syntheticWorkbook} from './synthetic-workbook.mjs';

const source=readFileSync(new URL('../workbook-2.11.0.js',import.meta.url),'utf8');

async function extract(options={},fallback=false) {
 let result,error;
 const ctx=vm.createContext({Blob,TextDecoder,TextEncoder,ReadableStream,DecompressionStream:fallback?undefined:DecompressionStream,Date,setTimeout,clearTimeout,console,postMessage:message=>{
  if(message.type==='error')error=message.message;
  if(message.type==='complete')result=message.result;
 }});
 ctx.self=ctx;
 new vm.Script(source).runInContext(ctx);
 await ctx.onmessage({data:{file:new File([syntheticWorkbook(options)],'May 2026.xlsx'),period:'2026-05'}});
 if(error)throw Error(error);
 assert.ok(result);
 return result;
}

for(const fallback of [false,true]){
 test('Master Sheet row fidelity, '+(fallback?'pako fallback':'native ZIP'),async()=>{
  const {records,stats}=await extract({},fallback);
  assert.deepEqual(Array.from(records,record=>record.sourceRow),[3,4,7]);
  assert.deepEqual(Array.from(records,record=>record.outlet),['Aluthgama','Aluthgama','Matara 2']);
  assert.equal(stats.ignored,1);
  assert.equal(stats.duplicate,1);
  assert.equal(stats.sourceSheets[0],'Master Sheet (2)');
  assert.equal(records[0].sourceFields.description,'  Original & source <text>  ');
  assert.equal(records[0].sourceFields.action,'Synthetic action');
  assert.equal(records[0].statusRaw,'Pending');
  assert.equal(records[0].status,'resolved');
  assert.equal(records[2].status,'pending');
  assert.ok(records.every(record=>record.areaCoach==='Morris'));
  assert.equal(new Set(records.map(record=>record.id)).size,3);
 });
}

test('an empty Master Sheet does not import the Summary as complaints',async()=>{
 const {records,stats}=await extract({empty:true});
 assert.equal(records.length,0);
 assert.equal(stats.ignored,1);
});

test('an explicit column label takes precedence over the template position',async()=>{
 const {records}=await extract({movedColumns:true});
 assert.deepEqual(Array.from(records,record=>record.outlet),['Aluthgama','Aluthgama','Matara 2']);
 assert.equal(records[0].sourceDescription,'  Original & source <text>  ');
 assert.equal(records[2].description,'Another source complaint');
});

test('the workbook date system determines the displayed date without changing the source cell',async()=>{
 const {records}=await extract({date1904:true});
 assert.equal(records[0].orderDate,'2026-05-12');
 assert.equal(records[0].sourceOrderDate,String((Date.UTC(2026,4,12)-Date.UTC(1904,0,1))/86400000));
});

test('a visible numbered Master Sheet takes precedence over a hidden copy',async()=>{
 const {records,stats}=await extract({extraMasterState:'hidden'});
 assert.equal(records.length,3);
 assert.deepEqual(Array.from(stats.sourceSheets),['Master Sheet (2)']);
});

test('two populated visible master registers require an unambiguous source',async()=>{
 await assert.rejects(()=>extract({extraMasterState:'visible'}),/More than one Master Sheet/);
});
