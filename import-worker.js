import {openZip} from './zip-reader.js';
import {detectHeaders,normalizeComplaint,canonicalOutlet,normalized} from './parser-core.js';
const xmlDecode=s=>String(s??'').replace(/&(?:#x([\da-f]+)|#(\d+)|amp|lt|gt|quot|apos);/gi,(full,hex,dec)=>{
  if(hex||dec){const n=parseInt(hex||dec,hex?16:10);return Number.isFinite(n)&&n<=0x10ffff?String.fromCodePoint(n):full;}
  return ({'&amp;':'&','&lt;':'<','&gt;':'>','&quot;':'"','&apos;':"'"})[full.toLowerCase()]??full;
});
const attr=(tag,key)=>{const r=new RegExp('(?:^|\\s)'+key+'="([^"]*)"');return tag.match(r)?.[1]||'';};
const sharedValues=xml=>{
  const out=[];const re=/<si(?:\s[^>]*)?>([\s\S]*?)<\/si>/g;let m;
  while((m=re.exec(xml))){let t='',inner=m[1].replace(/<rPh\b[^>]*>[\s\S]*?<\/rPh>/g,'');const ts=/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g;let part;while((part=ts.exec(inner)))t+=xmlDecode(part[1]);out.push(t);}
  return out;
};
export const readCells=(fragment,shared)=>{
  const row={}; const re=/<c\b([^>]*?)(?:\/\s*>|>([\s\S]*?)<\/c>)/g;let m;
  while((m=re.exec(fragment))){
    const ref=attr(m[1],'r');const col=ref.match(/^[A-Z]+/)?.[0];if(!col)continue;
    const body=m[2]||'';if(!body)continue;
    const inline=attr(m[1],'t')==='inlineStr';
    let raw='';if(inline){for(const hit of body.matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g))raw+=xmlDecode(hit[1]);}
    else{const v=body.match(/<v(?:\s[^>]*)?>([\s\S]*?)<\/v>/);if(!v)continue;raw=xmlDecode(v[1]);}
    row[col]=attr(m[1],'t')==='s'?(shared[Number(raw)]??''):raw;
  }
  return row;
};
async function parseXmlRows(stream, shared, visit, progress, totalBytes){
  const reader=stream.getReader(),decoder=new TextDecoder();let buffer='',readBytes=0,lastPercent=0,rowsScanned=0;
  while(true){const {value,done}=await reader.read();if(done)break;
    readBytes+=value.byteLength;buffer+=decoder.decode(value,{stream:true});
    // Avoid ever building the inflated worksheet in memory. Consume one row at a time.
    const rowRe=/<row\b[^>]*?\/\s*>|<row\b[^>]*?>[\s\S]*?<\/row>/g;
    let m,lastEnd=0;
    while((m=rowRe.exec(buffer))){lastEnd=rowRe.lastIndex;rowsScanned++;
      const xml=m[0];if(!/<(?:v|is)(?:\s|>)/.test(xml))continue;
      const rowNumber=xml.match(/<row\b[^>]*\br="(\d+)"/)?.[1]||String(rowsScanned);
      visit(readCells(xml,shared),rowNumber);
    }
    if(lastEnd)buffer=buffer.slice(lastEnd);
    else if(buffer.length>2_000_000){ // Retain at most an incomplete row, never the XML prefix.
      const start=buffer.lastIndexOf('<row ');buffer=start>=0?buffer.slice(start):buffer.slice(-100);
      if(buffer.length>2_000_000)throw Error('A worksheet row is too large to process safely.');
    }
    const percent=totalBytes?Math.min(96,Math.floor(readBytes/totalBytes*96)):0;
    if(percent>=lastPercent+3){lastPercent=percent;progress(percent,rowsScanned);}
  }
  if(buffer){const re=/<row\b[^>]*>[\s\S]*?<\/row>/g;for(const m of buffer.matchAll(re)){if(/<(?:v|is)(?:\s|>)/.test(m[0]))visit(readCells(m[0],shared),'');}}
  return rowsScanned;
}
function csvRows(text){
  const rows=[];let row=[],field='',quoted=false;
  text=text.replace(/^\ufeff/,'');
  for(let i=0;i<text.length;i++){
    const c=text[i];
    if(c==='"'){if(quoted && text[i+1]==='"'){field+='"';i++;}else quoted=!quoted;}
    else if(c===','&&!quoted){row.push(field);field='';}
    else if((c==='\n'||c==='\r')&&!quoted){if(c==='\r'&&text[i+1]==='\n')i++;row.push(field);field='';rows.push(row);row=[];}
    else field+=c;
  }
  if(quoted)throw Error('The CSV contains an unfinished quoted field. Export it again and retry.');
  if(field!==''||row.length){row.push(field);rows.push(row);}return rows;
}
// Source rows are retained even when their mapped values are identical.
export function collector(period,{date1904=false}={}) {
 const seen = new Set(), records = [], reasonCounts = {}, unknown = new Map(), identities = new Set();
 let ignored = 0, dateMismatch = 0, duplicate = 0, missingStatus = 0, possibleDuplicates = 0;
 const sourceSheets = [];
 return {
  sheet(_mapping,sheetName) { sourceSheets.push(sheetName); },
  add(row,map,sourceRow) {
   const meaningful = key => {
    const value = String(row[map[key]] ?? '').trim();
    return value && !/^#(?:N\/A|REF!|VALUE!|DIV\/0!|NAME\?|NUM!|NULL!)$/i.test(value);
   };
   if (!['outlet','description','type','customerName','orderNumber'].some(meaningful)) return;
   const record = normalizeComplaint(row,map,sourceRow,period,{date1904});
   if (record.ignored) {
    ignored++;
    reasonCounts[record.reason] = (reasonCounts[record.reason] || 0) + 1;
    if (record.reason === 'unknownOutlet') unknown.set(record.originalOutlet,(unknown.get(record.originalOutlet)||0)+1);
    return;
   }
   record.sourceSheet = sourceSheets[0] || '';
   const signature = JSON.stringify(record.sourceFields);
   if (seen.has(signature)) duplicate++;
   seen.add(signature);
   if (identities.has(record.identity)) possibleDuplicates++;
   identities.add(record.identity);
   if (record.orderDate && /^\d{4}-\d\d-\d\d$/.test(record.orderDate) && record.orderDate.slice(0,7) !== period) dateMismatch++;
   if (!record.statusRaw && !record.closedFlag) missingStatus++;
   records.push(record);
  },
  result() {
   return {period,records,stats:{found:records.length,ignored,reasonCounts,duplicate,dateMismatch,headerSheets:sourceSheets.length,missingStatus,
    sourceSheets,possibleDuplicates,missingCoachColumn:false,unknownOutlets:Object.fromEntries(unknown),warnings:[]}};
  }
 };
}
// Locate the real complaint header, not the first occurrence of "Outlet".
const CORE_FIELDS=['description','type','orderDate','orderNumber','customerName','status','closedFlag','action','salesAction','customerContact','lodgedBy'];
function headerEvidence(map){
 if(!map?.outlet)return {strength:0,score:0,fieldCount:0};
 const fields=CORE_FIELDS.filter(k=>!!map[k]);
 const strong=fields.filter(k=>['description','type','orderDate','orderNumber','customerName','status'].includes(k));
 const score=fields.reduce((n,key)=>n+({description:5,type:3,orderNumber:3,orderDate:3,customerName:2,status:2,closedFlag:2,action:2,salesAction:2,customerContact:1,lodgedBy:1}[key]||1),0);
 return {strength:strong.length>=2?3:strong.length===1?2:fields.length?1:0,score,fieldCount:fields.length};
}
function newCandidate(map,sheetName,rowNumber,period,options){
 const c=collector(period,options);c.sheet(map,sheetName);
 return {map,c,sheetName,headerRow:Number(rowNumber)||0,rows:0,evidence:headerEvidence(map)};
}
function chooseCandidate(candidates){
 const evaluated=candidates.map(candidate=>({...candidate,result:candidate.c.result()}));
 const usable=evaluated.filter(c=>c.result.records.length>0);
 const qualified=usable.filter(c=>c.evidence.strength>=2);
 const pool=qualified.length?qualified:usable;
 if(!pool.length)return evaluated.sort((a,b)=>b.evidence.strength-a.evidence.strength||b.evidence.score-a.evidence.score)[0]||null;
 return pool.sort((a,b)=>b.evidence.strength-a.evidence.strength||b.result.records.length-a.result.records.length||b.evidence.score-a.evidence.score||a.headerRow-b.headerRow)[0];
}
function captureTableRow(candidates,row,rowNum,period,sheetTitle,options){
 if(!Object.values(row).some(v=>String(v).trim()))return;
 const hasKnownOutlet=candidates.some(candidate=>canonicalOutlet(row[candidate.map.outlet]));
 const map=hasKnownOutlet?null:detectHeaders(row);
 if(map){
  const signature=Object.entries(map).sort(([a],[b])=>a.localeCompare(b)).map(([field,col])=>field+':'+col).join('|');
  if(!candidates.some(c=>c.signature===signature)&&candidates.length<24){
   const candidate=newCandidate(map,sheetTitle,rowNum,period,options);candidate.signature=signature;candidates.push(candidate);
  }
  return;
 }
 for(const candidate of candidates){
  if(Number(rowNum)>candidate.headerRow){candidate.c.add(row,candidate.map,rowNum);candidate.rows++;}
 }
}
// Independent rescue for PHSL-style complaint registers. Area Coach is
// source metadata only; Outlet determines whether a row is included.
const PHSL_COLUMNS={coach:'B',outlet:'C',orderDate:'D',customerName:'F',customerContact:'G',orderNumber:'H',service:'I',channel:'J',type:'K',product:'N',description:'O',salesAction:'P',lodgedBy:'Q',action:'R',closedFlag:'U',closureDirective:'V',status:'W',feedback:'X',notes:'Y'};
function phslHeaderRow(row){
 const norm=key=>normalized(row[key]);
 if(norm('C')!=='outlet')return null;
 const anchors=[['D','orderdate'],['F','customername'],['H','ordernumber'],['I','servicechannel'],['J','complaintchannel'],['K','complainttype'],['W','salescentreclosurestatus']];
 const matched=anchors.filter(([key,value])=>norm(key)===value).length;
 if(matched<2)return null;
 // Explicit labels take precedence when columns have moved. Reserve the
 // position-only rescue for the recognizable PHSL template.
 return {...(matched>=6?PHSL_COLUMNS:{}),...detectHeaders(row),outlet:'C'};
}
function phslDataRow(row){
 if(!canonicalOutlet(row.C))return false;
 const has=key=>String(row[key]??'').trim().length>0;
 return (has('O')&&(has('D')||has('H')||has('K')))||(has('D')&&has('H'));
}
function complaintCoverage(rows){
 return rows.reduce((total,r)=>total+['description','orderDate','orderNumber','customerName','customerContact','statusRaw','action'].filter(k=>String(r[k]??'').trim()).length,0);
}
async function readXlsx(file,period){
 postMessage({type:'progress',percent:1,label:'Finding complaint records…'});
 const zip=await openZip(file),shared=sharedValues(await zip.entryText('xl/sharedStrings.xml',120*1024*1024));
 const workbook=await zip.entryText('xl/workbook.xml'),rels=await zip.entryText('xl/_rels/workbook.xml.rels');
 const properties=workbook.match(/<workbookPr\b[^>]*>/)?.[0]||'';
 const options={date1904:['1','true'].includes(attr(properties,'date1904'))};
 const links=new Map();
 for(const m of rels.matchAll(/<Relationship\b[^>]*>/g)){
  const tag=m[0],target=xmlDecode(attr(tag,'Target'));
  if(attr(tag,'Type').endsWith('/worksheet')&&attr(tag,'TargetMode')!=='External'){
   const raw=target.startsWith('/')?target.slice(1):target.startsWith('xl/')?target:'xl/'+target;
   const parts=[];for(const part of raw.split('/')){if(part==='..')parts.pop();else if(part!=='.'&&part)parts.push(part);}
   links.set(attr(tag,'Id'),parts.join('/'));
  }
 }
 const sheets=[];
 for(const m of workbook.matchAll(/<sheet\b[^>]*>/g)){
  const tag=m[0],path=links.get(attr(tag,'r:id')),entry=zip.entries.get(path);
  if(entry)sheets.push({...entry,title:xmlDecode(attr(tag,'name')),hidden:!!attr(tag,'state')&&attr(tag,'state')!=='visible'});
 }
 if(!sheets.length)throw Error('No readable Excel worksheets were found.');
 const master=x=>/^master\s*sheet(?:\s*\(\d+\))?$/i.test(x.title.trim());
 const summary=x=>/^(data\s*sheet|summary|complaint\s*insights|closure\s*snapshot|pivot\s*table|dashboard)(?:\s*\(\d+\))?$/i.test(x.title.trim());
 const named=sheets.filter(master),visibleMasters=named.filter(sheet=>!sheet.hidden);
 const ordered=visibleMasters.length?visibleMasters:named.length?named:sheets.filter(sheet=>!sheet.hidden&&!summary(sheet));
 const errors=[],foundMasters=[];
 let chosen=null;
 for(let i=0;i<ordered.length;i++){
  const sheet=ordered[i],candidates=[];
  const fallbackCollector=collector(period,options);
  fallbackCollector.sheet(PHSL_COLUMNS,sheet.title);
  let anchored=null,sourceMap=null,rescueHints=0;
  try{
   const stream=await zip.entryStream(sheet.name);
   await parseXmlRows(stream,shared,(row,rowNum)=>{
    const map=phslHeaderRow(row);
    if(map){
     if(!anchored){anchored=collector(period,options);anchored.sheet(map,sheet.title);sourceMap=map;}
     return;
    }
    if(anchored){
     anchored.add(row,sourceMap,rowNum);
     return;
    }
    captureTableRow(candidates,row,rowNum,period,sheet.title,options);
    if(Number(rowNum)<=1)return;
    if(phslDataRow(row))rescueHints++;
    if(canonicalOutlet(row.C))fallbackCollector.add(row,PHSL_COLUMNS,rowNum);
   },(pct)=>postMessage({type:'progress',percent:Math.min(96,Math.floor((i+pct/100)/ordered.length*96)),label:'Reading complaint records'}),sheet.uncompressed);
  }catch(error){
   if(master(sheet))throw Error(`The complaint register could not be read completely: ${error.message}`);
   errors.push(`${sheet.title}: ${error.message}`);
   continue;
  }
  // A recognized register remains authoritative even when it has zero
  // eligible records. Summary worksheets cannot supply missing complaints.
  const candidate=anchored?null:chooseCandidate(candidates);
  let result=anchored?.result()||candidate?.result||null,quality=anchored?5:candidate?.evidence.strength||0;
  const fallback=fallbackCollector.result();
  const rescueValid=!anchored&&fallback.records.length>0&&(rescueHints>=2||(master(sheet)&&rescueHints>=1));
  if(rescueValid&&(!result||fallback.records.length>result.records.length||
       (fallback.records.length===result.records.length&&complaintCoverage(fallback.records)>complaintCoverage(result.records)))){
   result=fallback;
   quality=4;
  }
  if(!result)continue;
  if(master(sheet))foundMasters.push({result,quality});
  if(!chosen||quality>chosen.quality||(quality===chosen.quality&&result.records.length>chosen.result.records.length))chosen={result,quality};
 }
 const populated=foundMasters.filter(register=>register.result.records.length);
 if(populated.length>1)throw Error('More than one Master Sheet contains complaints. Choose a report with one source register.');
 if(populated.length===1)chosen=populated[0];
 if(!chosen)throw Error(errors.length?`No complaint sheet could be read. ${errors[0]}`:'No complaint register with an Outlet heading was found.');
 const result=chosen.result;
 result.stats.ignoredSheets=sheets.filter(s=>!result.stats.sourceSheets.includes(s.title)).map(s=>s.title);
 if(errors.length)result.stats.warnings.push(...errors);
 return result;
}
async function readCsv(file,period){
 if(file.size>160*1024*1024)throw Error('CSV exceeds the safe text processing size. Please use an Excel .xlsx workbook for very large reports.');
 const rows=csvRows(await file.text()),candidates=[];
 for(let i=0;i<rows.length;i++){
  const o={};rows[i].forEach((v,j)=>{let n=j+1,s='';while(n){n--;s=String.fromCharCode(65+n%26)+s;n=Math.floor(n/26);}o[s]=v;});
  captureTableRow(candidates,o,i+1,period,'CSV');
 }
 const chosen=chooseCandidate(candidates);
 if(!chosen)return collector(period).result();
 const result=chosen.result;result.stats.ignoredSheets=[];return result;
}
self.onmessage=async e=>{
  const {file,period}=e.data||{};
  try{
    if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(period))throw Error('Choose a valid year and month.');
    if(!(file instanceof Blob))throw Error('Please select a file to import.');
    const ext=String(file.name||'').toLowerCase().split('.').pop();
    if(!['xlsx','xlsm','csv'].includes(ext))throw Error('Choose a .xlsx, .xlsm or .csv complaint file.');
    const result=ext==='csv'?await readCsv(file,period):await readXlsx(file,period);
    if(!result.stats.headerSheets){throw Error('No complaint table was detected. Please check that the file contains an Outlet heading and complaint details.');}
    postMessage({type:'complete',result});
  }catch(err){postMessage({type:'error',message:err instanceof Error?err.message:'The file could not be read.'});}
};
