// Completely synthetic, self-contained XLSX test data. No customer information.
import {deflateRawSync} from 'node:zlib';
const xml=s=>String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
const crc32=b=>{let c=0xffffffff;for(const v of b){c^=v;for(let i=0;i<8;i++)c=(c>>>1)^((c&1)?0xedb88320:0);}return (c^0xffffffff)>>>0;};
function zip(entries){const locals=[],central=[];let offset=0;for(const [name,source] of Object.entries(entries)){
 const n=Buffer.from(name),raw=Buffer.from(source),data=deflateRawSync(raw),crc=crc32(raw);
 const l=Buffer.alloc(30);l.writeUInt32LE(0x04034b50);l.writeUInt16LE(20,4);l.writeUInt16LE(8,8);l.writeUInt32LE(crc,14);l.writeUInt32LE(data.length,18);l.writeUInt32LE(raw.length,22);l.writeUInt16LE(n.length,26);
 const c=Buffer.alloc(46);c.writeUInt32LE(0x02014b50);c.writeUInt16LE(20,4);c.writeUInt16LE(20,6);c.writeUInt16LE(8,10);c.writeUInt32LE(crc,16);c.writeUInt32LE(data.length,20);c.writeUInt32LE(raw.length,24);c.writeUInt16LE(n.length,28);c.writeUInt32LE(offset,42);
 locals.push(l,n,data);central.push(c,n);offset+=l.length+n.length+data.length;
 }const cd=Buffer.concat(central),end=Buffer.alloc(22);end.writeUInt32LE(0x06054b50);end.writeUInt16LE(Object.keys(entries).length,8);end.writeUInt16LE(Object.keys(entries).length,10);end.writeUInt32LE(cd.length,12);end.writeUInt32LE(offset,16);return Buffer.concat([...locals,cd,end]);}
const row=(n,fields)=>'<row r="'+n+'">'+Object.entries(fields).map(([c,v])=>'<c r="'+c+n+'" t="inlineStr"><is><t xml:space="preserve">'+xml(v)+'</t></is></c>').join('')+'</row>';
const head={B:'Area Coach',C:'Outlet',D:'Order Date',F:'Customer Name',G:'Customer Contact Number',H:'Order Number',I:'Service Channel',J:'Complaint Channel',K:'Complaint Type',N:'Product Details',O:'Overwritten header',P:'Sales Centre Comment',Q:'Complaint lodged by',R:'outlet',U:'yes',V:'Closure Directive By',W:'Sales Centre Closure Status',X:'Customer Feedback Status',Y:'Remark'};
const sample={B:'Tharanga',C:'Alutgama',D:'2026-05-12',F:'Synthetic customer',G:'0000000000',H:'TEST-01',I:'Take away',J:'GES',K:'Product related',N:'Synthetic product',O:'  Original & source <text>  ',P:'Synthetic sales response',Q:'Synthetic agent',R:'Synthetic action',U:'Yes',V:'Morris',W:'Pending',X:'Satisfied',Y:'Synthetic note'};
export function syntheticWorkbook({empty=false,movedColumns=false,date1904=false,extraMasterState}={}) {
 const headers={...head}, record={...sample};
 if(movedColumns){
  headers.A='Outlet Code';
  headers.O='Notes from a previous layout';
  headers.AA='Complaint Description';
  record.A='Outside Scope';
  record.AA=record.O;
  record.O='Do not use this column as the complaint';
 }
 if(date1904)record.D=String((Date.UTC(2026,4,12)-Date.UTC(1904,0,1))/86400000);
 const other={...record,C:'Matara 2',H:'TEST-02',I:'Delivery',J:'Call centre',W:'Pending',U:'',V:''};
 other[movedColumns?'AA':'O']='Another source complaint';
 const master=[row(1,headers),row(2,{...record,C:'Kegalle'}),...(empty?[]:[row(3,record),row(4,record),row(7,other)])];
 const summary=[row(1,head),row(2,{...sample,C:'Megalle',O:'Not a source record'})];
 const wrap=rows=>'<worksheet><sheetData>'+rows.join('')+'</sheetData></worksheet>';
 const sheets=['<sheet name="Summary" r:id="rId1"/>','<sheet name="Master Sheet (2)" r:id="rId2"/>'];
 const entries={'xl/worksheets/sheet1.xml':wrap(summary),'xl/worksheets/sheet2.xml':wrap(master)};
 if(extraMasterState){
  sheets.push('<sheet name="Master Sheet" r:id="rId3" state="'+extraMasterState+'"/>');
  entries['xl/worksheets/sheet3.xml']=wrap(summary);
 }
 const links=sheets.map((_,index)=>'<Relationship Id="rId'+(index+1)+'" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet'+(index+1)+'.xml"/>');
 entries['xl/workbook.xml']='<workbook>'+(date1904?'<workbookPr date1904="1"/>':'')+'<sheets>'+sheets.join('')+'</sheets></workbook>';
 entries['xl/_rels/workbook.xml.rels']='<Relationships>'+links.join('')+'</Relationships>';
 return zip(entries);
}
