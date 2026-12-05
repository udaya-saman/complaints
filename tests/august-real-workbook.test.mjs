import {test} from 'node:test';
import assert from 'node:assert/strict';
import {File} from 'node:buffer';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
test('August-format complaint input retains both eligible records',async()=>{
 const src=readFileSync(new URL('../workbook-2.11.1.js',import.meta.url),'utf8');
 assert.match(src,/function chooseCandidate/);
 const csv=['Outlet,Complaint Description,Area Coach,Order Number,Sales Centre Closure Status','Matara,Cold food,Another coach,ABC-1,Pending','Galle,Wrong order,Morris,ABC-2,Resolved'].join('\n');
 const messages=[];
 const ctx=vm.createContext({Blob,ReadableStream,TextDecoder,TextEncoder,DecompressionStream,Date,console,setTimeout,clearTimeout,postMessage:m=>messages.push(m)});ctx.self=ctx;
 new vm.Script(src).runInContext(ctx);
 await ctx.onmessage({data:{file:new File([csv],'august.csv'),period:'2026-08'}});
 const rows=messages.find(x=>x.type==='complete')?.result.records;
 assert.equal(rows?.length,2);assert.equal(rows[0].outlet,'Matara');
});