import {readFileSync,readdirSync} from 'node:fs';import {File} from 'node:buffer';import assert from 'node:assert/strict';import vm from 'node:vm';
const folder=process.argv[2]||'..';
const expected=[["April",4,22,5,[16,43,47,65,73,77,78,98,105,106,124,156,187,230,238,258,260,266,269,273,280,307,324,357,391,402,439]],["May",5,14,4,[5,7,26,79,109,161,174,176,202,208,233,245,260,264,275,279,367,395]],["June",6,25,2,[5,40,66,88,93,97,137,143,180,185,214,232,271,276,292,297,301,304,307,308,321,346,370,375,383,399,411]],["July",7,30,1,[21,55,75,91,95,111,125,128,131,137,166,167,185,218,222,234,251,285,299,310,312,317,343,353,355,369,394,404,405,410,411]],["August",8,25,5,[9,16,85,96,98,122,127,142,153,154,189,194,197,232,235,239,263,288,296,299,302,311,319,320,324,331,346,448,463,476]],["September",9,11,4,[18,22,29,31,36,42,52,55,87,131,157,205,207,210,234]]];
const source=readFileSync(new URL('../workbook-2.11.1.js',import.meta.url),'utf8');
for(const [month,m,resolved,pending,expectedRows] of expected){
 const files=readdirSync(folder).filter(x=>x.startsWith('PHSL Customer Complaint Report')&&x.includes(month+' 2026')&&x.endsWith('.xlsx'));assert.equal(files.length,1,month);
 let result,error;const ctx=vm.createContext({Blob,TextDecoder,TextEncoder,ReadableStream,DecompressionStream:process.env.PHSL_FORCE_FALLBACK==='1'?undefined:DecompressionStream,Date,setTimeout,clearTimeout,console,postMessage:x=>{if(x.type==='error')error=x.message;if(x.type==='complete')result=x.result;}});ctx.self=ctx;new vm.Script(source).runInContext(ctx);
 await ctx.onmessage({data:{file:new File([readFileSync(folder+'/'+files[0])],files[0]),period:'2026-'+String(m).padStart(2,'0')}});assert.ok(result,error);const {records,stats}=result;
 assert.match(stats.sourceSheets[0],/^Master Sheet/);assert.deepEqual(Array.from(records,r=>r.sourceRow),expectedRows,month+' exact row selection');
 assert.equal(records.filter(x=>x.status==='resolved').length,resolved);assert.equal(records.filter(x=>x.status==='pending').length,pending);
 assert.ok(records.every(r=>r.sourceFields&&r.sourceSheet&&r.sourceFields.outlet===r.sourceOutlet&&r.outlet!=='Kegalle'));assert.equal(new Set(records.map(r=>r.id)).size,records.length);
 console.log(month+': '+records.length+' exact source rows; '+resolved+' resolved; '+pending+' pending');
}
