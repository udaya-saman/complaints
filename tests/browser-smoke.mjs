import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {resolve,extname} from 'node:path';
import {chromium} from 'playwright';
import {syntheticWorkbook} from './synthetic-workbook.mjs';

const root=resolve(process.env.APP_ASSET_DIR||'.');
const types={'.html':'text/html','.js':'application/javascript','.css':'text/css','.json':'application/json','.webmanifest':'application/manifest+json','.png':'image/png'};
const server=createServer(async(req,res)=>{
 try{
  const path=new URL(req.url,'http://localhost').pathname;
  if(!path.startsWith('/complaints/')){res.writeHead(404).end();return;}
  const file=resolve(root,path.slice('/complaints/'.length)||'index.html');
  if(!file.startsWith(root+'/')){res.writeHead(403).end();return;}
  const data=await readFile(file);
  res.writeHead(200,{'Content-Type':types[extname(file)]||'application/octet-stream'}).end(data);
 }catch{res.writeHead(404).end();}
});
const fixture={
 name:'PHSL Customer Complaint Report - May 2026.xlsx',
 mimeType:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
 buffer:syntheticWorkbook()
};
const heading=(page,name)=>page.getByRole('heading',{name,exact:true}).waitFor();
const resultFor=(page,label)=>page.locator('.import-output').getByText(label,{exact:true}).waitFor();
const upload=(page,file)=>page.locator('#global-excel-file').setInputFiles(file);
const go=(page,section)=>page.locator(`.side-nav [data-nav="${section}"]`).click();

