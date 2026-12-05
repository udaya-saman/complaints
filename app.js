import {OUTLETS,summarize,pendingAge,complaintIdentity,normalizeCategory,verifiedRecordScope,canonicalCoach,coachForOutletAtPeriod,canonicalOutlet,reportKey} from './parser-core.js';
import {channelOptions,matchesChannels,matchesSearch} from './filters.js';
import {listSnapshots,saveSnapshot,removeSnapshot,saveBatch,requestDurableStorage} from './db.js';
import {generateSummaryPdf,generateDetailedPdf,generateComplaintPdf} from './pdf-reports.js';

const VERSION='2.11.0';
const PAGES={overview:['Overview'],complaints:['Complaints'],trends:['Monthly trends'],reports:['PDF reports'],library:['Data library'],update:['Update & repair']};
const $=id=>document.getElementById(id),main=$('main-content'),modal=$('modal-root');
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const num=n=>Number(n||0).toLocaleString('en-LK');
const MONTH_NAMES = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
function filenamePeriod(name) {
 const words = String(name || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim().split(' ');
 const periods = new Set();
 for (let index = 1; index < words.length; index++) {
  const before = words[index - 1], after = words[index];
  const month = MONTH_NAMES.findIndex(label => label === before || label.slice(0, 3) === before || (label === 'september' && before === 'sept'));
  if (month >= 0 && /^20\d{2}$/.test(after)) periods.add(`${after}-${String(month + 1).padStart(2, '0')}`);
  if (/^20\d{2}$/.test(before) && /^(0[1-9]|1[0-2])$/.test(after)) periods.add(`${before}-${after}`);
 }
 return periods.size === 1 ? [...periods][0] : '';
}
const monthName=s=>/^\d{4}-\d{2}$/.test(s||'')?new Date(s+'-01T12:00:00Z').toLocaleString('en-GB',{month:'long',year:'numeric',timeZone:'UTC'}):'No month selected';
const prettyDate=s=>/^\d{4}-\d{2}-\d{2}$/.test(s||'')?new Date(s+'T12:00:00Z').toLocaleString('en-GB',{day:'2-digit',month:'short',year:'numeric',timeZone:'UTC'}):s||'Not provided';
const savePref=(k,v)=>{try{localStorage.setItem(k,v);}catch{}};
const getPref=(k,d='')=>{try{return localStorage.getItem(k)||d;}catch{return d;}};
const state={snapshots:[],route:'overview',mode:getPref('ph-scope-mode','cluster')==='outlet'?'outlet':'cluster',scope:getPref('ph-scope','both'),period:'latest',status:'all',search:'',searchField:'all',serviceChannel:'all',complaintChannel:'all',channelsOpen:false,page:1,selectedFile:null,importPeriod:'',importedPeriod:'',preview:null,importing:false,saving:false,dbLoading:true,progress:0,progressLabel:'',importError:'',includeContacts:false,reportType:'summary',dbError:'',repairing:false,repairStatus:''};
const orderedSnapshots=()=>[...state.snapshots].sort((a,b)=>a.period.localeCompare(b.period));
const latestPeriod=()=>orderedSnapshots().at(-1)?.period||'';
const selectedPeriod=()=>state.period==='latest'?latestPeriod():state.period;
const scopeName=()=>state.mode==='outlet'?(state.scope==='all'?'All outlets':state.scope):state.scope==='tharanga'?'Tharanga':state.scope==='morris'?'Morris':'All outlets';
let cachedSnapshots, cachedRecords;
function allRecords() {
 if (state.snapshots !== cachedSnapshots) {
  cachedRecords = state.snapshots.flatMap(snapshot => (snapshot.records||[]).filter(verifiedRecordScope).map(record => {
   const outlet = canonicalOutlet(record.outlet);
   const coach = coachForOutletAtPeriod(outlet, snapshot.period);
   return {...record, outlet, period:snapshot.period, sourceAreaCoach:record.sourceAreaCoach ?? record.areaCoach, areaCoach:coach, cluster:coach};
  }));
  cachedSnapshots = state.snapshots;
 }
 return cachedRecords;
}
function scopeRecords(records) {
 const coach = state.scope === 'tharanga' ? 'Tharanga' : 'Morris';
 return records.filter(record => {
  const included = state.mode === 'outlet' ? state.scope === 'all' || record.outlet === state.scope : state.scope === 'both' || record.cluster === coach;
  return included && matchesChannels(record, state);
 });
}
function monthRecords() {
 const period = selectedPeriod();
 return scopeRecords(state.period==='all'?allRecords():allRecords().filter(record=>record.period===period));
}
const visibleRecords=()=>monthRecords().filter(r=>(state.status==='all'||r.status===state.status)&&matchesSearch(r,state.search,state.searchField)).sort((a,b)=>((a.status==='pending'?0:1)-(b.status==='pending'?0:1))||(b.orderDate||'').localeCompare(a.orderDate||'')||(b.sourceRow||0)-(a.sourceRow||0));
const picker=(label,classes='btn btn-secondary')=>`<label class="${classes} native-picker">${label}<input type="file" data-import-input aria-label="${label.replace(/[^a-zA-Z ]/g,'').trim()}" accept=".xlsx,.xlsm,.csv,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" ${state.importing||state.saving?'disabled':''}></label>`;
const blankState=(heading,body,link=true)=>`<div class="empty-state"><div class="empty-icon" aria-hidden="true">▤</div><h3>${esc(heading)}</h3><p>${esc(body)}</p>${link?picker('Import Excel report'):''}</div>`;
const orderMeta=r=>`<span class="order-meta"><span class="order-date">${esc(prettyDate(r.orderDate))}</span>${r.orderNumber?`<span class="order-number" title="Order number">${esc(r.orderNumber)}</span>`:''}</span>`;
const statusTag=r=>`<span class="status-tag ${r.status==='resolved'?'is-resolved':'is-pending'}"><i></i>${r.status==='resolved'?'Resolved':'Pending'}</span>`;
function alertToast(message){const el=document.createElement('div');el.className='toast';el.textContent=message;$('toast-root').append(el);setTimeout(()=>el.remove(),5000);}
function header(name,extra=''){
 const descriptions={overview:'Track complaints and prioritize follow-up.',complaints:'Search, filter, and review individual complaints.',trends:'Compare complaint volumes and outcomes across reporting months.',reports:'Download a management summary or detailed complaint register.',library:'Import monthly reports and manage your saved history.'};
 return `<div class="page-header"><div><h1>${esc(PAGES[name][0])}</h1>${descriptions[name]?`<p>${esc(descriptions[name])}</p>`:''}</div>${extra}</div>`;
}
function selectOption(value,text,selected){return `<option value="${esc(value)}" ${selected===value?'selected':''}>${esc(text)}</option>`;}
function filterPanel({includeMonth=true}={}){
 const scope = state.mode === 'outlet' && state.scope !== 'all' ? `outlet:${state.scope}` : state.mode === 'cluster' && state.scope !== 'both' ? `cluster:${state.scope}` : 'all';
 const latest=latestPeriod();
 const periodOpts=[['latest',latest?monthName(latest)+' (latest)':'Latest saved month'],['all','All saved months'],...orderedSnapshots().reverse().map(s=>[s.period,monthName(s.period)])];
 const channels=(id,field,label)=>`<label class="field"><span>${label}</span><select class="select" id="${id}" data-channel="${field}"><option value="all">All channels</option>${channelOptions(allRecords(),field).map(x=>selectOption(x.value,x.label,state[field])).join('')}</select></label>`;
 const activeChannels = Number(state.serviceChannel !== 'all') + Number(state.complaintChannel !== 'all');
 return `<section class="panel filters" aria-label="Report filters"><div class="filters-main">
 ${includeMonth?`<label class="field"><span>Reporting month</span><select id="month-select" class="select" data-period>${periodOpts.map(([v,l])=>selectOption(v,l,state.period)).join('')}</select></label>`:''}
 <label class="field"><span>Outlet or cluster</span><select id="scope-select" class="select" data-scope>${selectOption('all','All outlets',scope)}<optgroup label="Clusters">${selectOption('cluster:morris','Morris',scope)}${selectOption('cluster:tharanga','Tharanga',scope)}</optgroup><optgroup label="Outlets">${OUTLETS.map(outlet=>selectOption(`outlet:${outlet}`,outlet,scope)).join('')}</optgroup></select></label>
 </div><div class="filter-tools"><details class="channel-filters" id="channel-filters" ${state.channelsOpen||activeChannels?'open':''}><summary>Channel filters${activeChannels?` (${activeChannels} active)`:''}</summary><div class="filters-main">${channels('service-channel','serviceChannel','Service channel')}${channels('complaint-channel','complaintChannel','Complaint channel')}</div></details><button class="text-button reset-filters" type="button" id="clear-filters">Reset filters</button></div></section>`;
}
function metrics(rows) {
 const stats = summarize(rows);
 const cards = [
  ['▦', 'Total complaints', num(stats.total), '', 'All matching records'],
  ['◷', 'Pending', num(stats.pending), 'gold', 'Require follow-up'],
  ['✓', 'Resolved', num(stats.resolved), 'green', 'Closed complaints'],
  ['%', 'Resolution rate', stats.total ? `${stats.rate}<span class="kpi-unit">%</span>` : '—', 'accent', 'Resolved share']
 ];
 return `<div class="kpi-grid">${cards.map(([icon,label,value,tone,note])=>`<article class="panel kpi"><div class="kpi-top"><span class="kpi-name">${label}</span><span class="kpi-symbol ${tone}" aria-hidden="true">${icon}</span></div><div class="kpi-val">${value}</div><div class="kpi-note">${note}</div></article>`).join('')}</div>`;
}
function compactTable(rows,limit=8,preview=false){if(!rows.length)return blankState('No matching complaints','Adjust filters or upload a monthly report.',!state.snapshots.length);
 return `<div class="table-scroller complaint-table-scroller"><table class="complaints-table"><thead><tr><th>Outlet / order</th><th>Complaint</th><th>Status</th><th><span class="sr-only">Details</span></th></tr></thead><tbody>
 ${rows.slice(0,limit).map(r=>`<tr><td><strong>${esc(r.outlet)}</strong>${orderMeta(r)}</td><td><span class="description-preview">${esc(r.description||'No description provided')}</span>${r.customerName?`<small>${esc(r.customerName)}</small>`:''}</td><td>${statusTag(r)}</td><td><button class="row-link" type="button" data-detail="${esc(r.period)}|${esc(r.id)}" ${preview?'data-extracted':''}>Details <span aria-hidden="true">→</span></button></td></tr>`).join('')}
 </tbody></table></div><div class="mobile-cards">${rows.slice(0,limit).map(r=>`<article class="mobile-complaint-card"><div class="mobile-card-top"><div><strong>${esc(r.outlet)}</strong>${orderMeta(r)}</div>${statusTag(r)}</div><div class="mobile-card-name">${esc(r.customerName||'Customer not specified')} <small>· Lodged by ${esc(r.lodgedBy||'Not specified')}</small></div><p>${esc(r.description)}</p><button class="row-link" type="button" data-detail="${esc(r.period)}|${esc(r.id)}" ${preview?'data-extracted':''}>View complaint details →</button></article>`).join('')}</div>`;
}
function miniOutlets(rows, limit = OUTLETS.length) {
 if (!rows.length) return blankState('No outlet activity', 'Choose a reporting month or adjust the filters.', false);
 const totals = new Map();
 for (const record of rows) {
  const count = totals.get(record.outlet) || {outlet:record.outlet, total:0, pending:0, resolved:0};
  count.total++;
  count[record.status]++;
  totals.set(record.outlet, count);
 }
 const counts = [...totals.values()].sort((a,b)=>b.pending-a.pending||b.total-a.total||a.outlet.localeCompare(b.outlet)).slice(0,limit);
 const scale = Math.max(...counts.map(record => record.total));
 return `<div class="outlet-bars">${counts.map(r=>`<div class="outlet-bar"><div class="outlet-bar-heading"><strong>${esc(r.outlet)}</strong><span>${num(r.pending)} pending · ${num(r.total)} total</span></div><div class="bar-track" role="img" aria-label="${esc(r.outlet)}, ${r.pending} pending and ${r.resolved} resolved"><span class="bar-pending" data-width="${r.pending/scale*100}"></span><span class="bar-resolved" data-width="${r.resolved/scale*100}"></span></div></div>`).join('')}</div><div class="legend"><span><i class="legend-pending"></i> Pending</span><span><i class="legend-resolved"></i> Resolved</span></div>`;
}
function agingMarkup(rows){const pending=rows.filter(r=>r.status==='pending');const categories=[['0–6 days',0,6],['7–13 days',7,13],['14–29 days',14,29],['30+ days',30,100000]];
 return `<div class="aging-grid">${categories.map(([label,min,max])=>`<div class="aging-cell"><strong>${pending.filter(r=>{const age=pendingAge(r.orderDate);return age!==null&&age>=min&&age<=max;}).length}</strong><span>${label}</span></div>`).join('')}</div><p class="subnote">Age is measured from <strong>Order Date</strong> to today, not from the actual complaint filing date. Missing dates are excluded.</p>`;}
function overview() {
 const rows = monthRecords();
 if (!state.snapshots.length) return `${header('overview')}<section class="welcome-callout"><div class="welcome-copy"><h2>Start with a monthly report</h2><p>Upload your complaint workbook to see the relevant outlets, open cases, and resolution rates.</p>${picker('Upload report','btn btn-primary')}</div><div class="welcome-visual" aria-hidden="true"><div class="sheet-illustration"><i></i><i></i><i></i><i></i></div><span>✓</span></div></section>`;
 const recent = [...rows].sort((a,b)=>Number(a.status==='resolved')-Number(b.status==='resolved')||(b.orderDate||'').localeCompare(a.orderDate||''));
 return `${header('overview','<a href="#/reports" class="btn btn-secondary">Download report</a>')}${filterPanel()}${metrics(rows)}
 <div class="content-grid wide-left"><section class="panel section-card"><div class="section-heading"><div><h2>Complaints to review</h2><p>Pending complaints appear first.</p></div><a href="#/complaints" class="subtle-link">View all →</a></div>${compactTable(recent,6)}</section>
 <section class="panel section-card"><div class="section-heading"><div><h2>Outlet performance</h2><p>Outlets with the most pending complaints.</p></div><a href="#/trends" class="subtle-link">Trends →</a></div>${miniOutlets(rows,6)}</section></div>
 <section class="panel section-card"><div class="section-heading"><h2>Pending complaint age</h2></div>${agingMarkup(rows)}</section>`;
}
function complaints(){const rows=visibleRecords(),size=15,totalPages=Math.max(1,Math.ceil(rows.length/size));state.page=Math.min(state.page,totalPages);
 const options=[['all','All details'],['orderDate','Order Date'],['customerName','Customer Name'],['customerContact','Customer Contact Number'],['orderNumber','Order Number'],['description','Complaint Description']];
 const placeholders={all:'Name, order, phone or issue',customerName:'Enter customer name',customerContact:'Enter 07… or +94…',orderNumber:'Enter order number',description:'Search complaint details…'};
 const s=summarize(monthRecords());
 return `${header('complaints',`<button class="btn btn-secondary" id="export-csv" type="button" ${!rows.length?'disabled':''}>Export CSV</button>`)}${filterPanel()}<section class="panel complaints-panel"><div class="complaint-toolbar"><div class="choice-pills" aria-label="Status filter">${[['all','All',s.total],['pending','Pending',s.pending],['resolved','Resolved',s.resolved]].map(([id,label,count])=>`<button class="pill ${state.status===id?'selected':''}" data-status="${id}" aria-pressed="${state.status===id}" type="button">${label} <strong>${count}</strong></button>`).join('')}</div><span class="record-count">${num(rows.length)} matching complaints</span></div>
 <div class="search-row"><label class="field search-select"><span>Search by</span><select class="select" id="search-field">${options.map(([v,l])=>selectOption(v,l,state.searchField)).join('')}</select></label><label class="field search-input"><span>${state.searchField==='orderDate'?'Order date':'Search complaints'}</span><input class="input" id="search-complaints" type="${state.searchField==='orderDate'?'date':'search'}" ${state.searchField==='customerContact'?'inputmode="tel"':''} placeholder="${esc(placeholders[state.searchField]||'Select an order date')}" value="${esc(state.search)}"></label><button id="clear-search" class="btn btn-secondary clear-search" type="button" ${!state.search?'disabled':''}>Clear</button></div>
 ${compactTable(rows.slice((state.page-1)*size,state.page*size),size)}${rows.length?`<div class="pagination"><span>Showing ${num((state.page-1)*size+1)}–${num(Math.min(rows.length,state.page*size))} of ${num(rows.length)}</span><div><button type="button" data-page="-1" ${state.page===1?'disabled':''}>← Previous</button><span class="page-number">${state.page} / ${totalPages}</span><button type="button" data-page="1" ${state.page>=totalPages?'disabled':''}>Next →</button></div></div>`:''}</section>`;
}
function monthMetrics(filtered=false) {
 const seen = new Set(), byPeriod = new Map();
 for (const record of scopeRecords(allRecords())) {
  if (filtered && ((state.status !== 'all' && record.status !== state.status) || !matchesSearch(record,state.search,state.searchField))) continue;
  if (!byPeriod.has(record.period)) byPeriod.set(record.period, []);
  byPeriod.get(record.period).push(record);
 }
 return orderedSnapshots().map(snapshot => {
  const rows = byPeriod.get(snapshot.period) || [];
  let newCount = 0;
  for (const record of rows) {
   const identity = complaintIdentity(record);
   if (!seen.has(identity)) { seen.add(identity); newCount++; }
  }
  return {...summarize(rows),period:snapshot.period,newCount};
 });
}
function trendsChart(data){if(!data.length)return blankState('Monthly comparisons will appear here','Save reports for at least two different months.',true);
 const max=Math.max(1,...data.map(x=>x.total));return `<div class="chart-scroll"><div class="chart-inner" role="img" aria-label="Monthly complaints stacked into resolved and pending counts">${data.map(m=>`<div class="chart-col"><div class="chart-values">${m.total}</div><div class="chart-bar" data-height="${Math.max(3,m.total/max*180)}"><div class="chart-pending" data-chart-percent="${m.total?Math.round(m.pending/m.total*100):0}"></div></div><span>${esc(m.period.slice(5))}<small>${esc(m.period.slice(0,4))}</small></span></div>`).join('')}</div></div><div class="legend"><span><i class="legend-resolved"></i> Resolved</span><span><i class="legend-pending"></i> Pending</span></div>`;
}
function basicTable(headers,rows,emptyText){if(!rows.length)return blankState('Nothing to show',emptyText,false);
 return `<div class="table-scroller"><table class="simple-table"><thead><tr>${headers.map(h=>`<th>${esc(h)}</th>`).join('')}</tr></thead><tbody>${rows.map(row=>`<tr>${row.map((v,i)=>`<td>${i===0?'<strong>':''}${esc(v)}${i===0?'</strong>':''}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
}
function categoryTable(rows){const map=new Map();for(const r of rows){const c=r.category||normalizeCategory(r.complaintType);const key=reportKey(c);const v=map.get(key)||{name:c,total:0,pending:0,resolved:0};v.total++;v[r.status]++;map.set(key,v);}return basicTable(['Complaint type','Total','Pending','Resolved'],[...map].sort((a,b)=>b[1].total-a[1].total).map(([,v])=>[v.name,v.total,v.pending,v.resolved]),'The selected month has no complaint categories.');}
function trends(){const data=monthMetrics(),displayPeriod=state.period==='all'?latestPeriod():selectedPeriod(),rows=scopeRecords(allRecords()).filter(r=>r.period===displayPeriod),periodOptions=[['latest','Latest saved month'],...orderedSnapshots().reverse().map(s=>[s.period,monthName(s.period)])];
 return `${header('trends',`<a href="#/reports" class="btn btn-secondary">PDF summary</a>`)}${filterPanel({includeMonth:false})}<section class="panel section-card chart-card"><div class="section-heading"><div><h2>Complaint trends across months</h2><p>Stored month-end snapshots. Comparing both new and open complaints.</p></div><span class="info-chip">${data.length} month${data.length===1?'':'s'}</span></div>${trendsChart(data)}<div class="subnote">The total is the number in each saved month's report. “New unique” is the first appearance of a complaint identity in saved history; earlier months missing from your library may affect this count.</div></section>
 <div class="content-grid equal"><section class="panel section-card"><div class="section-heading"><h2>Month-by-month comparison</h2></div>${basicTable(['Month','Total','New unique','Pending','Closed %'],data.map(r=>[monthName(r.period),r.total,r.newCount,r.pending,r.rate+'%']),'Import monthly reports to compare changes.')}</section>
 <section class="panel section-card"><div class="section-heading"><h2>Outlet performance</h2></div><label class="field trend-month-field"><span>Compare this reporting month</span><select class="select" data-period>${periodOptions.map(([v,l])=>selectOption(v,l,state.period==='all'?'latest':state.period)).join('')}</select></label>${miniOutlets(rows)}</section></div>
 <section class="panel section-card"><div class="section-heading"><div><h2>Complaint category breakdown</h2><p>${esc(monthName(displayPeriod))} · normalized for consistent reporting</p></div><span class="info-chip">Based on complaint records</span></div>${categoryTable(rows)}</section>`;
}
function reports(){const rows=visibleRecords(),s=summarize(rows);return `${header('reports')} ${filterPanel()}<div class="reports-layout"><section class="panel section-card"><div class="section-heading"><div><h2>Choose your report</h2><p>PDFs are generated on this device, with no internet connection required.</p></div></div><label class="field report-status-field"><span>Include complaints with status</span><select class="select" data-status-select>${[['all','All complaints'],['pending','Pending only'],['resolved','Resolved only']].map(([v,l])=>selectOption(v,l,state.status)).join('')}</select></label>${state.search?`<div class="alert notice">An active complaint search is also limiting this report: <strong>${esc(state.search)}</strong>. <button type="button" class="text-button" id="clear-report-search">Clear search</button></div>`:''}<div class="report-types"><label class="report-choice ${state.reportType==='summary'?'checked':''}"><input type="radio" name="report" value="summary" ${state.reportType==='summary'?'checked':''}><span class="report-icon">▥</span><span><strong>Management summary</strong><small>A4 portrait · KPI cards, monthly chart, outlet and category statistics</small></span></label><label class="report-choice ${state.reportType==='detail'?'checked':''}"><input type="radio" name="report" value="detail" ${state.reportType==='detail'?'checked':''}><span class="report-icon">☷</span><span><strong>Detailed complaint report</strong><small>A4 landscape · All selected complaints, descriptions and actions</small></span></label></div><div class="report-options"><label class="check-label"><input type="checkbox" id="include-contacts" ${state.includeContacts?'checked':''}> Include customer contact numbers in the detailed PDF</label><p>Contact numbers are hidden by default to reduce unnecessary sharing of personal data.</p></div><button type="button" id="download-pdf" class="btn btn-primary btn-wide" ${rows.length?'':'disabled'}>Generate &amp; download PDF</button><p class="subnote">The report uses your current period, outlet or cluster, status, channel and search filters. Imported source files stay on your device.</p></section>
 <aside class="panel section-card report-preview"><div class="report-preview-title"><span>REPORT PREVIEW</span><span class="info-chip">${state.reportType==='summary'?'A4 Portrait':'A4 Landscape'}</span></div><div class="paper-preview"><div class="preview-redline"></div><small>PIZZA HUT  /  SRI LANKA</small><h3>${state.reportType==='summary'?'Management summary':'Detailed complaint register'}</h3><p>${esc(scopeName())}</p><hr><div class="preview-metrics"><div><strong>${s.total}</strong><span>Total</span></div><div><strong>${s.resolved}</strong><span>Resolved</span></div><div><strong>${s.pending}</strong><span>Pending</span></div></div></div><p class="preview-count">${num(rows.length)} complaints selected · ${esc(state.period==='all'?'All saved months':monthName(selectedPeriod()))}</p></aside></div>`;}
function currentExtraction() {
 return state.preview || state.snapshots.find(report => report.period === state.importedPeriod && Array.isArray(report.records));
}
function importResult(result) {
 const busy = state.importing || state.saving;
 if (busy) return `<div class="import-progress" role="status"><label for="excel-progress">${state.saving?'Saving report':esc(state.progressLabel||'Reading workbook')}</label><progress max="100" ${state.saving?'':`value="${state.progress}"`} id="excel-progress"></progress><small>${state.saving?'Saving on this device':`${state.progress}% complete`}</small></div>`;
 if (state.importError) return `<div class="import-message" role="alert"><h3>Import interrupted</h3><p>${esc(state.importError)}</p></div>`;
 if (state.selectedFile && !state.importPeriod) return `<form id="import-period-form" class="import-period-form"><h3>Choose the reporting month</h3><p>The filename doesn’t specify a single month.</p><label class="field"><span>Reporting month</span><input class="input" type="month" id="upload-period" min="2000-01" max="2099-12" pattern="[0-9]{4}-(0[1-9]|1[0-2])" placeholder="YYYY-MM" required></label><button class="btn btn-primary" type="submit">Use this month</button></form>`;
 if (!result) return `<div class="import-message" role="status"><h3>${state.selectedFile?'Waiting for storage':'Extracted complaints'}</h3><p>${state.selectedFile?'Your report will open once storage is ready.':'Matching complaints will appear here after upload.'}</p></div>`;
 const {total,pending,resolved} = summarize(result.records);
 const alreadySaved = state.snapshots.some(snapshot => snapshot.period === result.period);
 return `<div class="import-result"><div role="status"><h3>${num(total)} complaints extracted</h3><p>${esc(monthName(result.period))}${!state.preview?' · Saved on this device':''}</p></div>
 ${total?`<div class="import-counts"><span><strong>${num(pending)}</strong> Pending</span><span><strong>${num(resolved)}</strong> Resolved</span></div>`: '<p>No matching complaints for the approved outlets.</p>'}
 ${state.preview && total?`<div class="review-actions"><button type="button" class="btn btn-primary" id="save-preview" ${state.dbLoading||state.dbError?'disabled':''}>${alreadySaved?'Replace saved report':'Save report'}</button></div>${alreadySaved?'<p class="replace-note">This will replace the saved report for this month.</p>':''}`:''}
 </div>`;
}
function library(){
 const saved = orderedSnapshots().reverse(), result = currentExtraction();
 const busy = state.importing || state.saving || state.repairing;
 const fileName = state.selectedFile?.name || result?.fileName;
 const last = getPref('ph-last-backup','');
 const days = last ? Math.floor((Date.now()-Date.parse(last))/86400000) : null;
 return `${header('library')}
 <section class="panel section-card upload-panel"><div class="section-heading"><div><h2>Import a monthly report</h2><p>Choose the workbook you want to use. Matching complaints are extracted automatically.</p></div></div>
 <div class="upload-grid"><div class="upload-source"><label class="drop-zone" id="dropzone"><span class="upload-art" aria-hidden="true">⇧</span><strong>${esc(fileName||'Choose a report')}</strong><small>.xlsx, .xlsm or .csv</small><span class="btn btn-secondary">${fileName?'Choose another file':'Browse files'}</span><input id="excel-file" type="file" data-import-input aria-label="Browse complaint files" accept=".xlsx,.xlsm,.csv,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" ${busy?'disabled':''}></label>${state.selectedFile&&!busy?`<button type="button" class="text-button" id="clear-selected-file">${state.preview?'Discard import':'Clear selected file'}</button>`:''}</div>
 <div class="import-output">${importResult(result)}</div></div></section>
 ${result?.records.length?`<section class="panel section-card extracted-panel"><div class="section-heading"><div><h2>Extracted complaints</h2><p>${esc(monthName(result.period))} · ${num(result.records.length)} records</p></div>${state.preview?'':`<button type="button" class="text-button" data-open-month="${esc(result.period)}">View all →</button>`}</div>${compactTable(result.records,6,true)}</section>`:''}
 <div class="content-grid library-grid"><section class="panel section-card"><div class="section-heading"><div><h2>Saved reporting months</h2><p>${saved.length} saved on this device</p></div></div>${saved.length?`<div class="saved-months">${saved.map(report=>`<div class="month-entry"><span class="month-symbol" aria-hidden="true">▦</span><div class="month-text"><strong>${esc(monthName(report.period))}</strong><small>${num((report.records||[]).length)} complaints · ${esc(report.fileName||'Imported data')}</small></div><div class="month-actions"><button type="button" class="text-button" data-open-month="${esc(report.period)}">View</button><button type="button" class="text-button danger" data-delete-month="${esc(report.period)}" aria-label="Delete ${esc(monthName(report.period))}" ${busy?'disabled':''}>Delete</button></div></div>`).join('')}</div>`:blankState('No saved reports','New reporting months will appear here.',false)}</section>
 <section class="panel section-card"><div class="section-heading"><div><h2>Backup &amp; recovery</h2><p>${days===null?'No backup on record':days===0?'Backed up today':`Last backup ${days} day${days===1?'':'s'} ago`}</p></div></div><div class="backup-actions"><button class="btn btn-secondary" id="export-backup" type="button" ${!saved.length||busy?'disabled':''}>Download backup</button><label class="btn btn-secondary native-picker">Restore backup<input id="backup-file" aria-label="Restore backup" type="file" accept=".json,application/json" ${busy?'disabled':''}></label></div><p class="subnote">Backups contain customer details.</p><a href="#/update" class="subtle-link repair-link">Update &amp; repair →</a></section></div>`;
}
function showDetails(period,id,extracted=false){const rows=extracted?currentExtraction()?.records??[]:allRecords();const r=rows.find(x=>x.period===period&&x.id===id);if(!r){alertToast('This complaint is no longer in your library.');return;}
 const previous=document.activeElement,detail=(label,value,full=false)=>`<div class="detail-item ${full?'full':''}"><span>${esc(label)}</span><p>${esc(value||'Not provided')}</p></div>`;
 modal.innerHTML=`<div class="modal-shade"><section class="detail-modal" role="dialog" aria-modal="true" aria-labelledby="detail-heading"><header class="detail-header"><div><h2 id="detail-heading">${esc(r.outlet)} · ${esc(r.orderNumber||'Order unlisted')}</h2><p>${esc(monthName(r.period))} · ${esc(prettyDate(r.orderDate))}</p></div><button type="button" class="close-modal" id="close-modal" aria-label="Close complaint details">×</button></header><div class="detail-content"><div class="detail-status">${statusTag(r)} <span class="info-chip">${esc(r.category||'Uncategorized')}</span></div><div class="detail-grid">
 ${detail('Reporting Area Coach',r.areaCoach)}${detail('Source Area Coach',r.sourceAreaCoach)}${detail('Outlet',r.outlet)}${detail('Source Outlet',r.sourceOutlet)}${detail('Source location',r.sourceSheet&&r.sourceRow?`${r.sourceSheet} · Row ${r.sourceRow}`:'')}${detail('Order Date',prettyDate(r.orderDate))}${detail('Order Number',r.orderNumber)}${detail('Customer Name',r.customerName)}${detail('Customer Contact Number',r.customerContact)}${detail('Complaint Lodged By',r.lodgedBy)}${detail('Reporting Month',monthName(r.period))}${detail('Service Channel',r.serviceChannel)}${detail('Complaint Channel',r.complaintChannel)}${detail('Complaint Type (original)',r.complaintType)}${detail('Complaint Type (normalized)',r.category)}${detail('Complaint Description',r.description,true)}${detail('Outlet Action / Comment',r.action,true)}${detail('Sales Centre Action / Comment',r.salesAction,true)}${detail('Original Sales Centre Closure Status',r.statusRaw)}${detail('Close Complaint? (Yes / No)',r.closedFlag)}${detail('Closure Directive By',r.closureDirective)}${detail('Resolution classification',r.status==='resolved'&&canonicalCoach(r.closureDirective)&&/^\s*(yes|y|true|1)\s*$/i.test(r.closedFlag)?'Resolved by approved manager directive and Yes':'Based on recorded closure fields',true)}${detail('Customer Feedback Status',r.customerFeedback)}${detail('Remarks',r.notes,true)}${detail('Product Details',r.product,true)}</div></div><footer class="detail-footer"><span class="detail-pdf-note">PDF contains customer details.</span><button class="btn btn-primary" type="button" id="download-complaint-pdf">Download PDF</button><button class="btn btn-secondary" type="button" id="close-detail-footer">Close</button></footer></section></div>`;
 document.body.classList.add('modal-open');$('close-modal').focus();const dismiss=()=>{modal.innerHTML='';document.body.classList.remove('modal-open');window.removeEventListener('keydown',keyHandler);previous?.focus?.({preventScroll:true});};
 const keyHandler=e=>{if(e.key==='Escape')dismiss();if(e.key==='Tab'){const nodes=[...modal.querySelectorAll('button:not([disabled])')];if(e.shiftKey&&document.activeElement===nodes[0]){e.preventDefault();nodes.at(-1)?.focus();}else if(!e.shiftKey&&document.activeElement===nodes.at(-1)){e.preventDefault();nodes[0].focus();}}};
 $('download-complaint-pdf').onclick=()=>{try{const blob=generateComplaintPdf({record:r});const safe=String(r.orderNumber||r.id||'record').replace(/[^a-z0-9_-]+/gi,'_').slice(0,50);download(`complaint-${r.period}-${safe}.pdf`,blob,'application/pdf');alertToast('Complaint PDF downloaded.');}catch(e){alertToast('Could not create the complaint PDF: '+(e?.message||'Unknown error'));}};
 $('close-modal').onclick=dismiss;$('close-detail-footer').onclick=dismiss;modal.querySelector('.modal-shade').onclick=e=>{if(e.target.classList.contains('modal-shade'))dismiss();};window.addEventListener('keydown',keyHandler);
}
function csvCell(value){let s=String(value??'');if(/^\s*[=+\-@]/.test(s))s="'"+s;return /[",\r\n]/.test(s)?'"'+s.replace(/"/g,'""')+'"':s;}
function download(name,data,type){const blob=data instanceof Blob?data:new Blob([data],{type}),url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=name;a.hidden=true;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),15000);}
function exportCsv(records){const cols=[['Reporting Month','period'],['Area Coach','areaCoach'],['Source Area Coach','sourceAreaCoach'],['Outlet','outlet'],['Source Outlet','sourceOutlet'],['Source Sheet','sourceSheet'],['Source Row','sourceRow'],['Order Date','orderDate'],['Source Order Date','sourceOrderDate'],['Order Number','orderNumber'],['Service Channel','serviceChannel'],['Complaint Channel','complaintChannel'],['Customer Name','customerName'],['Customer Contact Number','customerContact'],['Complaint Lodged By','lodgedBy'],['Complaint Type','complaintType'],['Normalized Category','category'],['Product Details','product'],['Complaint Description','description'],['Source Complaint Description','sourceDescription'],['Current Status','status'],['Source Closure Status','statusRaw'],['Close Complaint','closedFlag'],['Closure Directive By','closureDirective'],['Outlet Action','action'],['Sales Centre Comment','salesAction'],['Customer Feedback','customerFeedback'],['Remarks','notes']];const csv='\ufeff'+[cols.map(([l])=>csvCell(l)).join(','),...records.map(r=>cols.map(([,key])=>csvCell(r[key])).join(','))].join('\r\n');download(`complaints-${state.period}-${new Date().toISOString().slice(0,10)}.csv`,csv,'text/csv;charset=utf-8');}
// The header and every "Import Excel" CTA open a real native file picker.
// Keep a separate picker outside #main-content so rendering never removes it.
function clearImport() {
 Object.assign(state,{selectedFile:null,importPeriod:'',importedPeriod:'',preview:null,importError:'',progress:0,progressLabel:''});
}
function useComplaintFile(file) {
 if (!file) return;
 if (state.repairing || state.importing || state.saving) {
  alertToast('Finish the current operation before choosing another file.');
  return;
 }
 clearImport();
 const extension = String(file.name || '').toLowerCase().split('.').at(-1);
 if (!['xlsx','xlsm','csv'].includes(extension)) state.importError = 'Choose an .xlsx, .xlsm or .csv file.';
 else if (!file.size) state.importError = 'The selected file is empty. Choose another report.';
 else if (file.size > 512 * 1024 * 1024) state.importError = 'This file exceeds the 512 MB import limit. Choose a smaller report.';
 else {
  state.selectedFile = file;
  state.importPeriod = filenamePeriod(file.name);
 }
 navigate('#/library');
 if (state.importPeriod) importFile();
}
const validImportPeriod = period => /^20\d{2}-(0[1-9]|1[0-2])$/.test(period);
function importFile() {
 if (!state.selectedFile || !validImportPeriod(state.importPeriod) || state.importing || state.saving || state.dbLoading || state.dbError) return;
 const file = state.selectedFile, period = state.importPeriod;
 Object.assign(state,{importing:true,preview:null,importError:'',progress:0,progressLabel:'Reading workbook'});
 render();
 let worker;
 try {
  worker = new Worker('./workbook-2.11.0.js');
 } catch {
  state.importing = false;
  state.importError = 'The workbook reader could not start. Refresh the app and try again.';
  render();
  return;
 }
 let timer;
 function stop() {
  clearTimeout(timer);
  state.importing = false;
  worker.terminate();
 }
 function fail(message) {
  stop();
  state.importError = message;
  render();
 }
 function watchdog() {
  clearTimeout(timer);
  timer = setTimeout(() => fail('The workbook reader stopped responding. Try importing the report again.'), 300000);
 }
 watchdog();
 worker.onmessage = ({data}) => {
  if (data.type === 'progress') {
   watchdog();
   state.progress = data.percent;
   state.progressLabel = data.label;
   const progress = $('excel-progress');
   if (progress) {
    progress.value = state.progress;
    progress.labels[0].textContent = state.progressLabel;
    progress.nextElementSibling.textContent = `${state.progress}% complete`;
   }
  } else if (data.type === 'complete') {
   stop();
   state.preview = {...data.result,fileName:file.name};
   if (state.preview.records.length && !state.snapshots.some(snapshot => snapshot.period === period)) void saveReview();
   else render();
  } else if (data.type === 'error') {
   fail(data.message || 'The report could not be read.');
  }
 };
 worker.onmessageerror = () => fail('The workbook reader returned unreadable data. Choose the report again.');
 worker.onerror = event => {
  event.preventDefault();
  fail('The workbook reader stopped unexpectedly. Refresh the app and try again.');
 };
 try {
  worker.postMessage({file, period});
 } catch {
  fail('The workbook reader could not open the selected file. Choose the report again.');
 }
}
async function saveReview() {
 const report = state.preview;
 if (!report?.records.length || state.saving || state.importing || state.dbLoading || state.dbError) return;
 const previous = state.snapshots.find(snapshot => snapshot.period === report.period);
 const snapshot = {period:report.period,records:report.records,fileName:report.fileName,savedAt:new Date().toISOString(),stats:report.stats,version:2,importerVersion:VERSION};
 state.saving = true;
 render();
 try {
  if (!await saveSnapshot(snapshot, previous)) {
   state.snapshots = await listSnapshots();
   alertToast('The saved month changed in another tab. Review the import before saving again.');
   return;
  }
  state.snapshots = [...state.snapshots.filter(saved => saved.period !== report.period), snapshot];
  clearImport();
  state.importedPeriod = report.period;
  resetFilters(report.period);
  alertToast(`${monthName(report.period)} saved.`);
 } catch (error) {
  alertToast(error.message || 'The report could not be saved. Try again.');
 } finally {
  state.saving = false;
  render();
 }
}
async function deleteMonth(period){if(state.saving||state.importing||state.dbLoading||state.dbError||state.repairing)return alertToast('Finish the current operation first.');if(!confirm(`Permanently remove ${monthName(period)} from this device? This cannot be undone without a backup.`))return;state.saving=true;render();try{await removeSnapshot(period);state.snapshots=await listSnapshots();if(state.importedPeriod===period)state.importedPeriod='';if(state.period===period)state.period='latest';render();alertToast('The month was removed.');}catch(e){alertToast(e.message||'Cannot delete the month.');}finally{state.saving=false;render();}}
async function backup(){const payload={app:'Customer Complaints Hub',schemaVersion:2,exportedAt:new Date().toISOString(),snapshots:orderedSnapshots()};download(`complaints-hub-backup-${new Date().toISOString().slice(0,10)}.json`,JSON.stringify(payload),'application/json');savePref('ph-last-backup',new Date().toISOString());render();alertToast('Backup download started. Verify the file was saved securely.');}
async function restore(file){if(!file)return;if(state.saving||state.importing||state.dbLoading||state.dbError||state.repairing)return alertToast('Finish the current operation first.');state.saving=true;render();try{if(file.size>60*1024*1024)throw Error('Backup exceeds the 60 MB safety limit.');const parsed=JSON.parse(await file.text());if(parsed.app!=='Customer Complaints Hub'||![1,2].includes(parsed.schemaVersion)||!Array.isArray(parsed.snapshots))throw Error('This is not a valid complaints backup.');
 // Backups from earlier versions without coach evidence are not silently accepted.
 const excluded=[];const snaps=parsed.snapshots.map(s=>{if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(s.period)||!Array.isArray(s.records))throw Error('The backup has invalid month data.');
  const records=s.records.map(r=>{const outlet=canonicalOutlet(r.outlet);const coach=coachForOutletAtPeriod(outlet,s.period);return {...r,outlet,cluster:coach,sourceAreaCoach:r.sourceAreaCoach??r.areaCoach,areaCoach:coach};}).filter(r=>{const valid=verifiedRecordScope(r)&&['pending','resolved'].includes(r.status);if(!valid)excluded.push(`${s.period} / ${r.outlet||'Unknown'}`);return valid;});return {...s,records,version:2};});
 if(excluded.length)throw Error(`${excluded.length} backup records contain unapproved or unrecognizable outlets or invalid status fields. Reimport these from the source workbook.`);
 
 if(new Set(snaps.map(s=>s.period)).size!==snaps.length)throw Error('The backup contains duplicate reporting months. Restore a valid backup instead.');
 const overrides=snaps.filter(s=>state.snapshots.some(old=>old.period===s.period)).length;
 if(!confirm(`Restore ${snaps.length} reporting months? ${overrides} existing month(s) will be overwritten. Back up your current data first.`))return;
 await saveBatch(snaps);state.snapshots=await listSnapshots();clearImport();resetFilters();render();alertToast('Backup restored successfully.');}catch(e){alertToast(e.message||'Could not restore this backup.');}finally{state.saving=false;render();}}
function makePdf(){const rows=visibleRecords();if(!rows.length)return alertToast('No matching complaints to include in this PDF.');try{const label=state.period==='all'?'All saved months':monthName(selectedPeriod());const filters=[`Status: ${state.status==='all'?'All':state.status}`,`Service: ${state.serviceChannel==='all'?'All':state.serviceChannel}`,`Complaint channel: ${state.complaintChannel==='all'?'All':state.complaintChannel}`];if(state.search)filters.push(`Search filter applied (${state.searchField})`);const args={rows,monthly:monthMetrics(true),periodLabel:label,scopeLabel:scopeName(),includeContact:state.includeContacts,filterText:filters.join('  |  ')};const blob=state.reportType==='summary'?generateSummaryPdf(args):generateDetailedPdf(args);download(`complaints-${state.reportType}-${state.period}-${new Date().toISOString().slice(0,10)}.pdf`,blob,'application/pdf');alertToast('PDF created. Use your PDF viewer to print it.');}catch(e){alertToast('Could not generate the PDF: '+e.message);}}
function resetFilters(period='latest') {
 Object.assign(state,{mode:'cluster',scope:'both',period,serviceChannel:'all',complaintChannel:'all',channelsOpen:false,status:'all',search:'',searchField:'all',page:1});
 savePref('ph-scope-mode',state.mode);
 savePref('ph-scope',state.scope);
}
function bind(){
 main.querySelectorAll('[data-scope]').forEach(input=>input.onchange=()=>{
  const [mode, scope] = input.value.split(':');
  state.mode = mode === 'outlet' ? 'outlet' : 'cluster';
  state.scope = scope || 'both';
  state.page = 1;
  savePref('ph-scope-mode',state.mode);
  savePref('ph-scope',state.scope);
  render();
 });
 $('channel-filters')?.addEventListener('toggle',event=>{if(event.currentTarget.isConnected)state.channelsOpen=event.currentTarget.open;});
 main.querySelectorAll('[data-period]').forEach(x=>x.onchange=()=>{state.period=x.value;state.page=1;render();});
 main.querySelectorAll('[data-channel]').forEach(x=>x.onchange=()=>{state[x.dataset.channel]=x.value;state.page=1;render();});
 main.querySelectorAll('[data-status]').forEach(x=>x.onclick=()=>{state.status=x.dataset.status;state.page=1;render();});
 main.querySelectorAll('[data-status-select]').forEach(x=>x.onchange=()=>{state.status=x.value;render();});
 $('clear-report-search')?.addEventListener('click',()=>{state.search='';render();});
 main.querySelectorAll('[data-detail]').forEach(x=>x.onclick=()=>{const [period,id]=x.dataset.detail.split('|');showDetails(period,id,x.hasAttribute('data-extracted'));});
 main.querySelectorAll('[data-page]').forEach(x=>x.onclick=()=>{state.page=Math.max(1,state.page+Number(x.dataset.page));render();});
 main.querySelectorAll('[data-open-month]').forEach(x=>x.onclick=()=>{resetFilters(x.dataset.openMonth);navigate('#/complaints');});
 main.querySelectorAll('[data-delete-month]').forEach(x=>x.onclick=()=>deleteMonth(x.dataset.deleteMonth));
 $('clear-filters')?.addEventListener('click',()=>{resetFilters();render();});
 $('search-field')?.addEventListener('change',e=>{state.searchField=e.target.value;state.search='';state.page=1;render();$('search-complaints')?.focus();});
 const search=$('search-complaints');if(search){const update=()=>{state.search=search.value;state.page=1;const pos=search.type==='date'?null:search.selectionStart;render();const fresh=$('search-complaints');fresh?.focus({preventScroll:true});if(pos!==null)try{fresh.setSelectionRange(pos,pos);}catch{}};search.addEventListener(search.type==='date'?'change':'input',update);}
 $('clear-search')?.addEventListener('click',()=>{state.search='';state.page=1;render();$('search-complaints')?.focus();});
 $('export-csv')?.addEventListener('click',()=>exportCsv(visibleRecords()));
 document.querySelectorAll('input[name="report"]').forEach(x=>x.onchange=()=>{state.reportType=x.value;render();});
 $('include-contacts')?.addEventListener('change',e=>{state.includeContacts=e.target.checked;});
 $('download-pdf')?.addEventListener('click',makePdf);
 $('repair-in-app')?.addEventListener('click',repairInApp);
 $('import-period-form')?.addEventListener('submit',event=>{
  event.preventDefault();
  const input = $('upload-period');
  if (!validImportPeriod(input.value)) {
   input.setCustomValidity('Enter a month between 2000 and 2099 in YYYY-MM format.');
   input.reportValidity();
   return;
  }
  state.importPeriod = input.value;
  importFile();
 });
 $('upload-period')?.addEventListener('input',event=>event.currentTarget.setCustomValidity(''));
 const drop=$('dropzone');if(drop){drop.addEventListener('dragover',e=>{e.preventDefault();if(!state.importing&&!state.saving)drop.classList.add('dragging');});drop.addEventListener('dragleave',()=>drop.classList.remove('dragging'));drop.addEventListener('drop',e=>{e.preventDefault();e.stopPropagation();drop.classList.remove('dragging');useComplaintFile(e.dataTransfer?.files?.[0]);});}
 $('save-preview')?.addEventListener('click',saveReview);
 $('clear-selected-file')?.addEventListener('click',()=>{if(!state.importing&&!state.saving){clearImport();render();}});
 $('export-backup')?.addEventListener('click',backup);
 $('backup-file')?.addEventListener('change',e=>{const f=e.target.files?.[0];e.target.value='';restore(f);});
}
function updatePage(){const local=['localhost','127.0.0.1'].includes(location.hostname);const blocked=state.importing||state.saving||!!state.selectedFile||!!state.preview;
 return `${header('update','<a href="#/library" class="btn btn-secondary">← Data library</a>')}<section class="panel section-card update-card"><div class="section-heading"><div><h2>Application version ${VERSION}</h2></div><span class="info-chip">${local?'Local launcher':'Web application'}</span></div><p>${local?'To install a newer version, close the current launcher and open the newer Windows executable. Keep using the same browser and local address.':'Publish the new application files before refreshing the app.'}</p><p>Refresh or repair the application files without deleting your saved complaint history.</p>${blocked?'<p class="alert notice">Finish or discard the selected import before repairing the app.</p>':''}<div class="backup-actions"><button type="button" class="btn btn-primary" id="repair-in-app" ${blocked||state.repairing?'disabled':''}>${state.repairing?'Checking application…':'Refresh / repair app'}</button><a class="btn btn-secondary" href="#/overview">Return to overview</a></div><p class="update-status" id="in-app-repair-status" role="status">${esc(state.repairStatus||'Ready to check the application files.')}</p></section>`;
}
async function repairInApp(){
 if(state.importing||state.saving||state.selectedFile||state.preview||state.repairing)return;
 state.repairing=true;state.repairStatus='Checking application files…';render();
 try{
  const root=new URL('./',location.href),stamp=Date.now();
  const res=await fetch(new URL('index.html?repair='+stamp,root),{cache:'no-store'});if(!res.ok)throw Error('Application files are unavailable. Start the local launcher or reconnect, then retry.');
  const html=await res.text(),version=html.match(/VERSION (\d+\.\d+\.\d+)/)?.[1];if(!version)throw Error('The available application version could not be verified.');
  for(const path of [`startup-${version}.js`,`hub-${version}.js`,`workbook-${version}.js`,`styles-${version}.css`]){const asset=await fetch(new URL(path+'?repair='+stamp,root),{cache:'no-store'});if(!asset.ok||/text\/html/i.test(asset.headers.get('content-type')||''))throw Error('A required application file is missing. Please check the launcher or published files.');}
  if('serviceWorker' in navigator){for(const reg of await navigator.serviceWorker.getRegistrations())if(reg.scope===root.href)await reg.unregister();}
  if('caches' in window){for(const key of await caches.keys())if(/^ph-complaints-v2\.\d+\.\d+$/.test(key)){const cache=await caches.open(key);for(const req of await cache.keys())if(req.url.startsWith(root.href))await cache.delete(req);}}
  state.repairStatus='Application verified. Returning to overview…';render();location.replace(new URL('index.html?refresh='+stamp+'#/overview',root));
 }catch(e){state.repairStatus=e.message||'Unable to refresh the application. Please try again.';state.repairing=false;render();}
}
function renderPage(){const page=(location.hash||'#/overview').split('/')[1]||'overview';state.route=Object.prototype.hasOwnProperty.call(PAGES,page)?page:'overview';if(state.mode==='cluster'&&!['both','morris','tharanga'].includes(state.scope))state.scope='both';if(state.mode==='outlet'&&!['all',...OUTLETS].includes(state.scope))state.scope='all';
 document.title=`${PAGES[state.route][0]} · Customer Complaints Hub`;$('page-crumb').textContent=PAGES[state.route][0];document.querySelectorAll('[data-nav]').forEach(x=>{const active=x.dataset.nav===state.route||(state.route==='update'&&x.dataset.nav==='library');x.classList.toggle('active',active);if(active)x.setAttribute('aria-current','page');else x.removeAttribute('aria-current');});
 $('global-excel-file').disabled=state.importing||state.saving||state.repairing;
 main.innerHTML=(state.dbError?`<div class="alert error" role="alert"><strong>Saved data is unavailable.</strong> ${esc(state.dbError)} The figures below cannot be used until storage is loaded. <button type="button" class="text-button" id="retry-storage">Retry loading data</button></div>`:state.dbLoading?'<div class="alert notice" role="status">Loading saved complaint history…</div>':'')+({overview,complaints,trends,reports,library,update: updatePage})[state.route]();
 main.querySelectorAll('[data-width]').forEach(x=>{x.style.width=Math.min(100,Math.max(0,Number(x.dataset.width)||0))+'%';});
 main.querySelectorAll('[data-height]').forEach(x=>{x.style.height=Math.min(180,Math.max(3,Number(x.dataset.height)||3))+'px';});
 main.querySelectorAll('[data-chart-percent]').forEach(x=>{x.style.height=Math.min(100,Math.max(0,Number(x.dataset.chartPercent)||0))+'%';});
 const latest=latestPeriod(),pending=allRecords().filter(x=>x.status==='pending'&&x.period===latest).length;$('side-pending').textContent=pending?num(pending):'';bind();
 $('retry-storage')?.addEventListener('click',loadData);
}
function render(){try{renderPage();}catch(e){savePref('ph-last-error',new Date().toISOString()+' render: '+String(e.message||e).slice(0,400));main.innerHTML=`<section class="panel section-card" role="alert"><h1>${esc(PAGES[state.route]?.[0]||'Dashboard')}</h1><p>This section could not open. Your saved reports have not been deleted.</p><p>${esc(e.message||'Unexpected error')}</p><button type="button" id="retry-render" class="btn btn-secondary">Try again</button> <a href="#/library" class="text-button">Data library</a> <a href="#/update" class="text-button">Repair app</a></section>`;$('retry-render')?.addEventListener('click',render);console.error(e);}}
function workerInstall() {
 if (!('serviceWorker' in navigator) || !window.isSecureContext) return;
 const service = navigator.serviceWorker;
 let controller = service.controller;
 const busy = () => state.importing || state.saving || state.preview || state.selectedFile || state.repairing;
 service.register('./sw.js',{scope:'./',updateViaCache:'none'}).then(registration => {
  function promptUpdate() {
   $('update-banner').classList.remove('hidden');
   $('update-now').onclick = () => {
    if (busy()) {
     alertToast('Finish the import or clear the selected file before updating.');
     return;
    }
    if (registration.waiting) registration.waiting.postMessage({type:'SKIP_WAITING'});
    else location.reload();
   };
  }
  if (registration.waiting) promptUpdate();
  registration.addEventListener('updatefound',() => {
   const installing = registration.installing;
   installing?.addEventListener('statechange',() => {
    if (installing.state === 'installed' && controller) promptUpdate();
   });
  });
  service.addEventListener('controllerchange',() => {
   const prior = controller;
   controller = service.controller;
   // Taking control for the first time must not interrupt a launch or upload.
   if (!prior || prior === controller || !controller) return;
   if (busy()) promptUpdate();
   else location.reload();
  });
 }).catch(()=>{});
}
function navigate(hash){if(state.repairing){alertToast('Finish the app refresh first.');return;}if(location.hash!==hash)location.hash=hash;render();window.scrollTo(0,0);}
document.addEventListener('click',e=>{const a=e.target.closest?.('a[href^="#/"]');if(!a||e.defaultPrevented||e.button!==0||e.ctrlKey||e.metaKey||e.shiftKey||e.altKey)return;e.preventDefault();navigate(a.getAttribute('href'));});
window.addEventListener('hashchange',()=>{const route=(location.hash||'#/overview').split('/')[1]||'overview';if(route!==state.route){render();window.scrollTo(0,0);}});


for(const type of ['error','unhandledrejection'])window.addEventListener(type,e=>savePref('ph-last-error',`${new Date().toISOString()} ${type}: ${String(e.message||e.reason).slice(0,400)}`));
async function loadData(){state.dbLoading=true;state.dbError='';render();try{state.snapshots=await listSnapshots();requestDurableStorage();}catch(e){state.dbError=`Local storage is unavailable: ${e.message}. Open this app in a normal browser tab and check device storage.`;}finally{state.dbLoading=false;render();if(state.selectedFile&&state.importPeriod&&!state.dbError&&!state.preview)importFile();}}
async function start(){
 document.addEventListener('hub-file-selected',e=>useComplaintFile(e.detail));
 window.hubReady=true;
 const queued=window.hubPendingFile;window.hubPendingFile=null;
 render();if(queued)useComplaintFile(queued);
 workerInstall();
 // Prevent dropping a file outside the drop zone from replacing this app page.
 window.addEventListener('dragover',e=>{if(Array.from(e.dataTransfer?.types||[]).includes('Files'))e.preventDefault();});
 window.addEventListener('drop',e=>{if(!Array.from(e.dataTransfer?.types||[]).includes('Files'))return;e.preventDefault();if(state.importing){alertToast('Finish the current import first.');return;}useComplaintFile(e.dataTransfer?.files?.[0]);});
 await loadData();}
start().catch(e=>{window.hubReady=false;const msg=$('startup-message');if(msg)msg.textContent='The application could not start. Open Update / repair app below.';else{main.innerHTML='<section class="panel section-card" role="alert"><h1>Dashboard could not start</h1><p>Your saved data has not been deleted.</p><a class="btn btn-primary" href="./update.html">Update / repair app</a></section>';}console.error(e);});