await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
let browser;
try{
 const executablePath=process.env.CHROMIUM_EXECUTABLE_PATH;
 browser=await chromium.launch({headless:true,executablePath});
 const ctx=await browser.newContext({viewport:{width:1440,height:900},acceptDownloads:true});
 const page=await ctx.newPage(), errors=[];
 page.on('pageerror',error=>errors.push(String(error)));
 page.on('dialog',async dialog=>{errors.push('Unexpected dialog: '+dialog.message());await dialog.dismiss();});
 const origin=`http://127.0.0.1:${server.address().port}/complaints/`;
 await page.goto(origin);
 await page.waitForFunction(()=>window.hubReady&&!document.querySelector('main').innerText.includes('Loading saved complaint history'));
 await heading(page,'Start with a monthly report');

 await upload(page,fixture);
 await resultFor(page,'May 2026 · Saved on this device');
 await heading(page,'3 complaints extracted');
 assert.equal(await page.locator('.extracted-panel tbody tr').count(),3);
 assert.equal(await page.getByRole('button',{name:'Extract complaints',exact:false}).count(),0);

 await page.locator('.extracted-panel tbody tr').first().getByRole('button',{name:'Details',exact:true}).click();
 const detail=page.getByRole('dialog');
 assert.equal(await detail.locator('.detail-pdf-note').innerText(),'PDF contains customer details.');
 assert.match(await detail.innerText(),/Original & source <text>/);
 const singleDownload=page.waitForEvent('download');
 await detail.locator('#download-complaint-pdf').click();
 assert.match((await singleDownload).suggestedFilename(),/^complaint-2026-05-/);
 await page.keyboard.press('Escape');
 await detail.waitFor({state:'hidden'});

 await page.locator('.extracted-panel').getByRole('button',{name:'View all →'}).click();
 await heading(page,'Complaints');
 const search=page.locator('#search-complaints');
 await search.fill('Another source complaint');
 assert.match(await page.locator('.record-count').innerText(),/^1 matching/);
 await search.fill('Kegalle');
 await heading(page,'No matching complaints');
 await page.locator('#clear-search').click();
 await page.locator('#scope-select').selectOption('cluster:tharanga');
 await heading(page,'No matching complaints');
 await page.locator('#scope-select').selectOption('cluster:morris');
 assert.match(await page.locator('.record-count').innerText(),/^3 matching/);
 await page.locator('[data-status="pending"]').click();
 assert.match(await page.locator('.record-count').innerText(),/^1 matching/);

 await upload(page,fixture);
 const replace=page.getByRole('button',{name:'Replace saved report',exact:true});
 await replace.waitFor();
 assert.equal(await page.locator('.extracted-panel tbody tr').count(),3);
 await replace.click();
 await resultFor(page,'May 2026 · Saved on this device');
 await upload(page,{...fixture,buffer:syntheticWorkbook({empty:true})});
 await heading(page,'0 complaints extracted');
 assert.equal(await replace.count(),0);
 assert.match(await page.locator('.saved-months').innerText(),/3 complaints/);
 await page.locator('#clear-selected-file').click();

 // The other tab has loaded May only. Its automatic June save must not
 // silently replace a report saved to the same month by the first tab.
 const other=await ctx.newPage();
 await other.goto(origin);
 await other.locator('.kpi-val').first().waitFor();
 await upload(page,{...fixture,name:'complaint register.xlsx'});
 await heading(page,'Choose the reporting month');
 await page.locator('#upload-period').fill('2026-06');
 await page.getByRole('button',{name:'Use this month',exact:true}).click();
 await resultFor(page,'June 2026 · Saved on this device');
 await upload(other,{...fixture,name:'PHSL - June 2026.xlsx'});
 await other.getByRole('button',{name:'Replace saved report',exact:true}).waitFor();
 assert.match(await other.locator('.saved-months').innerText(),/complaint register\.xlsx/);
 await other.close();

 await go(page,'overview');
 await heading(page,'Overview');
 assert.equal(await page.locator('.kpi-val').first().innerText(),'3');
 await page.locator('#scope-select').selectOption('cluster:tharanga');
 assert.equal(await page.locator('.kpi-val').first().innerText(),'1');
 await page.locator('#scope-select').selectOption('outlet:Aluthgama');
 assert.equal(await page.locator('.kpi-val').first().innerText(),'2');
 const serviceChannel=page.getByRole('combobox',{name:'Service channel'});
 const complaintChannel=page.getByRole('combobox',{name:'Complaint channel'});
 await page.locator('#scope-select').selectOption('all');
 assert.ok(await serviceChannel.isVisible());
 assert.ok(await complaintChannel.isVisible());
 await serviceChannel.selectOption('take away');
 assert.equal(await page.locator('.kpi-val').first().innerText(),'2');
 await complaintChannel.selectOption('call centre');
 assert.equal(await page.locator('.kpi-val').first().innerText(),'0');
 await serviceChannel.selectOption('delivery');
 assert.equal(await page.locator('.kpi-val').first().innerText(),'1');

 await page.locator('#clear-filters').click();
 await go(page,'reports');
 await heading(page,'PDF reports');
 const reportDownload=page.waitForEvent('download');
 await page.locator('#download-pdf').click();
 const report=await reportDownload;
 assert.equal((await readFile(await report.path(),'utf8')).slice(0,8),'%PDF-1.4');

 await page.waitForFunction(()=>navigator.serviceWorker.controller);
 await ctx.setOffline(true);
 await page.reload();
 await heading(page,'PDF reports');
 await go(page,'overview');
 await page.locator('.kpi-val').first().waitFor();
 assert.equal(await page.locator('.kpi-val').first().innerText(),'3');
 await ctx.setOffline(false);

 for(const width of [320,390,768]){
  await page.setViewportSize({width,height:824});
  const nav=page.locator(width<741?'.mobile-nav':'.side-nav');
  assert.ok(await nav.isVisible());
  for(const route of ['overview','complaints','trends','reports','library']){
   await nav.locator(`[data-nav="${route}"]`).click();
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth+1),`${route} overflows at ${width}px`);
   if(route!=='library'){
    assert.ok(await serviceChannel.isVisible());
    assert.ok(await complaintChannel.isVisible());
    if(width<741){
     assert.ok((await serviceChannel.boundingBox()).height>=44);
     assert.ok((await complaintChannel.boundingBox()).height>=44);
    }
   }
   if(route==='complaints'&&width<741)assert.ok(await page.locator('.mobile-complaint-card').first().isVisible());
  }
 }
 await page.setViewportSize({width:1365,height:900});
 const multilingual='පැමිණිල්ල – வாடிக்கையாளர்';
 const csv=Buffer.from('Outlet,Complaint Description\nGalle,'+multilingual);
 await upload(page,{name:'Complaints July 2026.csv',mimeType:'text/csv',buffer:csv});
 await resultFor(page,'July 2026 · Saved on this device');
 await page.getByRole('button',{name:'Details',exact:true}).click();
 assert.ok((await detail.innerText()).includes(multilingual));
 const unicodeDownload=page.waitForEvent('download');
 await detail.locator('#download-complaint-pdf').click();
 const unicodePdf=await readFile(await (await unicodeDownload).path(),'utf8');
 const unicodeHex=Buffer.from(multilingual,'utf16le').swap16().toString('hex');
 assert.match(unicodePdf,/\/ImageMask true/);
 assert.ok(unicodePdf.includes('/ActualText <FEFF'+unicodeHex+'>'));
 await page.keyboard.press('Escape');

 assert.deepEqual(errors,[]);
 assert.doesNotMatch(await page.locator('body').innerText(),/Earlier imports need rechecking/);
 console.log('PASS: automatic and manual-month import, source detail, filtering, single-action replacement, empty-import protection, concurrent storage, multilingual PDF, offline reload, and mobile layout');
}finally{
 await browser?.close();
 await new Promise(resolve=>server.close(resolve));
}
