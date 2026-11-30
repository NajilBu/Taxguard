const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const forms=[
  {id:'1701-Q',name:'Quarterly income tax · Individuals',periods:['Q1','Q2','Q3'],dates:['05-15','08-15','11-15'],frequency:'Quarterly'},
  {id:'1702-Q',name:'Quarterly income tax · Corporations',periods:['Q1','Q2','Q3'],dates:['05-30','08-29','11-29'],frequency:'Quarterly'},
  {id:'2550-Q',name:'Quarterly value-added tax',periods:['Q1','Q2','Q3','Q4'],dates:['04-25','07-25','10-25','01-25'],frequency:'Quarterly'},
  {id:'2551-Q',name:'Quarterly percentage tax',periods:['Q1','Q2','Q3','Q4'],dates:['04-25','07-25','10-25','01-25'],frequency:'Quarterly'},
  {id:'1601-C',name:'Monthly withholding · Compensation',periods:['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'],dates:[],frequency:'Monthly'},
  {id:'0619-E',name:'Monthly creditable withholding · Expanded',periods:['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'],dates:[],frequency:'Monthly'},
  {id:'1601-EQ',name:'Quarterly creditable withholding · Expanded',periods:['Q1','Q2','Q3','Q4'],dates:['04-30','07-31','10-31','01-31'],frequency:'Quarterly'},
  {id:'1601-FQ',name:'Quarterly final withholding tax return',periods:['Q1','Q2','Q3','Q4'],dates:['04-30','07-31','10-31','01-31'],frequency:'Quarterly'},
  {id:'0605',name:'Payment form / Annual registration',periods:['Annual'],dates:['01-31'],frequency:'Annual'},
  {id:'1701',name:'Annual income tax · Individuals',periods:['Annual'],dates:['04-15'],frequency:'Annual'},
  {id:'1702',name:'Annual income tax · Corporations',periods:['Annual'],dates:['04-15'],frequency:'Annual'},
  {id:'1604-C',name:'Annual withholding info return · Compensation',periods:['Annual'],dates:['01-31'],frequency:'Annual'},
  {id:'1604-E',name:'Annual withholding info return · Expanded',periods:['Annual'],dates:['03-01'],frequency:'Annual'},
  {id:'1701A',name:'Annual income tax · Pure business / OSD or 8%',periods:['Annual'],dates:['04-15'],frequency:'Annual'},
  {id:'1702-RT',name:'Annual income tax · Regular-rate corporations',periods:['Annual'],dates:['04-15'],frequency:'Annual'}
];
const database=window.taxguardDB;
const databaseSnapshot=null;
let customClientFields=[];
try{customClientFields=!database?JSON.parse(localStorage.getItem('taxguard-client-fields')||'[]'):[];}catch{}
let calendarRules=[];
try{calendarRules=!database?JSON.parse(localStorage.getItem('taxguard-calendar-rules')||'[]'):[];}catch{}
let databaseRevision=databaseSnapshot?.revision;
if(databaseSnapshot)forms.splice(0,forms.length,...databaseSnapshot.forms);
const initial=[{id:1,name:'Dela Cruz Trading',tin:'000-000-001-000',type:'Sole proprietorship',status:'Active',tax:'VAT',start:'2021-01-01',forms:['1701-Q','2550-Q','1701']},{id:2,name:'Marcedonio Photography',tin:'000-000-002-000',type:'Sole proprietorship',status:'Active',tax:'NVAT',start:'2022-01-01',forms:['1701-Q','2551-Q','1701']},{id:3,name:'Santos Retail Corporation',tin:'000-000-003-000',type:'Corporation',status:'Active',tax:'VAT',start:'2023-01-01',forms:['2550-Q','1601-C','1702']},{id:4,name:'Abundant Enterprises Co.',tin:'000-000-004-000',type:'Partnership',status:'Active',tax:'VAT',start:'2023-03-08',forms:['2550-Q','1702']},{id:5,name:'Acuña, Jennifer Delgado',tin:'000-000-005-000',type:'Sole proprietorship',status:'For closure',tax:'VAT',start:'2023-09-29',forms:['1701-Q','2550-Q','1601-C','1701']},{id:6,name:'Adamos, Robert Bryan Ramos',tin:'000-000-006-000',type:'Sole proprietorship',status:'Active',tax:'NVAT',start:'2020-03-09',forms:['1701-Q','2551-Q','1701']}];
let state;try{if(!database)state=JSON.parse(localStorage.getItem('taxguard-workspace-v1'))}catch{}if(databaseSnapshot)state={clients:databaseSnapshot.clients,filings:databaseSnapshot.filings,assignments:databaseSnapshot.assignments||[],taskUsers:databaseSnapshot.taskUsers||[]};if(!state)state={clients:database?[]:initial,filings:{},assignments:[],taskUsers:[]};state.assignments=state.assignments||[];state.taskUsers=state.taskUsers||[];let page='dashboard',year=new Date().getFullYear(),query='',filter='unfiled',periodFilter='all',assignmentFilter='all',priorityFilter='all';let clientTaxFilter='all',clientBusinessFilter='all',clientSort='az';let archiveClientFilter='all',archiveYearFilter='all',archiveQuery='';let trackerPage=1;const pageSize=10;let today=localDate();
function baseDue(f,p,y){if(f.overrides?.[y]?.[p])return f.overrides[y][p];let i=f.periods.indexOf(p);if(/^\d{4}-\d{2}-\d{2}$/.test(f.dates[i]||''))return f.dates[i];if(f.frequency==='Monthly'||f.id==='1601-C'||f.id==='0619-E')return `${i===11?y+1:y}-${String(i===11?1:i+2).padStart(2,'0')}-${i===11?'15':'10'}`;return `${p==='Annual'||p==='Q4'?y+1:y}-${f.dates[i]}`}
function due(f,p,y){
  const scheduled=baseDue(f,p,y);
  if(f.overrides?.[y]?.[p])return scheduled;
  const extension=calendarRules.filter(rule=>rule.rule_type==='extension'&&rule.form_code===f.id&&rule.tax_year===y&&rule.period===p).at(-1);
  let value=extension?.adjusted_due||scheduled;
  const holidays=new Set(calendarRules.filter(rule=>rule.rule_type==='holiday').map(rule=>rule.rule_date));
  for(let i=0;i<14;i++){
    const date=new Date(value+'T00:00:00Z'),day=date.getUTCDay();
    if(day!==0&&day!==6&&!holidays.has(value))return value;
    date.setUTCDate(date.getUTCDate()+1);value=date.toISOString().slice(0,10);
  }
  return value;
}
function key(c,f,p){return `${c.id}:${year}:${f.id}:${p}`}
function filingPeriodLabel(f,p,y){
  if(p==='Annual')return `Tax year ${y}`;
  if(/^Q[1-4]$/.test(p))return `${p} ${y}`;
  if(f.frequency==='Monthly'||['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'].includes(p)){
    const month=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'].indexOf(p);
    if(month>=0)return `${new Date(Date.UTC(y,month,1)).toLocaleDateString('en-US',{month:'long',year:'numeric',timeZone:'UTC'})}`;
  }
  return `${p} ${y}`;
}
function clientForYear(c,y=year){
  const result=TaxGuardAllocation.forYear(c,y);
  if(!result.inheritedFrom)return result;
  const formsSet=new Set(result.forms),periods=JSON.parse(JSON.stringify(result.periods||{}));
  for(const key of Object.keys(state.filings)){
    const [id,fy,code,period]=key.split(':');
    if(Number(id)!==c.id||Number(fy)!==y)continue;
    formsSet.add(code);
    if(periods[code]&&!periods[code].includes(period))periods[code].push(period);
  }
  return {...result,forms:[...formsSet],periods};
}
function ensureAutomaticYear(){
  if(!document.body.classList.contains('logged-in'))return;
  const previous=state;
  let changed=false;
  const clients=state.clients.map(c=>{
    if(c.status==='Pulled out')return c;
    if(c.yearProfiles?.[year])return c;
    const inherited=clientForYear(c);
    if(!inherited.inheritedFrom)return c;
    const profile={};
    for(const field of ['type','tax','forms','periods','calendar','income','percentage','compensation','expanded','inheritedFrom','reviewReason'])if(inherited[field]!==undefined)profile[field]=inherited[field];
    changed=true;return {...c,yearProfiles:{...c.yearProfiles,[year]:profile}};
  });
  if(!changed)return;
  state={...state,clients};
  try{save();}catch{if(!database)state=previous;}
}
function servicePeriodApplies(client,periodEnd,filing){
  if(filing)return true;
  const history=client.serviceHistory?.length?client.serviceHistory:client.pulledOutAt?[{end:client.pulledOutAt,restart:null}]:[];
  return !history.some(interval=>periodEnd>interval.end&&(!interval.restart||periodEnd<interval.restart));
}
function obligationsForYear(y){return state.clients.map(c=>clientForYear(c,y)).flatMap(c=>forms.filter(f=>c.forms.includes(f.id)).flatMap(f=>f.periods.filter(p=>!c.periods?.[f.id]||c.periods[f.id].includes(p)).map(p=>{let i=f.periods.indexOf(p),end=p==='Annual'?`${y}-12-31`:p.startsWith('Q')?`${y}-${String((i+1)*3).padStart(2,'0')}-31`:`${y}-${String(i+1).padStart(2,'0')}-31`;const filingKey=`${c.id}:${y}:${f.id}:${p}`;return {c,f,p,end,due:due(f,p,y),key:filingKey,filing:state.filings[filingKey]}}).filter(o=>o.end>=c.start&&servicePeriodApplies(c,o.end,o.filing))))}
function obligations(){return obligationsForYear(year)}
function clientFiveYearSummary(id,endingYear){
  const client=state.clients.find(c=>c.id===id);
  const startYear=Number(String(client?.start||'').slice(0,4));
  const firstYear=Number.isInteger(startYear)&&startYear>0?Math.max(endingYear-4,startYear):endingYear-4;
  return Array.from({length:Math.max(0,endingYear-firstYear+1)},(_,i)=>firstYear+i).map(taxYear=>{
    const items=obligationsForYear(taxYear).filter(o=>o.c.id===id);
    return {year:taxYear,total:items.length,filed:items.filter(o=>o.filing).length,status:complianceStatus(items)};
  });
}
if(!database&&!localStorage.getItem('taxguard-workspace-v1')){for(const y of [2024,2025,2026]){year=y;obligations().forEach((o,i)=>{if((y<2026||o.due<'2026-09-01')&&i%5!==0)state.filings[o.key]={date:o.due,reference:`TG-${y}-${String(i+1).padStart(4,'0')}`,remarks:'Sample submission'};})}year=new Date().getFullYear();save()}
function closeModal(m,afterClose){if(!m)return;if(window.closeWorkspaceDialog)return window.closeWorkspaceDialog(m,afterClose);try{m.close();}finally{if(afterClose)afterClose();}}
function restoreDatabase(){const saved=database.load();databaseRevision=saved.revision;state={clients:saved.clients,filings:saved.filings,assignments:saved.assignments||[],taskUsers:saved.taskUsers||[]};forms.splice(0,forms.length,...saved.forms);}
function loadAuthenticatedWorkspace(){if(!database)return;restoreDatabase();customClientFields=database.getClientFields?.()||[];calendarRules=database.getCalendarRules?.()||[];}
function save(){try{if(database)databaseRevision=database.save(state,databaseRevision);else localStorage.setItem('taxguard-workspace-v1',JSON.stringify(state));}catch(error){if(database)restoreDatabase();notify('Not saved: '+error.message);throw error;}}
function saveForms(){try{if(database)databaseRevision=database.saveForms(forms,databaseRevision);else localStorage.setItem('taxguard-custom-forms',JSON.stringify(forms));}catch(error){if(database)restoreDatabase();notify('Not saved: '+error.message);throw error;}}
function notify(t){let e=document.querySelector('#toast');if(!e)return;const isError=/error|fail|cannot|invalid|already exists|not saved/i.test(t),isWarning=/warning|alert|require|must/i.test(t),icon=isError?'⚠️':isWarning?'⚡':'✓';e.innerHTML=`<span class="toast-icon">${icon}</span><span class="toast-text">${esc(t)}</span>`;e.className=isError?'toast-error':isWarning?'toast-warning':'toast-success';if(e._toastTimeout)clearTimeout(e._toastTimeout);if(e._hideTimeout)clearTimeout(e._hideTimeout);const supportsPopover=typeof e.showPopover==='function';if(supportsPopover){try{if(e.matches(':popover-open'))e.hidePopover();}catch(err){}try{e.showPopover();}catch(err){e.style.display='flex';}}else{e.style.display='flex';}requestAnimationFrame(()=>{e.classList.add('toast-visible');});e._toastTimeout=setTimeout(()=>{e.classList.remove('toast-visible');e._hideTimeout=setTimeout(()=>{if(supportsPopover){try{e.hidePopover();}catch(err){}}e.style.display='none';},220);},3200);}
const modalEl=document.querySelector('#modal');if(modalEl){const origShowModal=modalEl.showModal.bind(modalEl);modalEl.showModal=function(){origShowModal();const toast=document.querySelector('#toast');if(toast&&typeof toast.showPopover==='function'&&toast.classList.contains('toast-visible')){try{toast.hidePopover();toast.showPopover();}catch(e){}}};}
const badge=s=>`<span class="badge ${s.toLowerCase().replaceAll(' ','-')}">${esc(s)}</span>`;const clientCell=c=>`<div class="client-cell"><span class="client-icon">${esc(c.name.split(' ').slice(0,2).map(x=>x[0]).join(''))}</span><div><strong>${esc(c.name)}</strong><small>${esc(c.type)}</small></div></div>`;
function yearSelect(){return `<input type="number" aria-label="Tax year" title="Tax year" id="year" min="1000" max="9998" step="1" value="${year}" style="width:110px">`}
function currentUserRole(){try{return JSON.parse(sessionStorage.getItem('taxguard_auth')||'{}').role||''}catch{return ''}}
function currentUsername(){try{return JSON.parse(sessionStorage.getItem('taxguard_auth')||'{}').username||''}catch{return ''}}
function isAdministrator(){return currentUserRole()==='Admin'}
function assignmentFor(key){return state.assignments.find(item=>item.obligationKey===key)}
function priorityBadge(value){return `<span class="task-priority priority-${String(value||'Normal').toLowerCase()}">${esc(value||'Normal')}</span>`}
function heading(title,desc,action=''){const deadlineButton=title==='Deadline reference'&&isAdministrator()?'<button class="btn primary" id="add-deadline">＋ Add deadline</button>':'';return `<div class="page-title"><div><div class="eyebrow">YOUR COMPLIANCE WORKSPACE</div><h1>${title}</h1><p>${desc}</p></div><div class="controls">${yearSelect()}${action}${deadlineButton}</div></div>`}

function updateDashboardClock() {
  const clock=document.querySelector('.dashboard-clock');
  if(!clock)return;
  const now=new Date(),date=clock.querySelector('.dashboard-clock-date'),time=clock.querySelector('time');
  // Update text nodes in place so the card animation observer is not retriggered.
  date.textContent=now.toLocaleDateString('en-US',{weekday:'short',month:'short',day:'numeric',year:'numeric'});
  time.textContent=now.toLocaleTimeString('en-US',{hour:'2-digit',minute:'2-digit',second:'2-digit',hour12:true});
  time.dateTime=now.toISOString();
}
setInterval(updateDashboardClock,1000);
window.addEventListener('focus',updateDashboardClock);
document.addEventListener('visibilitychange',()=>{if(!document.hidden)updateDashboardClock();});
updateDashboardClock();
function complianceStatus(obs){
  if(!obs.length)return 'N/A';
  const unfiled=obs.filter(o=>!o.filing);
  if(!unfiled.length)return 'Complete';
  return unfiled.some(o=>o.due<today)?'Incomplete':'Pending';
}
function status(c,obs){return complianceStatus(obs.filter(o=>o.c.id===c.id));}
function filteredClientRows(clients,search,taxType,businessType,sortOrder){
  const term=search.trim().toLocaleLowerCase();
  return clients.filter(c=>(c.name+' '+c.tin+' '+(c.email||'')).toLocaleLowerCase().includes(term)
    &&(taxType==='all'||c.tax===taxType)
    &&(businessType==='all'||c.type===businessType))
    .sort((a,b)=>(sortOrder==='za'?-1:1)*a.name.localeCompare(b.name,undefined,{sensitivity:'base'})||a.tin.localeCompare(b.tin));
}
function filingStatus(o){return complianceStatus([o]);}
function deadlineRiskBuckets(items,asOf=today){
  const start=Date.parse(asOf+'T00:00:00Z');
  const groups={overdue:[],today:[],within3:[],within7:[]};
  for(const item of items){
    if(item.filing)continue;
    const days=Math.round((Date.parse(item.due+'T00:00:00Z')-start)/86400000);
    if(days<0)groups.overdue.push(item);
    else if(days===0)groups.today.push(item);
    else if(days<=3)groups.within3.push(item);
    else if(days<=7)groups.within7.push(item);
  }
  return groups;
}
let selectedRiskGroup=null;
let focusedObligationKey=null;
function riskRadar(items){
  const groups=deadlineRiskBuckets(items);
  const cards=[['Overdue','overdue'],['Due today','today'],['Due within 3 days','within3'],['Due within 7 days','within7']];
  const selected=selectedRiskGroup&&groups[selectedRiskGroup]?selectedRiskGroup:cards.find(([,key])=>groups[key].length)?.[1]||'overdue';
  const rows=groups[selected].slice().sort((a,b)=>a.due.localeCompare(b.due)||a.c.name.localeCompare(b.c.name));
  const selectedTitle=cards.find(([,key])=>key===selected)[0];
  return `<div class="panel risk-radar"><div class="panel-head"><div><h2>Deadline risk radar</h2><p>Unfiled obligations grouped by their due date.</p></div><button class="link" data-go="tracker">Open tracker →</button></div><div class="risk-radar-grid">${cards.map(([title,key])=>`<button type="button" class="risk-radar-card ${key} ${selected===key?'selected':''}" data-risk-group="${key}" aria-pressed="${selected===key}" aria-controls="risk-radar-results"><small>${title}</small><strong>${groups[key].length}</strong></button>`).join('')}</div><div id="risk-radar-results" class="risk-radar-results"><h3>${selectedTitle} <span class="subtle">${rows.length} unfiled ${rows.length===1?'obligation':'obligations'}</span></h3><div class="table-scroll"><table><thead><tr><th>Client</th><th>BIR form</th><th>Period</th><th>Due date</th></tr></thead><tbody>${rows.map(o=>`<tr class="risk-radar-row" data-risk-filing="${esc(o.key)}" role="button" tabindex="0" aria-label="Open filing for ${esc(o.c.name)}, ${esc(o.f.id)} ${esc(o.p)}"><td>${clientCell(o.c)}</td><td>${esc(o.f.id)}</td><td>${esc(o.p)} ${year}</td><td>${esc(o.due)}</td></tr>`).join('')||'<tr><td colspan="4" class="empty">No unfiled obligations in this group.</td></tr>'}</tbody></table></div></div></div>`;
}
function taskWorkloadPanel(){
  const current=obligations(),byKey=new Map(current.map(item=>[item.key,item]));
  const rows=state.taskUsers.map(user=>{const tasks=state.assignments.filter(task=>task.assignedUserId===user.id&&byKey.has(task.obligationKey)&&!byKey.get(task.obligationKey).filing),overdue=tasks.filter(task=>(task.internalDueDate||byKey.get(task.obligationKey).due)<today).length;return {...user,count:tasks.length,overdue}}).filter(row=>row.count||row.username===currentUsername()).sort((a,b)=>b.count-a.count||a.username.localeCompare(b.username));
  return `<div class="panel task-workload"><div class="panel-head"><div><h2>Employee task workload</h2><p>Open filing assignments for ${year}</p></div><button class="link" id="show-my-tasks">My tasks →</button></div><div class="table-scroll"><table><thead><tr><th>Employee</th><th>Role</th><th>Open tasks</th><th>Overdue</th></tr></thead><tbody>${rows.map(row=>`<tr><td><strong>${esc(row.username)}</strong>${row.username===currentUsername()?' <span class="period">(you)</span>':''}</td><td>${esc(row.role)}</td><td>${row.count}</td><td>${row.overdue?`<span class="task-overdue-count">${row.overdue}</span>`:'0'}</td></tr>`).join('')||'<tr><td colspan="4" class="empty">No tasks are assigned for this year.</td></tr>'}</tbody></table></div></div>`;
}
function openRiskFiling(key){
  if(!obligations().some(o=>o.key===key&&!o.filing))return;
  go('tracker');
  focusedObligationKey=key;
  render();
  fileModal(key);
}
document.addEventListener('click',event=>{
  const row=event.target.closest('.risk-radar-row[data-risk-filing]');
  if(row)openRiskFiling(row.dataset.riskFiling);
});
document.addEventListener('keydown',event=>{
  const row=event.target.closest('.risk-radar-row[data-risk-filing]');
  if(row&&(event.key==='Enter'||event.key===' ')){event.preventDefault();openRiskFiling(row.dataset.riskFiling);}
});
document.addEventListener('click',event=>{
  if(!event.target.closest('#clear-focused-obligation'))return;
  focusedObligationKey=null;render();
});
document.addEventListener('click',event=>{
  const card=event.target.closest('[data-risk-group]');
  if(!card)return;
  selectedRiskGroup=card.dataset.riskGroup;
  const panel=document.querySelector('.risk-radar');
  if(panel){
    const updated=document.createElement('div');
    updated.innerHTML=riskRadar(obligations());
    panel.querySelector('.risk-radar-grid').replaceWith(updated.querySelector('.risk-radar-grid'));
    panel.querySelector('.risk-radar-results').replaceWith(updated.querySelector('.risk-radar-results'));
  }
  document.querySelector(`.risk-radar-card[data-risk-group="${selectedRiskGroup}"]`)?.focus();
});
function pulloutPage(){
  const archived=state.clients.filter(c=>c.status==='Pulled out').sort((a,b)=>a.name.localeCompare(b.name));
  return heading('PULLOUT','Clients whose service ended. Historical filings remain available.','<button class="btn" data-go="clients">← Client directory</button>')+`<div class="panel"><div class="table-scroll"><table><thead><tr><th>Client</th><th>TIN</th><th>Service ended</th><th>Last assigned forms</th></tr></thead><tbody>${archived.map(c=>`<tr class="client-row" data-client="${c.id}"><td>${clientCell(c)}</td><td>${esc(c.tin)}</td><td>${esc(c.pulledOutAt||'—')}</td><td>${(c.forms||[]).map(esc).join(', ')}</td></tr>`).join('')||'<tr><td colspan="4" class="empty">No clients have been pulled out.</td></tr>'}</tbody></table></div></div>`;
}
function calendarRulesPanel(){
  return `<div class="panel" style="margin-top:24px"><div class="panel-head"><div><h2>Calendar adjustments</h2><p>Weekend due dates move to the next working day. Official holidays and BIR circular extensions are listed below; manual form overrides remain exact.</p></div>${isAdministrator()?'<div class="storage-actions"><button class="btn secondary" id="add-calendar-holiday">Add holiday</button><button class="btn secondary" id="add-calendar-extension">Add extension</button></div>':''}</div><div class="table-scroll"><table><thead><tr><th>Type</th><th>Date</th><th>Details</th><th>Source</th>${isAdministrator()?'<th></th>':''}</tr></thead><tbody>${calendarRules.map(rule=>`<tr><td>${esc(rule.rule_type)}</td><td>${esc(rule.rule_date)}</td><td>${esc(rule.rule_type==='extension'?`${rule.form_code} · ${rule.period} ${rule.tax_year} → ${rule.adjusted_due}`:rule.label)}</td><td>${rule.source_url?`<a href="${esc(rule.source_url)}" target="_blank" rel="noopener">Source</a>`:'—'}</td>${isAdministrator()?`<td><button class="link" data-delete-calendar-rule="${rule.id}">Remove</button></td>`:''}</tr>`).join('')||`<tr><td colspan="${isAdministrator()?5:4}" class="empty">No holiday or extension entries added.</td></tr>`}</tbody></table></div><div class="summary-line">Verify with the <a href="https://www.bir.gov.ph/" target="_blank" rel="noopener">official BIR tax calendar</a>, <a href="https://www.bir.gov.ph/bir-forms" target="_blank" rel="noopener">BIR form directory</a>, and applicable circulars before filing.</div></div>`;
}
function openCalendarRuleDialog(type){
  const dialog=document.createElement('dialog');dialog.className='calendar-rule-dialog';
  const extension=type==='extension';
  dialog.innerHTML=`<h2>${extension?'Add BIR extension':'Add non-working day'}</h2><p>${extension?'Record a form-specific extension with its official source.':'Record an officially announced non-working day for deadline calculations.'}</p><form id="calendar-rule-form">
    ${extension?`<label>Form</label><select name="form_code">${forms.map(form=>`<option value="${esc(form.id)}">${esc(form.id)}</option>`).join('')}</select><label>Tax year</label><input name="tax_year" type="number" min="1000" max="9998" value="${year}" required><label>Period</label><select name="period"></select>`:''}
    <label>${extension?'Original due date':'Non-working date'}</label><input name="rule_date" type="date" required value="${today}"><label>${extension?'Extended due date':'Description'}</label>${extension?'<input name="adjusted_due" type="date" required>':'<input name="label" maxlength="200" required>'}<label>Official source URL ${extension?'(required)':'(recommended)'}</label><input name="source_url" type="url" placeholder="https://bir.gov.ph/..." ${extension?'required':''}><div class="modal-actions"><button type="button" class="btn" id="cancel-calendar-rule">Cancel</button><button class="btn primary">Save adjustment</button></div></form>`;
  document.body.append(dialog);
  const form=dialog.querySelector('form');
  const updatePeriods=()=>{
    if(!extension)return;
    const selected=forms.find(item=>item.id===form.elements.form_code.value);
    form.elements.period.innerHTML=selected.periods.map(period=>`<option value="${esc(period)}">${esc(period)}</option>`).join('');
    const updateDate=()=>{form.elements.rule_date.value=baseDue(selected,form.elements.period.value,Number(form.elements.tax_year.value));};
    form.elements.period.onchange=updateDate;form.elements.tax_year.onchange=updateDate;updateDate();
  };
  if(extension){form.elements.form_code.onchange=updatePeriods;updatePeriods();}
  const dismiss=()=>closeModal(dialog,()=>dialog.remove());
  dialog.querySelector('#cancel-calendar-rule').onclick=dismiss;
  form.onsubmit=event=>{
    event.preventDefault();const data=Object.fromEntries(new FormData(form));data.rule_type=type;
    try{
      if(database?.saveCalendarRule)calendarRules=database.saveCalendarRule(data);
      else{calendarRules=[...calendarRules,{...data,id:Date.now(),tax_year:Number(data.tax_year||0)}];localStorage.setItem('taxguard-calendar-rules',JSON.stringify(calendarRules));}
      dismiss();render();notify('Calendar adjustment saved.');
    }catch(error){notify('Calendar not saved: '+error.message);}
  };
  dialog.showModal();
}
document.addEventListener('click',event=>{
  if(event.target.closest('#add-calendar-holiday'))openCalendarRuleDialog('holiday');
  if(event.target.closest('#add-calendar-extension'))openCalendarRuleDialog('extension');
  const remove=event.target.closest('[data-delete-calendar-rule]');
  if(remove){
    try{calendarRules=database?.deleteCalendarRule?database.deleteCalendarRule(Number(remove.dataset.deleteCalendarRule)):calendarRules.filter(rule=>rule.id!==Number(remove.dataset.deleteCalendarRule));if(!database)localStorage.setItem('taxguard-calendar-rules',JSON.stringify(calendarRules));render();notify('Calendar adjustment removed.');}catch(error){notify('Calendar not changed: '+error.message);}
  }
});
function render(){ensureAutomaticYear();document.querySelectorAll('nav button').forEach(b=>b.classList.toggle('selected',b.dataset.page===page));const breadcrumb=document.querySelector('.breadcrumb');breadcrumb.innerHTML=page==='pullout'?'Workspace <span>/</span> <button type="button" class="breadcrumb-link" id="breadcrumb-clients">Client directory</button> <span>/</span> <b id="crumb">PULLOUT</b>':`Workspace <span>/</span> <b id="crumb">${{dashboard:'Overview',clients:'Client directory',tracker:'Compliance tracker',archive:'Filing archive',deadlines:'Deadline reference',settings:'Settings'}[page]}</b>`;breadcrumb.querySelector('#breadcrumb-clients')?.addEventListener('click',()=>go('clients'));document.querySelector('#content').innerHTML=({dashboard:dashboard,clients:clients,pullout:pulloutPage,tracker:tracker,archive:archive,deadlines:deadlines,settings:settings}[page])();document.querySelector('#year')?.addEventListener('change',e=>{const next=Number(e.target.value);if(!e.target.validity.valid||!Number.isInteger(next)){e.target.value=year;return;}year=next;trackerPage=1;render()});bind()}
function dashboard(){const obs=obligations(),done=obs.filter(o=>o.filing).length,over=obs.filter(o=>!o.filing&&o.due<today).length,active=state.clients.filter(c=>c.start<=`${year}-12-31`),complete=active.filter(c=>status(c,obs)==='Complete').length,pct=Math.round(done/Math.max(obs.length,1)*100);let recent=obs.filter(o=>o.filing).sort((a,b)=>b.filing.date.localeCompare(a.filing.date)).slice(0,5);return heading('A clear view of your compliance.',`Track obligations, keep deadlines in sight, and move every client forward.`,`<button class="btn primary" data-go="tracker">↗ Open tracker</button>`)+`<div class="stats">${[[active.length,'Clients in this year','♙','Across your client portfolio'],[done,'Filings completed','✓',`${pct}% of ${obs.length} obligations`],[obs.length-done,'Awaiting filing','◷','Applicable obligations remaining'],[over,'Overdue obligations','!',`As of ${new Date(today+'T12:00:00').toLocaleDateString('en-US',{month:'short',day:'numeric',year:'numeric'})}`]].map((s,i)=>`<div class="stat"><div class="stat-top">${s[1]}<span class="stat-icon">${s[2]}</span></div><strong>${s[0]}</strong><small class="${i===1?'green':''}">${s[3]}</small></div>`).join('')}</div><div class="grid"><div class="panel"><div class="panel-head"><div><h2>Filing progress by form</h2><p>Completed obligations for ${year}</p></div><span class="subtle">${year} TAX YEAR</span></div><div class="panel-body">${forms.slice(0,4).map(f=>{let a=obs.filter(o=>o.f.id===f.id),n=a.filter(o=>o.filing).length;return `<div class="progress-row"><div class="progress-label"><span>${f.id}<small>${f.name.split(' · ')[0]}</small></span><span>${n} <span class="subtle">/ ${a.length}</span></span></div><div class="track"><div class="fill" style="width:${100*n/Math.max(a.length,1)}%"></div></div></div>`}).join('')}</div></div><div class="panel"><div class="panel-head"><div><h2>Portfolio completion</h2><p>Every applicable period counts</p></div></div><div class="panel-body"><div class="donut-wrap"><div class="donut" style="background:conic-gradient(#4b84e5 ${pct}%,#edf1f6 0)"><div class="donut-inner"><strong>${pct}%</strong><small>FILINGS COMPLETE</small></div></div><div class="legend"><div><i style="background:#4b84e5"></i>Filed<b>${done}</b></div><div><i style="background:#e0e6ef"></i>Remaining<b>${obs.length-done}</b></div></div></div><div class="banner">${['Complete','Pending','Incomplete','N/A'].map(label=>`${badge(label)} ${active.filter(c=>status(c,obs)===label).length}`).join(' · ')}<br>${complete} of ${active.length} clients have completed every obligation for ${year}.</div></div></div></div>${clientTrendChart()}${riskRadar(obs)}<div class="panel"><div class="panel-head"><div><h2>Recent filings</h2><p>The latest recorded submissions in your workspace</p></div><button class="link" data-go="tracker">View all filings →</button></div><div class="table-scroll"><table><thead><tr><th>Client</th><th>BIR form</th><th>Period</th><th>Filed on</th><th>Status</th></tr></thead><tbody>${recent.map(o=>`<tr class="recent-client-row" data-client="${o.c.id}"><td>${clientCell(o.c)}</td><td>${o.f.id}</td><td>${o.p} ${year}</td><td>${o.filing.date}</td><td>${badge('Complete')}</td></tr>`).join('')||'<tr><td colspan="5" class="empty">No filings recorded for this year.</td></tr>'}</tbody></table></div></div>`}
function clients(){let rows=filteredClientRows(state.clients.filter(c=>c.status!=='Pulled out').map(c=>clientForYear(c)),query,clientTaxFilter,clientBusinessFilter,clientSort);return heading('Client directory','One master record for every client and their filing requirements.','<div class="directory-actions"><button class="btn" data-go="pullout">View PULLOUT</button><button class="btn primary" id="add-client">＋ Add client</button></div>')+`<div class="panel"><div class="toolbar"><div class="search-wrap"><input id="search" placeholder="Search clients or TIN…" aria-label="Search clients" value="${esc(query)}"><button type="button" class="search-clear" id="clear-search">×</button></div><select id="client-tax-filter" aria-label="Filter by tax type"><option value="all">All tax types</option>${['VAT','NVAT'].map(v=>`<option value="${v}" ${clientTaxFilter===v?'selected':''}>${v}</option>`).join('')}</select><select id="client-business-filter" aria-label="Filter by business type"><option value="all">All business types</option>${['Sole proprietorship','Partnership','Corporation'].map(v=>`<option value="${v}" ${clientBusinessFilter===v?'selected':''}>${v}</option>`).join('')}</select><select id="client-sort" aria-label="Sort clients alphabetically"><option value="az" ${clientSort==='az'?'selected':''}>Name A–Z</option><option value="za" ${clientSort==='za'?'selected':''}>Name Z–A</option></select><span class="subtle">${rows.length} CLIENTS</span></div><div class="table-scroll"><table><thead><tr><th>Client / business type</th><th>TIN</th><th>Tax type</th><th>Status</th><th>Start of filing</th><th>Required forms (${year})</th>${customClientFields.map(field=>`<th>${esc(field)}</th>`).join('')}</tr></thead><tbody>${rows.map(c=>`<tr class="client-row" data-client="${c.id}"><td>${clientCell(c)}</td><td>${esc(c.tin)}</td><td>${esc(c.tax)}</td><td>${badge(c.status)}</td><td>${esc(c.start)}</td><td>${c.forms.map(esc).join(', ')}${c.inheritedFrom?`<small style="display:block">Carried from ${c.inheritedFrom}</small>`:''}${c.reviewReason?`<small style="display:block;color:#956000">Review required: ${esc(c.reviewReason)}</small>`:''}<small class="allocation-directory-status ${c.allocationReviewStatus==='reviewed'?'reviewed':'needs-review'}">${c.allocationReviewStatus==='reviewed'?`Allocation reviewed by ${esc(c.allocationReviewedBy)}`:'Allocation needs review'}</small></td>${customClientFields.map(field=>`<td>${esc(c.customFields?.[field]||'—')}</td>`).join('')}</tr>`).join('')||'<tr><td colspan="${6+customClientFields.length}" class="empty">No matching clients.</td></tr>'}</tbody></table></div><div class="summary-line">Sample identities and placeholder TINs · Client requirements generate period-specific obligations.</div></div>`}
function tracker(){let obs=obligations().filter(o=>(!focusedObligationKey||o.key===focusedObligationKey)&&(o.c.name+' '+o.f.id).toLowerCase().includes(query.toLowerCase())&&(filter==='filed'?!!o.filing:filter==='overdue'?!o.filing&&o.due<today:!o.filing)&&(periodFilter==='all'||o.p===periodFilter)).sort((a,b)=>a.due.localeCompare(b.due)||a.c.name.localeCompare(b.c.name)||a.f.id.localeCompare(b.f.id));const totalPages=Math.max(1,Math.ceil(obs.length/pageSize));trackerPage=Math.min(trackerPage,totalPages);const start=(trackerPage-1)*pageSize;const visible=obs.slice(start,start+pageSize);return heading('Compliance tracker','Track each client, form, and filing period. Record a submission to update progress.')+(focusedObligationKey?'<div class="focused-obligation-bar">Showing one filing <button type="button" class="link" id="clear-focused-obligation">Show all filings</button></div>':'')+`<div class="panel"><div class="toolbar"><div class="search-wrap"><input id="search" placeholder="Search client or form…" aria-label="Search obligations" value="${esc(query)}"><button type="button" class="search-clear" id="clear-search">×</button></div><select id="filter" aria-label="Filing status">${[['unfiled','For filing'],['filed','Filed'],['overdue','Overdue']].map(([v,t])=>`<option value="${v}" ${v===filter?'selected':''}>${t}</option>`).join('')}</select><select id="period-filter" aria-label="Covered period">${['all','Q1','Q2','Q3','Q4','Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec','Annual'].map(p=>`<option value="${p}" ${p===periodFilter?'selected':''}>${p==='all'?'All periods':p}</option>`).join('')}</select></div><div class="table-scroll"><table><thead><tr><th>Client</th><th>Form / period</th><th>Due date</th><th>Filing status</th><th>Client annual status</th></tr></thead><tbody>${visible.map(o=>`<tr class="tracker-row" data-file="${o.key}" role="button" tabindex="0"><td>${clientCell(o.c)}</td><td><strong>${o.f.id}</strong><br><span class="period">${esc(filingPeriodLabel(o.f,o.p,year))}</span></td><td style="white-space:nowrap">${o.due}</td><td>${o.filing?badge('Complete')+'<br><span class="period">'+esc(o.filing.date)+'</span>':badge(filingStatus(o))+(o.due<today?'<br><span class="period">Overdue</span>':'')}</td><td>${badge(status(o.c,obligations()))}</td></tr>`).join('')||'<tr><td colspan="5" class="empty">No obligations match these filters.</td></tr>'}</tbody></table></div><div class="pagination"><span>Showing ${obs.length?start+1:0}–${Math.min(start+pageSize,obs.length)} of ${obs.length} records</span><div class="controls"><button class="btn" id="previous-page" ${trackerPage===1?'disabled':''}>Previous</button><span>Page ${trackerPage} of ${totalPages}</span><button class="btn" id="next-page" ${trackerPage===totalPages?'disabled':''}>Next</button></div></div><div class="summary-line">${obs.length} obligations · Non-applicable forms are excluded · Deadlines use configured schedules and calendar adjustments.</div></div>`}
function archive(){
  const title=heading('Filing archive','Find every stored tax document by client, tax year, BIR form, or filing period.');
  if(!database?.listArchiveDocuments)return title+'<div class="panel"><div class="panel-body">The filing archive requires the secured SQLite workspace.</div></div>';
  let documents=[];try{documents=database.listArchiveDocuments()||[];}catch(error){return title+`<div class="panel"><div class="panel-body">Archive unavailable: ${esc(error.message)}</div></div>`;}
  const details=doc=>{const parts=String(doc.filing_key||'').split(':');return parts.length===4?{year:parts[1],form:parts[2],period:parts[3]}:{year:'',form:'General',period:'Client record'};};
  const years=[...new Set(documents.map(doc=>details(doc).year).filter(Boolean))].sort().reverse();
  const filtered=documents.filter(doc=>{const d=details(doc),term=archiveQuery.trim().toLowerCase();return (archiveClientFilter==='all'||String(doc.client_id)===archiveClientFilter)&&(archiveYearFilter==='all'||d.year===archiveYearFilter)&&(!term||`${doc.client_name} ${doc.client_tin} ${doc.filename} ${d.form} ${d.period}`.toLowerCase().includes(term));});
  return title+`<div class="panel filing-archive"><div class="toolbar"><div class="search-wrap"><input id="archive-search" placeholder="Search client, TIN, file, or BIR form…" value="${esc(archiveQuery)}"><button type="button" class="search-clear" id="clear-archive-search">×</button></div><select id="archive-client-filter"><option value="all">All clients</option>${state.clients.slice().sort((a,b)=>a.name.localeCompare(b.name)).map(c=>`<option value="${c.id}" ${archiveClientFilter===String(c.id)?'selected':''}>${esc(c.name)}</option>`).join('')}</select><select id="archive-year-filter"><option value="all">All tax years</option>${years.map(y=>`<option value="${y}" ${archiveYearFilter===y?'selected':''}>${y}</option>`).join('')}</select><span class="subtle">${filtered.length} DOCUMENT${filtered.length===1?'':'S'}</span></div><div class="archive-guidance"><strong>Filing package:</strong> attach the tax form, payment confirmation, and supporting evidence to the same filing from the client’s Documents screen.</div><div class="table-scroll"><table><thead><tr><th>Client</th><th>Tax year</th><th>BIR form / period</th><th>Document</th><th>Stored</th><th></th></tr></thead><tbody>${filtered.map(doc=>{const d=details(doc);return `<tr class="archive-row" data-archive-preview="${doc.id}" role="button" tabindex="0" aria-label="Preview ${esc(doc.filename)}"><td>${clientCell({name:doc.client_name,type:doc.client_tin})}</td><td>${esc(d.year||'—')}</td><td><strong>${esc(d.form)}</strong><br><span class="period">${esc(d.period)}</span></td><td>${esc(doc.filename)}</td><td>${esc(doc.created_at)}</td><td><button type="button" class="link" data-archive-download="${doc.id}">Download</button></td></tr>`}).join('')||'<tr><td colspan="6" class="empty">No archived documents match these filters.</td></tr>'}</tbody></table></div></div>`;
}
function openArchivePreview(documentId){
  try{
    const doc=database.getClientDocument(Number(documentId));
    const bytes=Uint8Array.from(atob(doc.content_base64),c=>c.charCodeAt(0));
    const url=URL.createObjectURL(new Blob([bytes],{type:doc.mime_type}));
    const dialog=workspaceDialog(),mime=String(doc.mime_type||'').toLowerCase();
    const preview=mime==='application/pdf'
      ?`<iframe class="archive-document-preview" title="${esc(doc.filename)}" src="${url}"></iframe>`
      :mime.startsWith('image/')
        ?`<img class="archive-image-preview" src="${url}" alt="Preview of ${esc(doc.filename)}">`
        :'<div class="archive-preview-unavailable">A preview is not available for this file type. Download it to open the document.</div>';
    dialog.classList.add('archive-preview-dialog');
    dialog.innerHTML=`<h2>${esc(doc.filename)}</h2><p>${esc(doc.client_name||'Filing document')} · ${esc(doc.created_at||'')}</p><div class="archive-preview-content">${preview}</div><div class="modal-actions"><button type="button" class="btn" id="close-archive-preview">Close</button><button type="button" class="btn primary" id="download-archive-preview">Download</button></div>`;
    const cleanup=()=>URL.revokeObjectURL(url);
    dialog.addEventListener('close',cleanup,{once:true});
    dialog.querySelector('#close-archive-preview').onclick=()=>closeModal(dialog,cleanup);
    dialog.querySelector('#download-archive-preview').onclick=()=>{const link=document.createElement('a');link.href=url;link.download=doc.filename;link.click();};
    dialog.showModal();
  }catch(error){notify('Preview unavailable: '+error.message);}
}
function deadlines(){return heading('Deadline reference','A shared reference for forms, covered periods, and filing schedules.')+`<div class="panel"><div class="panel-head"><div><h2>Filing schedules</h2><p>Supported forms · Calendar-year assumption</p></div></div><div class="table-scroll"><table><thead><tr><th>BIR form</th><th>Description</th><th>Period covered</th><th>Frequency</th><th>Due dates · ${year}</th></tr></thead><tbody>${forms.map(f=>`<tr><td><strong>${f.id}</strong></td><td>${f.name}</td><td>${f.periods.join(', ')}</td><td>${f.frequency||(f.periods[0]==='Annual'?'Annual':f.id==='1601-C'?'Monthly':'Quarterly')}</td><td>${f.periods.map(p=>`${p}: ${due(f,p,year)}`).join('<br>')}</td></tr>`).join('')}</tbody></table></div></div>${calendarRulesPanel()}`}
function bind(){document.querySelector('#previous-page')?.addEventListener('click',()=>{trackerPage--;render()});document.querySelector('#next-page')?.addEventListener('click',()=>{trackerPage++;render()});document.querySelectorAll('[data-go]').forEach(b=>b.onclick=()=>go(b.dataset.go));document.querySelector('#add-client')?.addEventListener('click',()=>editClient());document.querySelectorAll('[data-edit]').forEach(b=>b.onclick=()=>editClient(+b.dataset.edit));document.querySelectorAll('[data-file]').forEach(b=>b.onclick=()=>fileModal(b.dataset.file));document.querySelectorAll('.tracker-row').forEach(r=>r.onkeydown=e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();fileModal(r.dataset.file)}});const s=document.querySelector('#search');document.querySelector('#clear-search')?.addEventListener('click',()=>{query='';render()});if(s)s.oninput=e=>{const pos=e.target.selectionStart;query=e.target.value;trackerPage=1;render();const n=document.querySelector('#search');n.focus();n.setSelectionRange(pos,pos)};document.querySelector('#filter')?.addEventListener('change',e=>{filter=e.target.value;trackerPage=1;render()});document.querySelector('#period-filter')?.addEventListener('change',e=>{periodFilter=e.target.value;trackerPage=1;render()});document.querySelector('#client-tax-filter')?.addEventListener('change',e=>{clientTaxFilter=e.target.value;render()});document.querySelector('#client-business-filter')?.addEventListener('change',e=>{clientBusinessFilter=e.target.value;render()});document.querySelector('#client-sort')?.addEventListener('change',e=>{clientSort=e.target.value;render()})}
document.addEventListener('click',event=>{
  const button=event.target.closest?.('[data-archive-download]');if(!button||page!=='archive')return;
  event.stopPropagation();
  try{const doc=database.getClientDocument(Number(button.dataset.archiveDownload)),bytes=Uint8Array.from(atob(doc.content_base64),c=>c.charCodeAt(0)),url=URL.createObjectURL(new Blob([bytes],{type:doc.mime_type})),link=document.createElement('a');link.href=url;link.download=doc.filename;link.click();setTimeout(()=>URL.revokeObjectURL(url),30000);}catch(error){notify('Download failed: '+error.message);}
});
document.addEventListener('click',event=>{
  const row=event.target.closest?.('[data-archive-preview]');if(!row||page!=='archive'||event.target.closest?.('[data-archive-download]'))return;
  openArchivePreview(row.dataset.archivePreview);
});
document.addEventListener('keydown',event=>{
  const row=event.target.closest?.('[data-archive-preview]');if(!row||page!=='archive'||(event.key!=='Enter'&&event.key!==' '))return;
  event.preventDefault();openArchivePreview(row.dataset.archivePreview);
});
document.addEventListener('input',event=>{
  if(page!=='archive'||event.target.id!=='archive-search')return;
  archiveQuery=event.target.value;render();const input=document.querySelector('#archive-search');input?.focus();input?.setSelectionRange(archiveQuery.length,archiveQuery.length);
});
document.addEventListener('change',event=>{
  if(page!=='archive')return;
  if(event.target.id==='archive-client-filter'){archiveClientFilter=event.target.value;render();}
  if(event.target.id==='archive-year-filter'){archiveYearFilter=event.target.value;render();}
});
document.addEventListener('click',event=>{
  if(page==='archive'&&event.target.closest?.('#clear-archive-search')){archiveQuery='';render();}
});
function go(p){focusedObligationKey=null;setAuthState(true);trackerPage=1;page=p;query='';filter='unfiled';periodFilter='all';clientTaxFilter='all';clientBusinessFilter='all';clientSort='az';render()}document.querySelectorAll('nav button').forEach(b=>b.onclick=()=>go(b.dataset.page));
function editClient(id){
  const original=state.clients.find(c=>c.id===id);
  const selectedYear=year;
  const c=clientForYear(original||{name:'',tin:'',email:'',type:'Sole proprietorship',status:'Active',tax:'NVAT',start:today,forms:[]},selectedYear);
  const m=workspaceDialog();
  const select=(name,label,options,value)=>`<div${name==='income'?' style="grid-column:1 / -1"':''}><label>${label}</label><select name="${name}">${options.map(([v,text])=>`<option value="${esc(v)}" ${value===v?'selected':''}>${esc(text)}</option>`).join('')}</select></div>`;
  const yesNo=[['unknown','Not confirmed'],['yes','Yes'],['no','No']];
  const fields=[['type','Business type',['Sole proprietorship','Partnership','Corporation']],['tax','Tax type',['VAT','NVAT']],['status','Client status',['Active','Inactive','For closure','Closed']]];
  const filed=Object.keys(state.filings).filter(k=>k.startsWith(`${id}:${selectedYear}:`)).map(k=>({code:k.split(':')[2],period:k.split(':')[3]}));
  const locked=new Set(filed.map(f=>f.code));
  let periods=JSON.parse(JSON.stringify(c.periods||{}));
  let allocationReviewHistory=[];
  try{if(id&&database?.getAllocationReviewHistory)allocationReviewHistory=database.getAllocationReviewHistory(id,selectedYear)||[];}catch{}
  m.innerHTML=`<h2>${id?'Edit client':'Add a client'}</h2><p>Filing requirements for <strong>${selectedYear}</strong>. Other years keep their existing requirements.</p>
    <form id="client-form"><label>Client name</label><input name="name" required value="${esc(c.name)}">
    <div class="form-grid"><div><label>TIN</label><input name="tin" required placeholder="000-000-000-000" value="${esc(c.tin)}"></div>
    <div><label>Email <span class="subtle">(for reminders)</span></label><input name="email" type="email" maxlength="254" placeholder="client@example.com" value="${esc(c.email||'')}"></div>
    <div><label>Start of filing</label><input name="start" type="date" required value="${esc(c.start)}"></div>
    ${fields.map(([n,l,opts])=>select(n,l,opts.map(v=>[v,v]),c[n])).join('')}</div>
    <div id="client-registration-fields">
    <h3>Registration for ${selectedYear}</h3><p>Confirm these choices against the client's registration and elections for this year.</p>
    <div class="form-grid">
    ${select('calendar','Accounting year',[['unknown','Not confirmed'],['calendar','Calendar year'],['fiscal','Fiscal year — manual review']],c.calendar||'unknown')}
    ${select('income','Income tax treatment',[
      ['unknown','Not confirmed / special treatment'],
      ['itemized','Individual: pure business, graduated / itemized'],
      ['osd','Individual: pure business, graduated / OSD'],
      ['eight','Individual: pure business, valid 8% election confirmed'],
      ['mixed','Individual: mixed income, graduated'],
      ['mixedEight','Individual: mixed income, valid 8% election confirmed'],
      ['regular','Corporation / ordinary partnership: regular rate']
    ],c.income||'unknown')}
    ${select('percentage','Subject to Section 116 percentage tax?',yesNo,c.percentage||'unknown')}
    ${select('compensation','Compensation withholding registered?',yesNo,c.compensation||'unknown')}
    ${select('expanded','Expanded withholding registered?',yesNo,c.expanded||'unknown')}
    </div><button type="button" class="btn secondary" id="suggest-client-forms">Review suggested forms</button>
    <div id="allocation-review" aria-live="polite"></div>
    </div>
    <label>Required forms for ${selectedYear}</label>
    <button type="button" class="form-picker-btn" id="select-client-forms" aria-haspopup="dialog">Select required forms</button>
    <div class="selected-pills" id="client-form-pills" aria-live="polite"></div>
    <div hidden><div class="client-form-values">${forms.map(f=>`<label><input type="checkbox" name="forms" value="${esc(f.id)}" ${c.forms.includes(f.id)||locked.has(f.id)?'checked':''} ${locked.has(f.id)?'disabled':''}>${esc(f.id)}${locked.has(f.id)?' (filed)':''}</label>`).join('')}</div></div>
    <p>Recurring requirements carry forward automatically into unconfigured future years. Annual elections and exceptions need review.</p>
    <section class="allocation-approval-card"><div class="allocation-approval-head"><div><small>FORM ALLOCATION REVIEW · ${selectedYear}</small><strong id="allocation-review-status">Needs review</strong><p id="allocation-review-details"></p></div>${isAdministrator()?'<button type="button" class="btn" id="confirm-allocation-review">Confirm review</button>':'<span class="subtle">Administrator confirmation required</span>'}</div><div class="allocation-review-history" id="allocation-review-history">${allocationReviewHistory.slice(0,3).map(item=>`<div><strong>${esc(item.reviewer)}</strong><span>${esc(item.reviewedAt)} · ${esc(item.registrationReference)}</span><small>${esc(item.forms.join(', '))}</small></div>`).join('')}</div></section>
    <label>Remarks</label><input name="remarks" value="${esc(c.remarks||'')}">
    ${customClientFields.map(field=>`<label>${esc(field)}</label><input class="custom-client-field" data-field="${esc(field)}" maxlength="1000" value="${esc(c.customFields?.[field]||'')}">`).join('')}
    <p>Client status is informational; closure does not automatically cancel obligations.</p>
    <div class="modal-actions"><button type="button" class="btn" id="cancel">Cancel</button><button class="btn primary">Save client</button></div></form>`;
  m.showModal();
  const form=m.querySelector('#client-form');
  const pickerButton=form.querySelector('#select-client-forms');
  const selectedInputs=()=>[...form.querySelectorAll('[name="forms"]')];
  let refreshAllocationReview=()=>{};
  const updatePills=()=>{
    const pills=form.querySelector('#client-form-pills');
    pills.replaceChildren();
    for(const input of selectedInputs().filter(el=>el.checked)){
      const pill=document.createElement('span');
      pill.className='form-pill';
      pill.textContent=input.value;
      if(locked.has(input.value)){
        pill.append(' · Filed');
        pill.title='This form has recorded filings and must remain assigned.';
      }else{
        const remove=document.createElement('button');
        remove.type='button';remove.textContent='×';
        remove.setAttribute('aria-label','Remove '+input.value);
        remove.onclick=()=>{input.checked=false;updatePills();pickerButton.focus();};
        pill.append(remove);
      }
      pills.append(pill);
    }
    if(!pills.children.length)pills.textContent='No forms selected.';
    refreshAllocationReview();
  };
  updatePills();
  pickerButton.onclick=()=>{
    const picker=document.createElement('dialog');
    picker.className='client-forms-dialog';
    picker.setAttribute('aria-labelledby','client-forms-title');
    picker.innerHTML=`<div class="picker-head"><strong id="client-forms-title">Select required forms</strong><button type="button" class="picker-close" aria-label="Cancel form selection">×</button></div>
      <p>Choose forms for ${selectedYear}. Filed forms remain selected.</p>
      <div class="picker-options">${selectedInputs().map(input=>`<label><input type="checkbox" value="${esc(input.value)}" ${input.checked?'checked':''} ${locked.has(input.value)?'disabled':''}>${esc(input.value)}${locked.has(input.value)?' · Filed':''}</label>`).join('')}</div>
      <div class="modal-actions"><button type="button" class="btn picker-cancel">Cancel</button><button type="button" class="btn primary picker-done">Done</button></div>`;
    document.body.append(picker);
    const dismiss=()=>closeModal(picker,()=>{picker.remove();m.removeEventListener('close',parentClosed);if(m.open)pickerButton.focus();});
    const parentClosed=()=>dismiss();
    picker.addEventListener('cancel',e=>{e.preventDefault();dismiss();});
    m.addEventListener('close',parentClosed,{once:true});
    picker.addEventListener('close',()=>{
      m.removeEventListener('close',parentClosed);
      picker.remove();
      if(m.open)pickerButton.focus();
    },{once:true});
    picker.querySelector('.picker-close').onclick=dismiss;
    picker.querySelector('.picker-cancel').onclick=dismiss;
    picker.querySelector('.picker-done').onclick=()=>{
      const checked=new Set([...picker.querySelectorAll('input:checked')].map(el=>el.value));
      selectedInputs().forEach(input=>{input.checked=locked.has(input.value)||checked.has(input.value);});
      updatePills();dismiss();
    };
    picker.showModal();
  };
  const tin=form.elements.tin;
  tin.inputMode='numeric';tin.maxLength=15;
  tin.addEventListener('input',()=>{const digits=tin.value.replace(/\D/g,'').slice(0,12);tin.value=digits.replace(/(\d{3})(?=\d)/g,'$1-')});
  const readProfile=()=>{
    const d=new FormData(form);
    return Object.fromEntries(['type','tax','calendar','income','percentage','compensation','expanded'].map(n=>[n,String(d.get(n))]));
  };
  const draftProfile=()=>{
    const profile=readProfile(),selected=selectedInputs().filter(input=>input.checked).map(input=>input.value);
    profile.forms=[...new Set([...selected,...locked])];
    profile.periods=Object.fromEntries(Object.entries(periods).filter(([code])=>profile.forms.includes(code)));
    return profile;
  };
  const storedReview=c.allocationReviewStatus==='reviewed'?{allocationReviewStatus:'reviewed',allocationReviewedBy:c.allocationReviewedBy,allocationReviewedAt:c.allocationReviewedAt,allocationRegistrationReference:c.allocationRegistrationReference,allocationReviewNotes:c.allocationReviewNotes||'',allocationReviewIssues:c.allocationReviewIssues||[],allocationReviewFingerprint:c.allocationReviewFingerprint}:null;
  let confirmedAllocationReview=null;
  const reviewForDraft=()=>{
    const fingerprint=TaxGuardAllocation.reviewFingerprint(draftProfile());
    if(confirmedAllocationReview?.allocationReviewFingerprint===fingerprint)return confirmedAllocationReview;
    if(storedReview?.allocationReviewFingerprint===fingerprint)return storedReview;
    return null;
  };
  refreshAllocationReview=()=>{
    const current=reviewForDraft(),status=form.querySelector('#allocation-review-status'),details=form.querySelector('#allocation-review-details');
    if(!status||!details)return;
    if(current){status.textContent='Reviewed';status.className='allocation-reviewed';details.textContent=`Confirmed by ${current.allocationReviewedBy} on ${new Date(current.allocationReviewedAt).toLocaleString()} · Reference ${current.allocationRegistrationReference}`;}
    else{status.textContent='Needs review';status.className='allocation-needs-review';details.textContent=storedReview?'Registration or required forms changed. Confirm the allocation again.':'No administrator has confirmed these requirements for this tax year.';}
  };
  const review=m.querySelector('#allocation-review');
  form.querySelectorAll('select').forEach(el=>el.addEventListener('change',()=>{review.innerHTML='';refreshAllocationReview();}));
  form.querySelector('#confirm-allocation-review')?.addEventListener('click',()=>{
    const profile=draftProfile(),result=TaxGuardAllocation.suggest(profile,selectedYear,forms);
    if(result.blocked){review.innerHTML=`<div class="banner"><strong>Cannot confirm this allocation</strong>${result.issues.map(item=>`<p>${esc(item.message)}</p>`).join('')}</div>`;notify('Correct the conflicting registration details before confirming.');return;}
    const previous=reviewForDraft()||storedReview||{},dialog=workspaceDialog();
    dialog.classList.add('allocation-review-dialog');
    dialog.innerHTML=`<h2>Confirm form allocation</h2><p>${esc(c.name||form.elements.name.value||'New client')} · Tax year ${selectedYear}</p><div class="allocation-review-summary"><strong>Selected forms</strong><p>${profile.forms.map(esc).join(', ')||'No forms selected'}</p>${result.suggestions.length?`<strong>Rule explanations</strong><ul>${result.suggestions.map(item=>`<li><b>${esc(item.code)}</b> — ${esc(item.reason)}</li>`).join('')}</ul>`:''}${result.issues.length?`<strong>Special cases requiring manual verification</strong><ul class="allocation-issue-list">${result.issues.map(item=>`<li>${esc(item.message)}</li>`).join('')}</ul>`:'<p class="allocation-clear">No special-case conflicts were detected by the current rules.</p>'}</div><form id="allocation-confirmation-form"><label>Registration / COR reference</label><input name="reference" required maxlength="200" value="${esc(previous.allocationRegistrationReference||'')}" placeholder="e.g. BIR COR dated 2026-01-15"><label>Review notes ${result.issues.length?'<span class="subtle">(required for special cases)</span>':''}</label><textarea name="notes" maxlength="1000" ${result.issues.length?'required minlength="10"':''} placeholder="Record what was checked and any manual decisions.">${esc(previous.allocationReviewNotes||'')}</textarea><p>Reviewer: <strong>${esc(currentUsername())}</strong>. Saving the client will create an immutable review-history entry.</p><div class="modal-actions"><button type="button" class="btn" id="cancel-allocation-review">Cancel</button><button class="btn primary">Confirm review</button></div></form>`;
    dialog.querySelector('#cancel-allocation-review').onclick=()=>dismissWorkspaceDialog(dialog);
    dialog.querySelector('#allocation-confirmation-form').onsubmit=e=>{
      e.preventDefault();const data=new FormData(e.target),reference=String(data.get('reference')||'').trim(),notes=String(data.get('notes')||'').trim();
      if(result.issues.length&&notes.length<10){notify('Explain how the special cases were verified using at least 10 characters.');return;}
      confirmedAllocationReview={allocationReviewStatus:'reviewed',allocationReviewedBy:currentUsername(),allocationReviewedAt:new Date().toISOString(),allocationRegistrationReference:reference,allocationReviewNotes:notes,allocationReviewIssues:result.issues,allocationReviewFingerprint:TaxGuardAllocation.reviewFingerprint(profile)};
      closeModal(dialog,refreshAllocationReview);
    };
    dialog.showModal();
  });
  refreshAllocationReview();
  m.querySelector('#suggest-client-forms').onclick=()=>{
    const profile=readProfile();
    const result=TaxGuardAllocation.suggest(profile,selectedYear,forms);
    const assigned=new Set(selectedInputs().filter(input=>input.checked).map(input=>input.value));
    const additions=result.suggestions.filter(s=>!assigned.has(s.code)),alreadyAssigned=result.suggestions.filter(s=>assigned.has(s.code));
    review.innerHTML=`<div class="banner"><strong>Form review for ${selectedYear}</strong><p>${additions.length} suggested addition${additions.length===1?'':'s'} · ${alreadyAssigned.length} already assigned. Suggestions never remove an assigned form.</p>${additions.length?`<p><b>Suggested additions</b></p><ul>${additions.map(s=>`<li><b>${esc(s.code)}</b> — ${esc(s.reason)}</li>`).join('')}</ul>`:''}${alreadyAssigned.length?`<p><b>Already assigned</b>: ${alreadyAssigned.map(s=>esc(s.code)).join(', ')}</p>`:''}${result.warnings.map(w=>`<p>${esc(w)}</p>`).join('')}${additions.length?'<button type="button" class="btn primary" id="apply-client-forms">Add suggested forms</button>':''}</div>`;
    const apply=review.querySelector('#apply-client-forms');
    if(apply)apply.onclick=()=>{
      const codes=new Set(result.suggestions.map(s=>s.code));
      form.querySelectorAll('[name="forms"]').forEach(el=>{if(codes.has(el.value))el.checked=true;});
      updatePills();
      if(codes.has('0619-E')){
        periods['0619-E']=[...new Set([...TaxGuardAllocation.expandedMonths,...filed.filter(f=>f.code==='0619-E').map(f=>f.period)])];
      }
      refreshAllocationReview();
      review.innerHTML='<p>Suggestions applied to this draft. Review the checked forms, then save the client.</p>';
    };
  };
  m.querySelector('#cancel').onclick=()=>closeModal(m);
  form.onsubmit=e=>{
    e.preventDefault();
    const d=new FormData(form),profile=readProfile();
    const selected=[...new Set([...d.getAll('forms'),...locked])];
    const name=String(d.get('name')).trim(),tinValue=String(d.get('tin')).trim(),email=String(d.get('email')||'').trim().toLowerCase();
    if(!name)return;
    if(!/^\d{3}-\d{3}-\d{3}-\d{3}$/.test(tinValue)){notify('TIN must use 000-000-000-000.');return;}
    if(state.clients.some(c=>c.id!==id&&c.tin===tinValue)){notify('This TIN is already registered.');return;}
    if(email&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)){notify('Enter a valid client email address.');return;}
    profile.forms=selected;
    profile.periods=Object.fromEntries(Object.entries(periods).filter(([code])=>selected.includes(code)));
    const allocationReview=reviewForDraft();
    if(allocationReview)Object.assign(profile,allocationReview);
    else profile.allocationReviewStatus='needs-review';
    const value={...(original||{type:profile.type,tax:profile.tax,forms:[]}),id:id||Date.now(),name,tin:tinValue,email,
      start:String(d.get('start')),status:String(d.get('status')),remarks:String(d.get('remarks')),
      customFields:{...c.customFields,...Object.fromEntries([...form.querySelectorAll('.custom-client-field')].map(input=>[input.dataset.field,input.value]))},
      yearProfiles:{...original?.yearProfiles,[selectedYear]:profile}};
    const previousClients=state.clients.slice();
    if(id)state.clients[state.clients.findIndex(c=>c.id===id)]=value;else state.clients.push(value);
    try{save();}catch{if(!database)state.clients=previousClients;return;}
    closeModal(m,()=>{
      const parent=document.querySelector('#modal');
      if(parent.open&&Number(parent.dataset.clientId)===id)clientModal(id,true);
    });render();notify(`Client saved. Requirements updated for ${selectedYear}.`);
  };
}
function confirmFiling(k,o,draft,parent,returnClientId,attachment){
  if(document.querySelector('#filing-confirmation'))return;
  const confirmation=document.createElement('dialog');
  confirmation.id='filing-confirmation';
  confirmation.setAttribute('aria-labelledby','filing-confirmation-title');
  confirmation.innerHTML=`<h2 id="filing-confirmation-title">Confirm filing</h2><p>Review the details before saving.</p>
    <dl class="filing-confirmation-details">${[
      ['Client',o.c.name],['Form',o.f.id],['Period',filingPeriodLabel(o.f,o.p,Number(k.split(':')[1]))],
      ['Filing date',draft.date],['Confirmation / reference',draft.reference],['Remarks',draft.remarks||'—'],['Document',attachment?.filename||'None']
    ].map(([label,value])=>`<dt>${esc(label)}</dt><dd>${esc(value)}</dd>`).join('')}</dl>
    <div class="modal-actions"><button type="button" class="btn" id="back-to-filing">Back to edit</button><button type="button" class="btn primary" id="confirm-save-filing">Confirm &amp; Save</button></div>`;
  document.body.append(confirmation);
  const parentClosed=()=>confirmation.close();
  parent.addEventListener('close',parentClosed,{once:true});
  confirmation.addEventListener('close',()=>{
    parent.removeEventListener('close',parentClosed);confirmation.remove();
  },{once:true});
  confirmation.querySelector('#back-to-filing').onclick=()=>confirmation.close();
  confirmation.querySelector('#confirm-save-filing').onclick=e=>{
    e.target.disabled=true;
    const previous=state.filings[k];
    state.filings[k]=draft;
    try{save();}catch{
      if(!database){if(previous)state.filings[k]=previous;else delete state.filings[k];}
      e.target.disabled=false;return;
    }
    let attachmentError=null;
    if(attachment){
      try{window.taxguardDB.saveClientDocument({...attachment,clientId:o.c.id,filingKey:k});}
      catch(error){attachmentError=error;}
    }
    if(focusedObligationKey===k)filter='filed';
    confirmation.close();
    closeModal(parent,()=>{
      if(returnClientId){
        const selector=document.querySelector('#modal');
        if(selector.querySelector('#choose-client-filing'))closeModal(selector,()=>clientModal(returnClientId,true));
        else clientModal(returnClientId,true);
      }
    });
    render();notify(attachmentError?'Filing saved, but document not saved: '+attachmentError.message:attachment?'Filing and document saved. Progress updated.':'Filing saved. Progress updated.');
  };
  confirmation.showModal();
}
function chooseClientFiling(id){
  const pending=obligations().filter(o=>o.c.id===id&&!o.filing&&Number(o.due.slice(0,4))<=year).sort((a,b)=>a.due.localeCompare(b.due));
  if(!pending.length){notify('No unfiled obligations for this year.');return;}
  const m=workspaceDialog();
  m.innerHTML=`<h2>Record filing</h2><p>${esc(pending[0].c.name)} · ${year}</p>
    <form id="choose-client-filing"><label for="client-filing-period">Form and period</label>
    <select id="client-filing-period" required>${pending.map(o=>`<option value="${esc(o.key)}">${esc(o.f.id)} · ${esc(filingPeriodLabel(o.f,o.p,year))} · Due ${esc(o.due)}</option>`).join('')}</select>
    <div class="modal-actions"><button type="button" class="btn" id="back-to-client">Back</button><button class="btn primary">Continue</button></div></form>`;
  m.querySelector('#back-to-client').onclick=()=>dismissWorkspaceDialog(m);
  m.querySelector('#choose-client-filing').onsubmit=e=>{
    e.preventDefault();fileModal(m.querySelector('#client-filing-period').value,id);
  };
  m.showModal();
}
function filingAlertHTML(o, fileDateStr, isComplete){
  if(!o || !o.due) return '';
  const dueStr = o.due;
  const dDue = new Date(dueStr + 'T00:00:00');
  const dFile = new Date((fileDateStr || today) + 'T00:00:00');
  const diffDays = Math.round((dDue - dFile) / 86400000);

  if (diffDays < 0) {
    const daysLate = Math.abs(diffDays);
    return `<div class="filing-modal-alert alert-overdue"><span class="alert-icon">🚨</span><div><strong>Overdue Warning</strong><p>${isComplete ? 'Filing was recorded' : 'This obligation is'} <b>${daysLate === 1 ? '1 day' : daysLate + ' days'}</b> past the statutory due date of <b>${esc(dueStr)}</b>. Late submissions are subject to BIR penalties, surcharges, and interest.</p></div></div>`;
  } else if (diffDays <= 30) {
    const timeLabel = diffDays === 0 ? 'today' : diffDays === 1 ? 'tomorrow' : `in ${diffDays} days`;
    return `<div class="filing-modal-alert alert-due-soon"><span class="alert-icon">⚠️</span><div><strong>Upcoming Deadline Reminder</strong><p>This filing is due <b>${timeLabel}</b> on <b>${esc(dueStr)}</b> (within 1 month). Ensure confirmation numbers and required return forms are verified.</p></div></div>`;
  } else if (isComplete) {
    return `<div class="filing-modal-alert alert-success"><span class="alert-icon">✓</span><div><strong>Filed On Time</strong><p>Filing recorded on ${esc(fileDateStr)}, ahead of the ${esc(dueStr)} deadline.</p></div></div>`;
  } else {
    const isPeriodActive = o.end && (fileDateStr || today) < o.end;
    const periodNote = isPeriodActive ? `The covered period (<b>${esc(o.p)} ${year}</b>) does not close until <b>${esc(o.end)}</b>. ` : '';
    return `<div class="filing-modal-alert alert-early"><span class="alert-icon">⏳</span><div><strong>Early Filing Reminder</strong><p>${periodNote}It is currently early to file this return—the statutory deadline is still <b>${diffDays} days away</b> on <b>${esc(dueStr)}</b>. Ensure all transactions, withholding, and period ledgers are complete before submitting in advance.</p></div></div>`;
  }
}
function filingReversalHistoryHTML(k){
  if(!database?.getFilingReversals)return '';
  let rows=[];
  try{rows=database.getFilingReversals(k)||[];}catch{return ''}
  if(!rows.length)return '';
  return `<section class="filing-reversal-history"><strong>Previous filing reversals</strong><p>This history is retained even after the obligation is filed again.</p>${rows.map(row=>`<article><div><b>Marked unfiled</b><span>${esc(row.reversedAt)} · ${esc(row.reversedBy)}</span></div><p>${esc(row.reason)}</p><small>Previous filing: ${esc(row.filingDate)} · Reference ${esc(row.referenceNumber||'—')}</small></article>`).join('')}</section>`;
}
function confirmFilingReversal(k,o,parent,returnClientId){
  const confirmation=workspaceDialog();
  confirmation.classList.add('filing-reversal-dialog');
  confirmation.innerHTML=`<h2>Mark filing as unfiled?</h2><p>${esc(o.c.name)} · <strong>${esc(o.f.id)} ${esc(filingPeriodLabel(o.f,o.p,Number(k.split(':')[1])))}</strong></p><div class="filing-reversal-warning"><strong>This changes compliance progress.</strong><p>The obligation will return to Pending or Overdue based on its due date. The previous filing details, uploaded documents, and task assignment will remain available.</p></div><form id="filing-reversal-form"><label for="filing-reversal-reason">Reason for reversal</label><textarea id="filing-reversal-reason" name="reason" required minlength="10" maxlength="1000" placeholder="Explain why this filing must be marked as unfiled."></textarea><small>Required for the permanent audit history.</small><div class="modal-actions"><button type="button" class="btn" id="cancel-filing-reversal">Cancel</button><button class="btn danger" id="confirm-filing-reversal">Mark as unfiled</button></div></form>`;
  confirmation.querySelector('#cancel-filing-reversal').onclick=()=>dismissWorkspaceDialog(confirmation);
  confirmation.querySelector('#filing-reversal-form').onsubmit=e=>{
    e.preventDefault();
    const button=confirmation.querySelector('#confirm-filing-reversal'),reason=String(new FormData(e.target).get('reason')||'').trim();
    if(reason.length<10){notify('Explain the reversal reason using at least 10 characters.');return;}
    button.disabled=true;
    try{
      const result=database.reopenFiling(k,reason,databaseRevision);
      databaseRevision=result.revision;state.filings=result.filings;
      closeModal(confirmation,()=>closeModal(parent,()=>{
        if(returnClientId){
          const selector=document.querySelector('#modal');
          if(selector?.querySelector('#choose-client-filing'))closeModal(selector,()=>clientModal(returnClientId,true));
          else clientModal(returnClientId,true);
        }
      }));
      render();notify('Filing marked as unfiled. Progress and deadline status were updated.');
    }catch(error){button.disabled=false;notify('Filing not changed: '+error.message);try{restoreDatabase();render()}catch{}}
  };
  confirmation.showModal();
  confirmation.querySelector('#filing-reversal-reason').focus();
}
function fileModal(k,returnClientId){
  const o=obligations().find(item=>item.key===k);
  if(!o)return;
  const m=workspaceDialog(),initialDate=o.filing?.date||today;
  const dueYear=Number(o.due.slice(0,4)),nextYear=dueYear>year;
  m.innerHTML=`<h2>${o.filing?'Filing details':'Record filing'}</h2><p>${esc(o.c.name)}<br><strong>${o.f.id} · ${esc(filingPeriodLabel(o.f,o.p,year))}</strong> · Due ${o.due}</p>${nextYear?'<div class="filing-modal-alert alert-due-soon"><span class="alert-icon">⚠️</span><div><strong>Next-year due date</strong><p>This obligation belongs to the selected '+year+' filing year, but its due date falls in '+dueYear+'. It is shown for reference only and should be filed from the '+dueYear+' tax year.</p></div></div>':''}<div id="filing-alert-container">${filingAlertHTML(o,initialDate,!!o.filing)}</div>${filingReversalHistoryHTML(k)}<form id="filing-form"><label>Filing date</label><input type="date" name="date" required max="${today}" value="${initialDate}"><label>Confirmation / reference number</label><input name="reference" required value="${esc(o.filing?.reference||'')}" placeholder="Enter submission reference"><label>Remarks</label><input name="remarks" value="${esc(o.filing?.remarks||'')}" placeholder="Optional notes"><div class="filing-document-section"><label for="filing-document">Document (optional)</label><input id="filing-document" type="file" accept="application/pdf,image/png,image/jpeg,image/webp,.pdf,.png,.jpg,.jpeg,.webp" ${window.taxguardDB?.saveClientDocument?'':'disabled'}><small>Attach a PDF, PNG, JPEG, or WebP copy, up to 5 MB. It saves only when you confirm the filing.</small></div><div class="modal-actions">${o.filing&&isAdministrator()&&database?.reopenFiling?'<button type="button" class="btn danger" id="mark-filing-unfiled">Mark as unfiled</button>':''}<button type="button" class="btn" id="cancel">Cancel</button><button class="btn primary" ${nextYear?'disabled':''}>Save filing</button></div></form>`;
  m.showModal();
  const dateInput=m.querySelector('#filing-form input[name="date"]'),alertContainer=m.querySelector('#filing-alert-container');
  dateInput?.addEventListener('input',()=>{alertContainer.innerHTML=filingAlertHTML(o,dateInput.value,!!o.filing);});
  m.querySelector('#cancel').onclick=()=>closeModal(m);
  m.querySelector('#mark-filing-unfiled')?.addEventListener('click',()=>confirmFilingReversal(k,o,m,returnClientId));
  m.querySelector('#filing-form').onsubmit=async e=>{
    e.preventDefault();
    if(nextYear){notify('Switch to tax year '+dueYear+' before recording this filing.');return;}
    const form=e.target,file=form.querySelector('#filing-document').files[0];
    let attachment=null;
    if(file){
      if(file.size>5*1024*1024){notify('Document must be 5 MB or less.');return;}
      if(!['application/pdf','image/png','image/jpeg','image/webp'].includes(file.type)){notify('Choose a PDF, PNG, JPEG, or WebP document.');return;}
      try{
        const base64=await new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(String(reader.result).split(',')[1]);reader.onerror=()=>reject(Error('Could not read document.'));reader.readAsDataURL(file);});
        attachment={filename:file.name,mime:file.type,base64};
      }catch(error){notify(error.message);return;}
    }
    const data=new FormData(form);
    confirmFiling(k,o,{date:String(data.get('date')),reference:String(data.get('reference')),remarks:String(data.get('remarks'))},m,returnClientId,attachment);
  };
}
render();

const basicDeadlineModal=deadlineModal;
deadlineModal=function(id){const f=forms.find(x=>x.id===id),m=document.querySelector('#modal');if(!f)return; m.innerHTML=`<h2>${esc(f.id)}</h2><p>${esc(f.name)}</p><form id="schedule-form"><div class="schedule-edit-list">${f.periods.map((p,i)=>`<div class="schedule-edit-row"><span class="schedule-period">${esc(p)}</span><input type="hidden" name="period" value="${esc(p)}"><input type="date" name="date" value="${esc(f.dates[i]||due(f,p,year))}" aria-label="Due date"></div>`).join('')}</div><div class="modal-actions"><button type="button" class="btn" id="cancel">Cancel</button><button class="btn primary">Save schedule</button></div></form>`;m.showModal();m.querySelector('#cancel').onclick=()=>closeModal(m);m.querySelector('#schedule-form').onsubmit=e=>{e.preventDefault();const fd=new FormData(e.target),periods=fd.getAll('period'),dates=fd.getAll('date');f.periods=periods;f.dates=dates;saveForms();closeModal(m);render();notify('Schedule updated.')}};
deadlineModal=function(id,reuse=false){
  const f=forms.find(x=>x.id===id);if(!f)return;
  const m=workspaceDialog(reuse);
  m.innerHTML=`<h2>${esc(f.id)}</h2><p>${esc(f.name)}</p><div class="schedule-edit-list">${f.periods.map(p=>`<div class="schedule-edit-row"><span class="schedule-period">${esc(p)}</span><span class="schedule-date">${esc(due(f,p,year))}</span></div>`).join('')}</div><div class="modal-actions"><button type="button" class="btn" id="cancel">Close</button>${isAdministrator()?'<button type="button" class="btn primary" id="edit-schedule">Edit schedule</button>':''}</div>`;
  m.showModal();
  m.querySelector('#cancel').onclick=()=>closeModal(m);
  m.querySelector('#edit-schedule')?.addEventListener('click',()=>{
    const editor=workspaceDialog();
    editor.innerHTML=`<h2>Edit ${esc(f.id)} schedule</h2><form id="schedule-form"><div class="schedule-edit-list">${f.periods.map(p=>`<div class="schedule-edit-row"><span class="schedule-period">${esc(p)}</span><input type="hidden" name="period" value="${esc(p)}"><input type="date" name="date" value="${esc(due(f,p,year))}"></div>`).join('')}</div><div class="modal-actions"><button type="button" class="btn" id="cancel-edit">Cancel</button><button class="btn primary">Save schedule</button></div></form>`;
    editor.querySelector('#cancel-edit').onclick=()=>dismissWorkspaceDialog(editor);
    editor.querySelector('#schedule-form').onsubmit=e=>{
      e.preventDefault();
      const d=new FormData(e.target),periods=d.getAll('period').map(p=>p.trim()),dates=d.getAll('date');
      if(periods.some((p,i)=>p!==f.periods[i])){notify('Period names cannot change once schedules are used.');return;}
      f.overrides=f.overrides||{};f.overrides[year]=Object.fromEntries(periods.map((p,i)=>[p,dates[i]]));
      try{saveForms();}catch{return;}
      closeModal(editor,()=>deadlineModal(id,true));render();notify('Schedule updated.');
    };
    editor.showModal();
  });
};

// Deadline management controls.
const originalDeadlineCards=deadlines;
deadlines=function(){return heading('Deadline reference','A shared reference for forms, covered periods, and filing schedules.')+`<div class="deadline-grid">${forms.map(f=>`<button class="deadline-card" data-deadline="${f.id}"><div class="card-code">${f.id}</div><h2>${esc(f.name)}</h2><div class="card-meta"><span>${f.frequency||(f.periods[0]==='Annual'?'Annual':f.id==='1601-C'?'Monthly':'Quarterly')}</span><span>${f.periods.length} periods</span></div><div class="card-periods">${f.periods.slice(0,5).join(' · ')}${f.periods.length>5?' · …':''}</div><span class="card-link">View schedule →</span>${isAdministrator()?`<span class="card-edit" data-edit-deadline="${f.id}">Edit</span>`:''}</button>`).join('')}</div>${calendarRulesPanel()}`};
const priorBind=bind;bind=function(){priorBind();document.querySelector('#add-deadline')?.addEventListener('click',()=>deadlineEditModal());document.querySelectorAll('[data-edit-deadline]').forEach(b=>b.onclick=e=>{e.stopPropagation();deadlineEditModal(b.dataset.editDeadline)})};
function deadlineEditModal(id){
  const f=forms.find(x=>x.id===id)||{id:'',name:'',periods:['Q1'],dates:['04-30']},m=document.querySelector('#modal');
  const standard=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec','Q1','Q2','Q3','Q4','Annual'];
  const choices=[...new Set([...f.periods,...standard])];
  m.innerHTML=`<h2>${id?'Edit deadline':'Add deadline'}</h2><form id="deadline-form"><label>Form code</label><input name="id" required value="${esc(f.id)}" ${id?'readonly':''}><label>Description</label><input name="name" required value="${esc(f.name)}"><label>Covered periods</label><div class="period-term-choices">${choices.map(term=>`<label><input type="checkbox" name="periods" value="${esc(term)}" ${f.periods.includes(term)?'checked':''}>${esc(term)}</label>`).join('')}</div><label>Due dates (comma separated, in selected period order)</label><input name="dates" required value="${esc(f.dates.join(', '))}"><div class="modal-actions"><button type="button" class="btn" id="cancel">Cancel</button><button class="btn primary">Save deadline</button></div></form>`;
  m.showModal();m.querySelector('#cancel').onclick=()=>closeModal(m);
  m.querySelector('#deadline-form').onsubmit=e=>{
    e.preventDefault();
    const d=new FormData(e.target),periods=d.getAll('periods'),dates=String(d.get('dates')).split(',').map(value=>value.trim());
    if(!periods.length||periods.length!==dates.length){notify('Select periods and provide one due date for each.');return;}
    const v={id:String(d.get('id')).trim(),name:String(d.get('name')).trim(),periods,dates},i=forms.findIndex(x=>x.id===id);
    if(i<0)forms.push(v);else forms[i]=v;
    try{saveForms();}catch{return;}
    closeModal(m);render();notify('Deadline saved.');
  };
}
render();

// Card-based deadline reference with detail modal.
const originalDeadlines=deadlines;
deadlines=function(){return heading('Deadline reference','A shared reference for forms, covered periods, and filing schedules.')+`<div class="deadline-grid">${forms.map(f=>`<button class="deadline-card" data-deadline="${f.id}"><div class="card-code">${f.id}</div><h2>${esc(f.name)}</h2><div class="card-meta"><span>${f.frequency||(f.periods[0]==='Annual'?'Annual':f.id==='1601-C'?'Monthly':'Quarterly')}</span><span>${f.periods.length} periods</span></div><div class="card-periods">${f.periods.slice(0,5).join(' · ')}${f.periods.length>5?' · …':''}</div><span class="card-link">View schedule →</span></button>`).join('')}</div>`};
const originalBind=bind;
bind=function(){originalBind();document.querySelectorAll('.client-row').forEach(r=>r.onclick=e=>{clientModal(+r.dataset.client)});document.querySelectorAll('.recent-client-row').forEach(r=>r.onclick=()=>{query=state.clients.find(c=>c.id===+r.dataset.client)?.name||'';page='clients';render();clientModal(+r.dataset.client)});document.querySelectorAll('[data-deadline]').forEach(b=>b.onclick=()=>deadlineModal(b.dataset.deadline));const form=document.querySelector('#client-form');if(form&&form.querySelector){const checks=form.querySelector('.checks');if(checks){const labels=[...checks.querySelectorAll('label')];const button=document.createElement('button');button.type='button';button.className='form-picker-btn';button.textContent='Select required forms';const pills=document.createElement('div');pills.className='selected-pills';const popup=document.createElement('div');popup.className='form-picker-popup';popup.innerHTML='<div class="picker-head"><strong>Select required forms</strong><button type="button" class="picker-close">×</button></div><div class="picker-options"></div><button type="button" class="btn primary picker-done">Done</button>';const options=popup.querySelector('.picker-options');labels.forEach(label=>options.appendChild(label.cloneNode(true)));const update=()=>{pills.innerHTML='';labels.forEach((label,i)=>{if(label.querySelector('input').checked){const pill=document.createElement('span');pill.className='form-pill';pill.textContent=label.textContent.trim();const x=document.createElement('button');x.type='button';x.textContent='×';x.onclick=()=>{label.querySelector('input').checked=false;options.querySelectorAll('input')[i].checked=false;update()};pill.appendChild(x);pills.appendChild(pill)}})};button.onclick=()=>popup.classList.add('open');popup.querySelector('.picker-close').onclick=()=>popup.classList.remove('open');popup.querySelector('.picker-done').onclick=()=>{options.querySelectorAll('input').forEach((input,i)=>labels[i].querySelector('input').checked=input.checked);update();popup.classList.remove('open')};checks.style.display='none';checks.before(button,pills);const mDialog=document.querySelector('#modal');(mDialog?.open?mDialog:document.body).appendChild(popup);update()}const tinInput=form.querySelector('[name="tin"]');if(tinInput){tinInput.inputMode='numeric';tinInput.maxLength=15;tinInput.oninput=()=>{const digits=tinInput.value.replace(/\D/g,'').slice(0,12);tinInput.value=digits.replace(/(\d{3})(?=\d)/g,'$1-')}}const previous=form.onsubmit;form.onsubmit=function(e){const d=new FormData(form),tin=String(d.get('tin')||'').trim(),start=String(d.get('start')||''),selected=d.getAll('forms');let error='';if(!/^\d{3}-\d{3}-\d{3}-\d{3}$/.test(tin))error='TIN must use the format 000-000-000-000.';else if(state.clients.some(c=>c.tin===tin&&c.name!==d.get('name')))error='This TIN is already registered.';else if(!selected.length)error='Select at least one required form.';else if(start>today)error='Start of filing cannot be after today.';if(error){e.preventDefault();notify(error);return false}return previous.call(this,e)}}};
function deadlineModal(id){let f=forms.find(x=>x.id===id),m=document.querySelector('#modal');m.innerHTML=`<h2>${f.id}</h2><p>${esc(f.name)}</p><div class="modal-schedule">${f.periods.map(p=>`<div><strong>${p}</strong><span>${due(f,p,year)}</span></div>`).join('')}</div><div class="modal-actions"><button class="btn primary" id="close-deadline">Close</button></div>`;m.showModal();document.querySelector('#close-deadline').onclick=()=>closeModal(m)}
render();

function clientTrendChart(){
  const starts=state.clients.map(c=>Number(c.start.slice(0,4))).filter(y=>Number.isFinite(y)&&y>0&&y<=year);
  const first=Math.min(year-4,...starts);
  const points=Array.from({length:year-first+1},(_,i)=>{const y=first+i;return {year:y,count:starts.filter(start=>start<=y).length}});
  const max=Math.max(4,...points.map(p=>p.count)),step=Math.max(1,Math.ceil(max/4)),top=step*4;
  const x=i=>52+i*876/(points.length-1),y=n=>204-n*164/top;
  const coords=points.map((p,i)=>`${x(i)},${y(p.count)}`).join(' ');
  const summary=points.map(p=>`${p.year}: ${p.count} clients`).join('; ');
  return `<div class="panel client-trend"><div class="panel-head"><div><h2>Clients over time</h2><p>Cumulative client count by Start of Filing year · Through ${year}</p></div><span class="subtle">${points.at(-1).count} CLIENTS</span></div><div class="panel-body"><svg viewBox="0 0 960 248" role="img" aria-labelledby="client-trend-title client-trend-desc"><title id="client-trend-title">Clients over time</title><desc id="client-trend-desc">${summary}. Includes all client statuses.</desc>${Array.from({length:5},(_,i)=>{let n=i*step;return `<line x1="52" y1="${y(n)}" x2="928" y2="${y(n)}" stroke="#e9eef4"/><text x="36" y="${y(n)+4}" text-anchor="end">${n}</text>`}).join('')}<polygon points="52,204 ${coords} 928,204" fill="#eef4fe"/><polyline points="${coords}" fill="none" stroke="#4b84e5" stroke-width="3" stroke-linejoin="round"/>${points.map((p,i)=>`<g><circle cx="${x(i)}" cy="${y(p.count)}" r="5" fill="#4b84e5" stroke="white" stroke-width="2"><title>${p.year}: ${p.count} clients</title></circle><text x="${x(i)}" y="${y(p.count)-13}" text-anchor="middle" class="trend-value">${p.count}</text>${i%Math.max(1,Math.ceil(points.length/10))===0||i===points.length-1?`<text x="${x(i)}" y="231" text-anchor="middle">${p.year}</text>`:''}</g>`).join('')}</svg><div class="subtle">Includes all client statuses. Counts reflect filing start dates, not account creation dates.</div></div></div>`;
}
function openPulloutDialog(id,parent){
  const client=state.clients.find(c=>c.id===id);
  if(!client||client.status==='Pulled out')return;
  const earliest=client.serviceHistory?.at(-1)?.restart||client.start;
  const dialog=document.createElement('dialog');
  dialog.className='pullout-dialog';
  dialog.innerHTML=`<h2>Pull out ${esc(client.name)}?</h2><p>Set the last day of service. Earlier filings remain available, and obligations for periods ending after this date stop appearing.</p><form id="pullout-form"><label for="pullout-date">Last day of service</label><input id="pullout-date" name="date" type="date" min="${esc(earliest)}" max="${today}" value="${today}" required><div class="modal-actions"><button type="button" class="btn" id="cancel-pullout">Cancel</button><button class="btn primary">Confirm pullout</button></div></form>`;
  document.body.append(dialog);
  const dismiss=()=>closeModal(dialog,()=>dialog.remove());
  dialog.querySelector('#cancel-pullout').onclick=dismiss;
  dialog.querySelector('#pullout-form').onsubmit=e=>{
    e.preventDefault();
    const date=e.target.elements.date.value;
    if(date<earliest||date>today){notify('Choose a valid last day of service.');return;}
    const previous=state.clients.slice(),index=state.clients.findIndex(c=>c.id===id);
    state.clients[index]={...client,status:'Pulled out',pulledOutAt:date,serviceHistory:[...(client.serviceHistory||[]),{end:date,restart:null}]};
    try{save();}catch{if(!database)state.clients=previous;return;}
    dismiss();if(parent?.open)closeModal(parent);render();notify('Client moved to PULLOUT. Historical records are retained.');
  };
  dialog.showModal();
}
function openPullinDialog(id,parent){
  const client=state.clients.find(c=>c.id===id);
  if(!client||client.status!=='Pulled out')return;
  const earliest=client.pulledOutAt;
  const dialog=document.createElement('dialog');
  dialog.className='pullin-dialog';
  dialog.innerHTML=`<h2>Pull in ${esc(client.name)}?</h2><p>Choose the first day of resumed service. You can use the pullout date to correct a same-day pullout; any earlier service gap stays in history.</p><form id="pullin-form"><label for="pullin-date">First day of resumed service</label><input id="pullin-date" name="date" type="date" min="${earliest}" max="${today}" value="${today}" required><div class="modal-actions"><button type="button" class="btn" id="cancel-pullin">Cancel</button><button class="btn primary">Confirm pull in</button></div></form>`;
  document.body.append(dialog);
  const dismiss=()=>closeModal(dialog,()=>dialog.remove());
  dialog.querySelector('#cancel-pullin').onclick=dismiss;
  dialog.querySelector('#pullin-form').onsubmit=e=>{
    e.preventDefault();
    const date=e.target.elements.date.value;
    if(date<earliest||date>today){notify('Choose a valid restart date.');return;}
    const history=(client.serviceHistory?.length?client.serviceHistory:[{end:client.pulledOutAt,restart:null}]).map(interval=>({...interval}));
    history.at(-1).restart=date;
    const previous=state.clients.slice(),index=state.clients.findIndex(c=>c.id===id);
    state.clients[index]={...client,status:'Active',pulledOutAt:undefined,serviceHistory:history};
    try{save();}catch{if(!database)state.clients=previous;return;}
    dismiss();if(parent?.open)closeModal(parent);render();notify('Client returned to active service. The earlier pullout remains in history.');
  };
  dialog.showModal();
}
function clientModal(id,reuse=false){
  const original=state.clients.find(x=>x.id===id),c=original&&clientForYear(original),m=workspaceDialog(reuse);
  if(!c)return;
  m.dataset.clientId=id;

  const allObs=obligations();
  const clientObs=allObs.filter(o=>o.c.id===c.id);
  const total=clientObs.length;
  const filed=clientObs.filter(o=>o.filing).length;
  const overdue=clientObs.filter(o=>!o.filing&&o.due<today).length;
  const pending=total-filed-overdue;
  const pct=total?Math.round((filed/total)*100):0;
  const pulledOut=c.status==='Pulled out',annualStatus=pulledOut?'Pulled out':status(c,allObs);
  const inheritedReviewNotice=c.reviewReason?`<div class="banner"><strong>Year review required</strong><p>${esc(c.reviewReason)} Use Edit client to complete this year's requirements. Progress below covers only the currently assigned forms.</p></div>`:'';
  const allocationNotice=c.allocationReviewStatus==='reviewed'?`<div class="allocation-client-review reviewed"><strong>Form allocation reviewed</strong><span>${esc(c.allocationReviewedBy)} · ${esc(c.allocationReviewedAt)} · ${esc(c.allocationRegistrationReference)}</span></div>`:`<div class="allocation-client-review needs-review"><strong>Form allocation needs review</strong><span>An administrator must verify the registration details and required forms for ${year}.</span></div>`;
  const reviewNotice=inheritedReviewNotice+allocationNotice;

  const clientForms=forms.filter(f=>c.forms.includes(f.id));
  const formBreakdown=clientForms.map(f=>{
    const fObs=clientObs.filter(o=>o.f.id===f.id);
    return {
      form:f,
      obs:fObs,
      filed:fObs.filter(o=>o.filing).length,
      total:fObs.length
    };
  }).filter(row=>!pulledOut||row.total>0);

  m.innerHTML=`<div class="client-modal-wrap">
    <div class="client-modal-header">
      <div>
        <h2>${esc(c.name)}</h2>
        <p class="client-modal-sub">${esc(c.type)} · ${esc(c.tax)}</p>
      </div>
      <div>${badge(c.status)}</div>
    </div>
    <div class="client-detail-grid">
      <div><small>TIN</small><strong>${esc(c.tin)}</strong></div>
      <div><small>Email</small><strong>${esc(c.email||'Not provided')}</strong></div>
      <div><small>Start of filing</small><strong>${esc(c.start)}</strong></div>
      <div><small>Required forms</small><strong>${c.forms.map(esc).join(', ')}</strong></div>
      <div><small>${year} Annual status</small><strong>${badge(annualStatus)}</strong></div>
    </div>
    <div class="client-progress-card">
      ${reviewNotice}
      <div class="client-progress-header">
        <div>
          <strong>${year} Compliance Progress</strong>
          <small class="subtle">${filed} of ${total} ${pulledOut?'applicable obligations filed through pullout':'obligations filed'}</small>
        </div>
        <span class="client-progress-pct ${pulledOut?'pulled-out-label':''}">${pulledOut?'Pulled out':pct+'%'}</span>
      </div>
      <div class="track" style="margin:8px 0 12px;height:7px;">
        <div class="fill" style="width:${pct}%;background:${pct===100?'#16866b':'#2766db'};"></div>
      </div>
      <div class="client-progress-stats">
        <span class="progress-pill filed">✓ ${filed} Filed</span>
        ${pending>0?`<span class="progress-pill pending">◷ ${pending} Pending</span>`:''}
        ${overdue>0?`<span class="progress-pill overdue">! ${overdue} Overdue</span>`:''}
      </div>
      ${total>0?`<div class="client-obligations-list">
        ${formBreakdown.map(fb=>`
          <div class="client-form-row">
            <div class="client-form-meta">
              <strong>${esc(fb.form.id)}</strong>
              <small>${esc(fb.form.name.split(' · ')[0])}</small>
              <span class="subtle form-ratio">${fb.filed}/${fb.total}</span>
            </div>
            <div class="period-badges-row">
              ${fb.obs.map(o=>{
                if(o.filing){
                  return `<span class="period-badge complete" title="Filed on ${esc(o.filing.date)}${o.filing.reference?' · Ref: '+esc(o.filing.reference):''}">✓ ${esc(o.p)}</span>`;
                }else if(o.due<today){
                  return `<span class="period-badge overdue" title="Overdue · Due ${esc(o.due)}">! ${esc(o.p)}</span>`;
                }else{
                  return `<span class="period-badge pending" title="Due ${esc(o.due)}">${esc(o.p)}</span>`;
                }
              }).join('')}
            </div>
          </div>
        `).join('')}
      </div>`:`<div class="empty" style="padding:15px 0;">${year<Number(c.start.slice(0,4))?`Service begins in ${esc(c.start)}; earlier years have no filing obligations.`:pulledOut?`No applicable filing periods remain after service ended on ${esc(c.pulledOutAt||'the pullout date')}.`:`No obligations scheduled for ${year}. Review required forms if this is unexpected.`}</div>`}
    </div>
    <div class="modal-actions">
      <button class="btn" id="close-client">Close</button>
      <button class="btn" id="client-year-history">Year history</button>
      <button class="btn" id="client-documents">Documents</button>
      ${pulledOut?`<span class="subtle">Pulled out ${esc(c.pulledOutAt||'')}</span><button class="btn primary" id="pullin-client">Pull in</button>`:`<button class="btn" id="pullout-client">Pull out</button>
      <button class="btn primary" id="record-client-filing" ${clientObs.some(o=>!o.filing)?'':'disabled'}>Record filing</button>
      <button class="btn primary" id="edit-client-detail">Edit client</button>`}
    </div>
  </div>`;
  m.showModal();
  m.querySelector('#close-client').onclick=()=>closeModal(m);
  m.querySelector('#client-documents').onclick=()=>openClientDocuments(id,m);
  m.querySelector('#pullout-client')?.addEventListener('click',()=>openPulloutDialog(id,m));
  m.querySelector('#pullin-client')?.addEventListener('click',()=>openPullinDialog(id,m));
  m.querySelector('#client-year-history').onclick=()=>{
    if(document.querySelector('#year-history-dialog'))return;
    const history=document.createElement('dialog');
    history.id='year-history-dialog';
    history.setAttribute('aria-labelledby','year-history-title');
    const startYear=Number(String(original.start||'').slice(0,4));
    const years=[...new Set([year,...Object.keys(original.yearProfiles||{}).map(Number),...Object.keys(state.filings).filter(k=>k.startsWith(id+':')).map(k=>Number(k.split(':')[1]))])].filter(y=>!Number.isInteger(startYear)||!startYear||y>=startYear).sort((a,b)=>b-a);
    const fiveYears=clientFiveYearSummary(id,year);
    history.innerHTML=`<h2 id="year-history-title">${esc(c.name)} — Year history</h2><p>${fiveYears.length?`Compliance summary from ${fiveYears[0].year} through ${year}. Select a year to view its details.`:`No filing history before ${startYear}.`}${startYear>year-4?` Earlier years are omitted because service began in ${esc(original.start)}.`:''}${pulledOut?' Unfiled periods outside the service dates are excluded; earlier filed records remain available.':''}</p>
      <div class="table-scroll"><table><thead><tr><th>Tax year</th><th>Filed</th><th>Obligations</th><th>Status</th></tr></thead><tbody>${fiveYears.map(row=>`<tr><td>${row.year}</td><td>${row.filed}</td><td>${row.total}</td><td>${badge(row.status)}</td></tr>`).join('')}</tbody></table></div><button type="button" class="btn secondary" id="export-five-year" ${fiveYears.length?'':'disabled'}>Export history summary</button>
      <div class="selected-pills">${years.map(y=>`<button type="button" class="btn" data-history-year="${y}">${y}${original.yearProfiles?.[y]?' · Configured':''}</button>`).join('')}</div>
      <div class="modal-actions"><button type="button" class="btn" id="back-history">Back</button></div>`;
    const dismiss=()=>{
      closeModal(history,()=>history.remove());
      m.removeEventListener('close',dismiss);
      if(m.open)m.querySelector('#client-year-history')?.focus();
    };
    history.addEventListener('cancel',e=>{e.preventDefault();dismiss();});
    m.addEventListener('close',dismiss,{once:true});
    history.querySelector('#back-history').onclick=dismiss;
    history.querySelector('#export-five-year').onclick=()=>exportToExcel(`${c.name}-year-history`,['Tax year','Filed','Obligations','Status'],fiveYears.map(row=>[row.year,row.filed,row.total,row.status]));
    history.querySelectorAll('[data-history-year]').forEach(button=>button.onclick=()=>{
      const selected=Number(button.dataset.historyYear);
      dismiss();year=selected;render();clientModal(id,true);
      m.querySelector('#client-year-history')?.focus();
    });
    document.body.append(history);
    history.showModal();
  };
  m.querySelector('#record-client-filing')?.addEventListener('click',()=>chooseClientFiling(id));
  m.querySelector('#edit-client-detail')?.addEventListener('click',()=>editClient(id));
}
function settings(){const current=localStorage.getItem('taxguard-theme')||'blue';return heading('Settings','Personalize the TaxGuard workspace.','')+`<div class="panel settings-panel"><div class="panel-head"><div><h2>Color theme</h2><p>Choose the appearance used across the system.</p></div></div><div class="theme-options">${[['blue','Default blue'],['navy','Dark navy'],['green','Forest green'],['purple','Soft purple']].map(([v,l])=>`<button class="theme-option ${current===v?'active':''}" data-theme="${v}"><span class="theme-swatch ${v}"></span><span>${l}</span>${current===v?'<b>✓</b>':''}</button>`).join('')}</div></div>`}
document.addEventListener('click',e=>{const b=e.target.closest('.theme-option[data-theme]');if(!b)return;const chosen=b.dataset.theme,m=document.querySelector('#modal'),label=b.querySelector('span:last-of-type')?.textContent||chosen;m.innerHTML=`<h2>Apply color theme?</h2><p>Change the workspace appearance to <strong>${label}</strong>?</p><div class="modal-actions"><button class="btn" id="cancel-theme">Cancel</button><button class="btn primary" id="apply-theme">Apply theme</button></div>`;m.showModal();m.querySelector('#cancel-theme').onclick=()=>closeModal(m);m.querySelector('#apply-theme').onclick=()=>{localStorage.setItem('taxguard-theme',chosen);document.body.dataset.theme=chosen;document.documentElement.style.setProperty('--blue',{blue:'#2766db',navy:'#4776b8',green:'#16866b',purple:'#7656c7',orange:'#e67e22',red:'#d9534f'}[chosen]||'#2766db');closeModal(m);setTimeout(()=>{render();notify('Theme updated.')},180)}});document.body.dataset.theme=localStorage.getItem('taxguard-theme')||'blue';document.documentElement.style.setProperty('--blue',{blue:'#2766db',navy:'#4776b8',green:'#16866b',purple:'#7656c7',orange:'#e67e22',red:'#d9534f'}[localStorage.getItem('taxguard-theme')||'blue']||'#2766db');render();
document.addEventListener("click",e=>{const n=e.target.closest("nav button[data-page=\"settings\"]");if(n){e.preventDefault();go("settings")}});
settings=function(){const c=localStorage.getItem('taxguard-theme-color')||'#2766db';return heading('Settings','Personalize the TaxGuard workspace.','')+'<div class="panel settings-panel"><div class="panel-head"><div><h2>Color theme</h2><p>Choose a custom workspace accent color.</p></div></div><div class="color-picker-wrap"><button type="button" class="btn primary" id="choose-color">Choose color theme</button><strong>'+c.toUpperCase()+'</strong></div></div>'};
document.addEventListener('click',e=>{if(!e.target.closest('#choose-color'))return;const m=document.querySelector('#modal');m.innerHTML='<h2>Choose color</h2><p>Select a workspace accent color.</p><input class="color-wheel" id="theme-color" type="color" value="'+(localStorage.getItem('taxguard-theme-color')||'#2766db')+'"><div class="modal-actions"><button class="btn" id="cancel-color">Cancel</button><button class="btn primary" id="apply-color">Confirm theme</button></div>';m.showModal();m.querySelector('#cancel-color').onclick=()=>closeModal(m);m.querySelector('#apply-color').onclick=()=>{const color=m.querySelector('#theme-color').value;localStorage.setItem('taxguard-theme-color',color);document.documentElement.style.setProperty('--blue',color);closeModal(m);setTimeout(()=>{render();notify('Theme updated.')},180)}});
settings=function(){const current=localStorage.getItem('taxguard-theme-color')||'#2766db';return heading('Settings','Personalize the TaxGuard workspace.','')+`<div class="panel settings-panel"><div class="panel-head"><div><h2>Color theme</h2><p>Choose a custom workspace accent color.</p></div></div><div class="color-picker-wrap"><input class="color-wheel" id="theme-color" type="color" value="${current}"><div><strong id="color-value">${current.toUpperCase()}</strong><p>Click the color wheel to choose a color.</p></div></div></div>`}
settings=function(){const c=localStorage.getItem('taxguard-theme-color')||'#2766db';return heading('Settings','Personalize the TaxGuard workspace.','')+`<div class="panel settings-panel"><div class="panel-head"><div><h2>Color theme</h2><p>Choose a custom workspace accent color.</p></div></div><div class="color-picker-wrap"><button type="button" class="btn primary" id="choose-color">Choose color theme</button><strong>${c.toUpperCase()}</strong></div></div>`};render();
settings=function(){return heading('Settings','System preferences and configuration.','')+`<div class="panel settings-panel"><div class="panel-head"><div><h2>Settings</h2><p>Additional system settings will be available here.</p></div></div><div class="empty">No settings configured yet.</div></div>`};render();
settings=function(){const c=localStorage.getItem('taxguard-theme-color')||'#2766db';return heading('Settings','Personalize the TaxGuard workspace.','')+`<div class="panel settings-panel"><div class="panel-head"><div><h2>Color theme</h2><p>Choose a custom workspace accent color.</p></div></div><div class="color-picker-wrap"><button type="button" class="btn primary" id="choose-color">Choose color</button><strong>${c.toUpperCase()}</strong></div></div>`};render();
settings=function(){const current=document.body.dataset.theme||'blue';return heading('Settings','Personalize the TaxGuard workspace.','')+`<div class="settings-grid"><div class="panel settings-panel"><div class="panel-head"><div><h2>Color theme</h2><p>Choose a preset workspace accent color.</p></div></div><div class="theme-options">${[['blue','Blue'],['navy','Navy'],['green','Green'],['purple','Purple'],['orange','Orange'],['red','Red']].map(([v,l])=>`<button class="theme-option ${current===v?'active':''}" data-theme="${v}"><span class="theme-swatch ${v}"></span><span>${l}</span>${current===v?'<b>✓</b>':''}</button>`).join('')}</div></div></div>`};render();
document.addEventListener('input',e=>{if(e.target.id!=='legacy-theme-color')return;const color=e.target.value,m=document.querySelector('#modal');m.innerHTML=`<h2>Apply color theme?</h2><p>Use <strong>${color.toUpperCase()}</strong> as the workspace accent?</p><div class="modal-actions"><button class="btn" id="cancel-theme">Cancel</button><button class="btn primary" id="apply-theme">Apply theme</button></div>`;m.showModal();m.querySelector('#cancel-theme').onclick=()=>closeModal(m);m.querySelector('#apply-theme').onclick=()=>{localStorage.setItem('taxguard-theme-color',color);document.documentElement.style.setProperty('--blue',color);closeModal(m);notify('Theme updated.')}});
render();
document.addEventListener("click",e=>{const b=e.target.closest(".theme-option[data-theme]");if(!b)return;const m=document.querySelector("#modal"),colors={blue:"#2766db",navy:"#4776b8",green:"#16866b",purple:"#7656c7",orange:"#e67e22",red:"#d9534f"};setTimeout(()=>m.style.setProperty("--blue",colors[b.dataset.theme]||colors.blue),0)});

// Authentication and Login Landing Page
function getStoredAuth(){
  try{
    // Auth only lives in sessionStorage for active session. Every app exit signs out the user.
    localStorage.removeItem('taxguard_auth');
    const s=sessionStorage.getItem('taxguard_auth');
    return s?JSON.parse(s):null;
  }catch{return null;}
}
function getUserInitials(name){
  if(!name)return 'TG';
  const str=String(name).trim();
  const parts=str.split(/[\s._-]+/).filter(Boolean);
  if(parts.length>=2){
    if(parts[0].length>=2&&/^[A-Z]+$/.test(parts[0])){
      return parts[0].slice(0,2);
    }
    return (parts[0][0]+parts[1][0]).toUpperCase();
  }
  const uppers=str.match(/[A-Z]/g);
  if(uppers&&uppers.length>=2){
    return (uppers[0]+uppers[1]).toUpperCase();
  }
  return str.slice(0,2).toUpperCase();
}
function setUserAvatarSlot(element,username,photo){
  if(!element)return;
  element.title=`Signed in as ${username}`;
  element.replaceChildren();
  if(typeof photo==='string'&&/^data:image\/(png|jpeg|webp);base64,[a-zA-Z0-9+/]+={0,2}$/.test(photo)){
    const img=document.createElement('img');img.src=photo;img.alt=`${username} profile picture`;
    element.append(img);element.classList.add('has-user-photo');
  }else{
    element.textContent=getUserInitials(username);element.classList.remove('has-user-photo');
  }
}
function setAuthState(loggedIn,authInfo,animate=false){
  if(loggedIn){
    const comp=authInfo?.company||'TaxGuard';
    const firmEl=document.querySelector('.firm .firm-info');
    if(firmEl)firmEl.innerHTML=`${esc(comp)}<small>Compliance team</small>`;
    const loginDisplay=document.querySelector('#login-company-display');
    if(loginDisplay)loginDisplay.textContent=comp;
    const headerAvatar=document.querySelector('.header-right .avatar');
    if(headerAvatar&&authInfo?.username){
      setUserAvatarSlot(headerAvatar,authInfo.username,authInfo.profile_photo);
    }
    window.refreshCompanyProfile?.();

    if(animate){
      const landing=document.querySelector('#login-landing');
      document.body.classList.add('auth-transitioning');
      document.body.classList.add('logged-in');
      landing?.classList.add('slide-fade-out');
      setTimeout(()=>{
        document.body.classList.remove('logged-out');
        document.body.classList.remove('auth-transitioning');
        landing?.classList.remove('slide-fade-out');
      },480);
    }else{
      document.body.classList.remove('logged-out');
      document.body.classList.add('logged-in');
    }
  }else{
    document.body.classList.remove('logged-in');
    document.body.classList.add('logged-out');
  }
}
function showAuthenticationMode(needsSetup){
  const login=document.querySelector('#login-form'),setup=document.querySelector('#setup-form');
  if(!login||!setup)return;
  login.hidden=needsSetup;setup.hidden=!needsSetup;
  const title=document.querySelector('#auth-panel-title'),description=document.querySelector('#auth-panel-description');
  if(title)title.textContent=needsSetup?'Set Up TaxGuard':'Sign In to Workspace';
  if(description)description.textContent=needsSetup?'Create the first administrator account for this workstation.':'Authenticate with your company workstation credentials to continue.';
  (needsSetup?document.querySelector('#setup-company'):document.querySelector('#login-username'))?.focus();
}
function authenticationStatus(){
  if(database?.authStatus)return database.authStatus();
  let users=[];try{users=JSON.parse(localStorage.getItem('taxguard_users')||'[]');}catch{}
  return {needsSetup:users.length===0,company:users[0]?.company_name||'TaxGuard'};
}
function setupFirstAdministrator(data){
  if(database?.setupAdministrator)return database.setupAdministrator(data);
  const status=authenticationStatus();
  if(!status.needsSetup)throw Error('Administrator setup has already been completed.');
  const users=[{id:1,username:data.username,company_name:data.company_name,role:'Admin',is_active:1,password:data.password}];
  localStorage.setItem('taxguard_users',JSON.stringify(users));
  localStorage.setItem('taxguard_company_name',data.company_name);
  return {created:true,username:data.username,company:data.company_name};
}
function attemptLogin(username,password){
  const alertEl=document.querySelector('#login-error-alert');
  const submitBtn=document.querySelector('#login-btn');
  const btnText=submitBtn?.querySelector('.btn-text');
  if(alertEl)alertEl.style.display='none';
  if(!username||!username.trim()){
    if(alertEl){alertEl.textContent='Please enter your username.';alertEl.style.display='block';}
    return;
  }
  if(!password){
    if(alertEl){alertEl.textContent='Please enter your password.';alertEl.style.display='block';}
    return;
  }
  if(submitBtn)submitBtn.disabled=true;
  if(btnText)btnText.textContent='Verifying credentials...';
  try{
    let result;
    if(database&&typeof database.login==='function'){
      result=database.login(username.trim(),password);
    }else{
      let usersList=[];
      try{usersList=JSON.parse(localStorage.getItem('taxguard_users')||'[]');}catch(e){}
      const match=usersList.find(u=>u.username.toLowerCase()===username.trim().toLowerCase());
      if(match){
        if(match.password===password&&match.is_active!==0){
          result={authenticated:true,company:match.company_name||'TaxGuard',username:match.username,role:match.role||'Staff'};
        }else{
          throw Error('Invalid username or password.');
        }
      }else{
        throw Error('Invalid username or password.');
      }
    }
    if(result&&result.authenticated){
      loadAuthenticatedWorkspace();
      const dataStr=JSON.stringify(result);
      sessionStorage.setItem('taxguard_auth',dataStr);
      localStorage.removeItem('taxguard_auth');
      setAuthState(true,result,true);
      notify(`Welcome back, ${result.username}!`);
      render();
    }else{
      throw Error('Authentication failed.');
    }
  }catch(err){
    if(alertEl){alertEl.textContent=err.message||'Authentication failed.';alertEl.style.display='block';}
  }finally{
    if(submitBtn)submitBtn.disabled=false;
    if(btnText)btnText.textContent='Sign In to TaxGuard';
  }
}
function handleLogout(){
  try{database?.logout?.();}catch{}
  sessionStorage.removeItem('taxguard_auth');
  sessionStorage.removeItem('taxguard_session_token');
  localStorage.removeItem('taxguard_auth');
  state={clients:[],filings:{}};databaseRevision=undefined;customClientFields=[];calendarRules=[];
  setAuthState(false);
  const loginForm=document.querySelector('#login-form');loginForm?.reset();
  const password=document.querySelector('#login-password');if(password)password.type='password';
  const toggle=document.querySelector('#toggle-pw-btn');if(toggle)toggle.textContent='👁';
  document.querySelector('#login-username')?.focus();
  notify('Signed out successfully.');
}
document.querySelector('#login-form')?.addEventListener('submit',e=>{
  e.preventDefault();
  const u=document.querySelector('#login-username')?.value;
  const p=document.querySelector('#login-password')?.value;
  attemptLogin(u,p);
});
document.querySelector('#setup-form')?.addEventListener('submit',e=>{
  e.preventDefault();
  const form=e.currentTarget,error=document.querySelector('#setup-error-alert'),button=document.querySelector('#setup-btn');
  if(error)error.style.display='none';
  const company=form.elements.company.value.trim(),username=form.elements.username.value.trim(),password=form.elements.password.value,confirmation=form.elements.password_confirmation.value;
  if(password!==confirmation){if(error){error.textContent='Passwords do not match.';error.style.display='block';}return;}
  button.disabled=true;
  try{
    setupFirstAdministrator({company_name:company,username,password});
    document.querySelector('#login-company-display').textContent=company;
    document.querySelector('#login-username').value=username;
    form.reset();showAuthenticationMode(false);
    const notice=document.querySelector('#login-error-alert');notice.textContent='Administrator created. Sign in with your new credentials.';notice.style.display='block';
  }catch(err){if(error){error.textContent=err.message||'Administrator setup failed.';error.style.display='block';}}
  finally{button.disabled=false;}
});
document.querySelector('#toggle-pw-btn')?.addEventListener('click',()=>{
  const p=document.querySelector('#login-password');
  const btn=document.querySelector('#toggle-pw-btn');
  if(p&&btn){
    const isPw=p.type==='password';
    p.type=isPw?'text':'password';
    btn.textContent=isPw?'🙈':'👁';
  }
});
document.querySelector('#sidebar-logout-btn')?.addEventListener('click',handleLogout);
document.querySelector('#header-logout-btn')?.addEventListener('click',handleLogout);

const initialAuth=getStoredAuth();
if(initialAuth){
  try{database?.setSessionToken?.(initialAuth.sessionToken);loadAuthenticatedWorkspace();setAuthState(true,initialAuth);render();}
  catch(error){sessionStorage.removeItem('taxguard_auth');sessionStorage.removeItem('taxguard_session_token');setAuthState(false);try{const status=authenticationStatus();showAuthenticationMode(status.needsSetup);if(status.company)document.querySelector('#login-company-display').textContent=status.company;}catch{}const alert=document.querySelector('#login-error-alert');if(alert){alert.textContent='Your session expired. Sign in again.';alert.style.display='block';}}
}else{
  setAuthState(false);
  try{const status=authenticationStatus();showAuthenticationMode(status.needsSetup);if(status.company)document.querySelector('#login-company-display').textContent=status.company;}catch(error){const alert=document.querySelector('#login-error-alert');if(alert){alert.textContent=error.message;alert.style.display='block';}}
}
window.addEventListener('taxguard-session-expired',()=>{if(document.body.classList.contains('logged-out'))return;sessionStorage.removeItem('taxguard_auth');sessionStorage.removeItem('taxguard_session_token');state={clients:[],filings:{}};databaseRevision=undefined;customClientFields=[];calendarRules=[];setAuthState(false);document.querySelector('#login-form')?.reset();const password=document.querySelector('#login-password');if(password)password.type='password';const toggle=document.querySelector('#toggle-pw-btn');if(toggle)toggle.textContent='👁';showAuthenticationMode(false);const alert=document.querySelector('#login-error-alert');if(alert){alert.textContent='Your session expired. Sign in again.';alert.style.display='block';}});
// Calendar date in the workstation's timezone, including the hours before UTC midnight.
function localDate(now=new Date()) {
  return `${now.getFullYear()}-${String(now.getMonth()+1).padStart(2,'0')}-${String(now.getDate()).padStart(2,'0')}`;
}
function refreshCurrentDate() {
  const current=localDate();
  if(current===today)return;
  today=current;
  // Preserve any form being edited; its next render will use the new date.
  if(!document.querySelector('#modal')?.open&&!document.querySelector('#company-profile-form'))render();
}
if(typeof dashboard!=='undefined'){
const dashboardWithoutTaskWorkload=dashboard;
dashboard=function(){
  const html=dashboardWithoutTaskWorkload(),marker='<div class="panel risk-radar">';
  return html.replace(marker,taskWorkloadPanel()+marker);
};}

tracker=function(){
  const username=currentUsername().toLowerCase();
  let obs=obligations().filter(o=>{
    const task=assignmentFor(o.key),assignee=(task?.assignedUsername||'').toLowerCase();
    const assignmentMatches=assignmentFilter==='all'||assignmentFilter==='mine'&&assignee===username||assignmentFilter==='unassigned'&&!task||assignmentFilter.startsWith('user:')&&task?.assignedUserId===Number(assignmentFilter.slice(5));
    return (!focusedObligationKey||o.key===focusedObligationKey)&&(o.c.name+' '+o.f.id+' '+(task?.assignedUsername||'')).toLowerCase().includes(query.toLowerCase())&&(filter==='filed'?!!o.filing:filter==='overdue'?!o.filing&&o.due<today:!o.filing)&&(periodFilter==='all'||o.p===periodFilter)&&assignmentMatches&&(priorityFilter==='all'||task?.priority===priorityFilter);
  }).sort((a,b)=>a.due.localeCompare(b.due)||a.c.name.localeCompare(b.c.name)||a.f.id.localeCompare(b.f.id));
  const totalPages=Math.max(1,Math.ceil(obs.length/pageSize));trackerPage=Math.min(trackerPage,totalPages);const start=(trackerPage-1)*pageSize,visible=obs.slice(start,start+pageSize);
  const userOptions=state.taskUsers.map(user=>{const count=state.assignments.filter(task=>task.assignedUserId===user.id&&task.taxYear===year).length;return `<option value="user:${user.id}" ${assignmentFilter===`user:${user.id}`?'selected':''}>${esc(user.username)} (${count})</option>`}).join('');
  return heading('Compliance tracker','Track each client, assignment, form, and filing period. Record a submission to update progress.')+(focusedObligationKey?'<div class="focused-obligation-bar">Showing one filing <button type="button" class="link" id="clear-focused-obligation">Show all filings</button></div>':'')+`<div class="panel"><div class="toolbar"><div class="search-wrap"><input id="search" placeholder="Search client, form, or employee…" aria-label="Search obligations" value="${esc(query)}"><button type="button" class="search-clear" id="clear-search">×</button></div><select id="filter" aria-label="Filing status">${[['unfiled','For filing'],['filed','Filed'],['overdue','Overdue']].map(([v,t])=>`<option value="${v}" ${v===filter?'selected':''}>${t}</option>`).join('')}</select><select id="assignment-filter" aria-label="Task assignment"><option value="all" ${assignmentFilter==='all'?'selected':''}>All assignments</option><option value="mine" ${assignmentFilter==='mine'?'selected':''}>My tasks</option><option value="unassigned" ${assignmentFilter==='unassigned'?'selected':''}>Unassigned</option>${userOptions}</select><select id="priority-filter" aria-label="Task priority"><option value="all">All priorities</option>${['Urgent','High','Normal','Low'].map(value=>`<option value="${value}" ${priorityFilter===value?'selected':''}>${value}</option>`).join('')}</select><select id="period-filter" aria-label="Covered period">${['all','Q1','Q2','Q3','Q4','Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec','Annual'].map(p=>`<option value="${p}" ${p===periodFilter?'selected':''}>${p==='all'?'All periods':p}</option>`).join('')}</select></div><div class="table-scroll"><table><thead><tr><th>Client</th><th>Form / period</th><th>Due date</th><th>Assigned to</th><th>Priority</th><th>Filing status</th><th>Client annual status</th></tr></thead><tbody>${visible.map(o=>{const task=assignmentFor(o.key);return `<tr class="tracker-row" data-file="${o.key}" role="button" tabindex="0"><td>${clientCell(o.c)}</td><td><strong>${o.f.id}</strong><br><span class="period">${esc(filingPeriodLabel(o.f,o.p,year))}</span></td><td style="white-space:nowrap">${o.due}${task?.internalDueDate?`<br><span class="period">Internal: ${esc(task.internalDueDate)}</span>`:''}</td><td>${task?`<strong>${esc(task.assignedUsername)}</strong><br><span class="period">${esc(task.assignedRole)}</span>`:'<span class="task-unassigned">Unassigned</span>'}</td><td>${task?priorityBadge(task.priority):'—'}</td><td>${o.filing?badge('Complete')+'<br><span class="period">'+esc(o.filing.date)+'</span>':badge(filingStatus(o))+(o.due<today?'<br><span class="period">Overdue</span>':'')}</td><td>${badge(status(o.c,obligations()))}</td></tr>`}).join('')||'<tr><td colspan="7" class="empty">No obligations match these filters.</td></tr>'}</tbody></table></div><div class="pagination"><span>Showing ${obs.length?start+1:0}–${Math.min(start+pageSize,obs.length)} of ${obs.length} records</span><div class="controls"><button class="btn" id="previous-page" ${trackerPage===1?'disabled':''}>Previous</button><span>Page ${trackerPage} of ${totalPages}</span><button class="btn" id="next-page" ${trackerPage===totalPages?'disabled':''}>Next</button></div></div><div class="summary-line">${obs.length} obligations · Assignments do not change compliance status · Filed assignments remain in history.</div></div>`;
};

function taskAssignmentHTML(key){
  const task=assignmentFor(key);
  return `<section class="filing-task-section"><div><span class="task-section-label">INTERNAL TASK</span>${task?`<strong>${esc(task.assignedUsername)}</strong><span>${priorityBadge(task.priority)}${task.internalDueDate?` Internal deadline ${esc(task.internalDueDate)}`:''}</span>${task.notes?`<p>${esc(task.notes)}</p>`:''}`:'<strong>Unassigned</strong><span>No employee owns this filing task yet.</span>'}</div>${isAdministrator()?`<button type="button" class="btn" data-assign-task="${esc(key)}">${task?'Reassign task':'Assign task'}</button>`:''}</section>`;
}
function openTaskAssignmentDialog(key,parent){
  const o=obligations().find(item=>item.key===key),task=assignmentFor(key);if(!o)return;
  const dialog=workspaceDialog();dialog.classList.add('task-assignment-dialog');
  dialog.innerHTML=`<h2>${task?'Edit task assignment':'Assign filing task'}</h2><p>${esc(o.c.name)} · <strong>${esc(o.f.id)} ${esc(o.p)}</strong> · Statutory due ${esc(o.due)}</p><form id="task-assignment-form"><label>Assigned employee</label><select name="assignedUserId" required><option value="">Select employee</option>${state.taskUsers.map(user=>`<option value="${user.id}" ${task?.assignedUserId===user.id?'selected':''}>${esc(user.username)} · ${esc(user.role)}</option>`).join('')}</select><div class="form-grid"><div><label>Priority</label><select name="priority">${['Low','Normal','High','Urgent'].map(value=>`<option ${task?.priority===value||!task&&value==='Normal'?'selected':''}>${value}</option>`).join('')}</select></div><div><label>Internal deadline</label><input type="date" name="internalDueDate" max="${esc(o.due)}" value="${esc(task?.internalDueDate||'')}"></div></div><label>Remarks</label><textarea name="notes" maxlength="1000" placeholder="Internal instructions or handoff notes">${esc(task?.notes||'')}</textarea><div class="modal-actions">${task?'<button type="button" class="btn danger" id="remove-task-assignment">Unassign</button>':''}<button type="button" class="btn" id="cancel-task-assignment">Cancel</button><button class="btn primary">Save assignment</button></div></form>`;
  const finish=result=>{state.assignments=result.assignments;databaseRevision=result.revision;closeModal(dialog);const section=parent.querySelector('.filing-task-section');if(section){section.outerHTML=taskAssignmentHTML(key);bindTaskAssignmentSection(parent,key)}};
  dialog.querySelector('#cancel-task-assignment').onclick=()=>dismissWorkspaceDialog(dialog);
  dialog.querySelector('#remove-task-assignment')?.addEventListener('click',()=>{try{if(database){finish(database.deleteTaskAssignment(key,databaseRevision))}else{state.assignments=state.assignments.filter(item=>item.obligationKey!==key);save();closeModal(dialog)}render();notify('Task assignment removed.')}catch(error){notify(error.message)}});
  dialog.querySelector('#task-assignment-form').onsubmit=e=>{e.preventDefault();const data=new FormData(e.target),payload={obligationKey:key,assignedUserId:Number(data.get('assignedUserId')),priority:String(data.get('priority')),internalDueDate:String(data.get('internalDueDate')),notes:String(data.get('notes'))};try{if(database)finish(database.saveTaskAssignment(payload,databaseRevision));else{const user=state.taskUsers.find(item=>item.id===payload.assignedUserId);if(!user)throw Error('Select an employee.');state.assignments=[...state.assignments.filter(item=>item.obligationKey!==key),{...payload,clientId:o.c.id,taxYear:year,formCode:o.f.id,period:o.p,assignedUsername:user.username,assignedRole:user.role,assignedBy:currentUsername(),assignedAt:new Date().toISOString()}];save();closeModal(dialog)}render();notify('Task assigned to '+(state.taskUsers.find(item=>item.id===payload.assignedUserId)?.username||'employee')+'.')}catch(error){notify(error.message)}};
  dialog.showModal();
}
function bindTaskAssignmentSection(dialog,key){dialog.querySelector(`[data-assign-task="${CSS.escape(key)}"]`)?.addEventListener('click',()=>openTaskAssignmentDialog(key,dialog))}
if(typeof fileModal!=='undefined'&&typeof bind!=='undefined'&&typeof go!=='undefined'){
const filingModalWithoutTasks=fileModal;
fileModal=function(key,returnClientId){filingModalWithoutTasks(key,returnClientId);const dialogs=[...document.querySelectorAll('dialog[open]')],dialog=dialogs.at(-1);if(!dialog)return;const form=dialog.querySelector('#filing-form');if(form){form.insertAdjacentHTML('beforebegin',taskAssignmentHTML(key));bindTaskAssignmentSection(dialog,key)}};

const bindWithoutTaskFilters=bind;
bind=function(){bindWithoutTaskFilters();document.querySelector('#assignment-filter')?.addEventListener('change',e=>{assignmentFilter=e.target.value;trackerPage=1;render()});document.querySelector('#priority-filter')?.addEventListener('change',e=>{priorityFilter=e.target.value;trackerPage=1;render()});document.querySelector('#show-my-tasks')?.addEventListener('click',()=>{assignmentFilter='mine';page='tracker';query='';filter='unfiled';trackerPage=1;render()})};
const goWithoutTaskFilters=go;
go=function(target){assignmentFilter='all';priorityFilter='all';goWithoutTaskFilters(target)};
}
setInterval(refreshCurrentDate,60000);
window.addEventListener('focus',refreshCurrentDate);
document.addEventListener('visibilitychange',()=>{if(!document.hidden)refreshCurrentDate();});

// Manual regulatory evidence for the deadline schedule. This is deliberately
// separate from future automatic BIR calendar retrieval: a beta administrator
// records exactly which official source was checked for each form and tax year.
function regulatoryVerificationFor(formCode,taxYear=year){
  if(!database?.getRegulatoryVerifications)return null;
  try{return database.getRegulatoryVerifications(taxYear).find(item=>item.formCode===formCode)||null;}
  catch{return null;}
}
function regulatoryVerificationBadge(item){
  const status=item?.status||'unverified',label=status==='verified'?'BIR source verified':status==='stale'?'Verification stale':'Not yet verified';
  return `<span class="regulatory-badge regulatory-${status}">${esc(label)}</span>`;
}
function regulatoryVerificationNotice(formCode,taxYear=year){
  const item=regulatoryVerificationFor(formCode,taxYear);
  if(!item||item.status==='unverified')return '<div class="regulatory-notice regulatory-unverified"><strong>Deadline source not yet verified</strong><p>An administrator has not recorded an official BIR source for this form and tax year. Confirm the statutory date before filing.</p></div>';
  if(item.status==='stale')return '<div class="regulatory-notice regulatory-stale"><strong>Deadline verification is stale</strong><p>The schedule changed after the last BIR source review. An administrator must verify the current dates again.</p></div>';
  return `<div class="regulatory-notice regulatory-verified"><strong>Deadline source verified</strong><p>${esc(item.verification.sourceReference)} · ${esc(item.verification.verifiedBy)} · ${esc(item.verification.verifiedAt)}</p></div>`;
}

deadlines=function(){
  let checks=[];try{checks=database?.getRegulatoryVerifications?.(year)||[]}catch{}
  const byCode=new Map(checks.map(item=>[item.formCode,item]));
  const counts={verified:0,stale:0,unverified:0};for(const form of forms)counts[byCode.get(form.id)?.status||'unverified']++;
  return heading('Deadline reference','Review filing schedules and retain evidence of the official BIR source checked for each form and tax year.')+
    `<div class="regulatory-summary"><strong>${counts.verified} verified</strong><span>${counts.stale} stale</span><span>${counts.unverified} unverified · ${year}</span></div>`+
    `<div class="deadline-grid">${forms.map(f=>{const check=byCode.get(f.id);return `<button class="deadline-card" data-deadline="${esc(f.id)}"><div class="card-code">${esc(f.id)}</div><h2>${esc(f.name)}</h2><div class="card-meta"><span>${esc(f.frequency||(f.periods[0]==='Annual'?'Annual':f.id==='1601-C'?'Monthly':'Quarterly'))}</span><span>${f.periods.length} periods</span></div><div class="card-periods">${f.periods.slice(0,5).map(esc).join(' · ')}${f.periods.length>5?' · …':''}</div>${regulatoryVerificationBadge(check)}<span class="card-link">View schedule →</span></button>`}).join('')}</div>${calendarRulesPanel()}`;
};

function openRegulatoryVerificationDialog(form,parent,current){
  const dialog=workspaceDialog(),history=database?.getRegulatoryVerificationHistory?.(form.id,year)||[];
  dialog.classList.add('regulatory-verification-dialog');
  dialog.innerHTML=`<h2>Verify ${esc(form.id)} schedule</h2><p>Tax year ${year}. Compare every displayed due date with the official BIR publication before confirming.</p><div class="regulatory-schedule-review">${form.periods.map(period=>`<div><strong>${esc(period)}</strong><span>${esc(due(form,period,year))}</span></div>`).join('')}</div><form id="regulatory-verification-form"><label>Official BIR source URL</label><input name="sourceUrl" type="url" required pattern="https://([A-Za-z0-9-]+\\.)*bir\\.gov\\.ph(/.*)?" value="${esc(current?.verification?.sourceUrl||'https://www.bir.gov.ph/')}" placeholder="https://www.bir.gov.ph/..."><small>Only an official bir.gov.ph HTTPS page or publication is accepted.</small><label>Revenue issuance / publication reference</label><input name="sourceReference" required maxlength="300" value="${esc(current?.verification?.sourceReference||'')}" placeholder="e.g. BIR Tax Calendar 2026 or Revenue Memorandum Circular no."><label>Review notes</label><textarea name="notes" maxlength="1000" placeholder="Record any assumptions, extensions, or cross-checks.">${esc(current?.verification?.notes||'')}</textarea><p>Reviewer: <strong>${esc(currentUsername())}</strong>. This creates a permanent history entry; it does not overwrite earlier reviews.</p><div class="modal-actions"><button type="button" class="btn" id="cancel-regulatory-verification">Cancel</button><button class="btn primary">Confirm BIR source review</button></div></form>${history.length?`<section class="regulatory-history"><h3>Previous reviews</h3>${history.slice(0,5).map(row=>`<article><strong>${esc(row.sourceReference)}</strong><span>${esc(row.verifiedAt)} · ${esc(row.verifiedBy)}</span><a href="${esc(row.sourceUrl)}" target="_blank" rel="noopener">Open official source</a></article>`).join('')}</section>`:''}`;
  dialog.querySelector('#cancel-regulatory-verification').onclick=()=>dismissWorkspaceDialog(dialog);
  dialog.querySelector('#regulatory-verification-form').onsubmit=event=>{
    event.preventDefault();const button=event.submitter;button.disabled=true;
    const data=new FormData(event.target);
    try{
      const result=database.verifyRegulatorySchedule({formCode:form.id,taxYear:year,sourceUrl:String(data.get('sourceUrl')),sourceReference:String(data.get('sourceReference')),notes:String(data.get('notes'))},databaseRevision);
      databaseRevision=result.revision;
      closeModal(dialog,()=>closeModal(parent,()=>{render();deadlineModal(form.id)}));
      notify(`${form.id} schedule verified against the recorded BIR source.`);
    }catch(error){button.disabled=false;notify('Verification not saved: '+error.message);}
  };
  dialog.showModal();
}

function openDeadlineScheduleEditor(form,parent){
  const editor=workspaceDialog();
  editor.innerHTML=`<h2>Edit ${esc(form.id)} schedule</h2><p>Tax year ${year}. Period names are fixed; change only the due date.</p><form id="schedule-form"><div class="schedule-edit-list">${form.periods.map(period=>`<div class="schedule-edit-row"><span class="schedule-period">${esc(period)}</span><input type="hidden" name="period" value="${esc(period)}"><input type="date" name="date" required value="${esc(due(form,period,year))}"></div>`).join('')}</div><div class="deadline-note">Saving a changed schedule automatically makes its previous BIR verification stale.</div><div class="modal-actions"><button type="button" class="btn" id="cancel-edit">Cancel</button><button class="btn primary">Save schedule</button></div></form>`;
  editor.querySelector('#cancel-edit').onclick=()=>dismissWorkspaceDialog(editor);
  editor.querySelector('#schedule-form').onsubmit=event=>{
    event.preventDefault();const data=new FormData(event.target),periods=data.getAll('period'),dates=data.getAll('date');
    form.overrides=form.overrides||{};form.overrides[year]=Object.fromEntries(periods.map((period,index)=>[period,dates[index]]));
    try{saveForms();closeModal(editor,()=>closeModal(parent,()=>{render();deadlineModal(form.id)}));notify('Schedule updated. Its prior source verification is stale until reviewed again.');}
    catch{}
  };
  editor.showModal();
}

deadlineModal=function(id){
  const form=forms.find(item=>item.id===id);if(!form)return;
  const dialog=workspaceDialog(),check=regulatoryVerificationFor(id,year),history=database?.getRegulatoryVerificationHistory?.(id,year)||[];
  dialog.innerHTML=`<h2>${esc(form.id)}</h2><p>${esc(form.name)} · Tax year ${year}</p><div class="regulatory-detail-head">${regulatoryVerificationBadge(check)}${check?.verification?`<span>Reviewed ${esc(check.verification.verifiedAt)} by ${esc(check.verification.verifiedBy)}</span>`:'<span>No official source review has been recorded.</span>'}</div><div class="modal-schedule">${form.periods.map(period=>`<div><strong>${esc(period)}</strong><span>${esc(due(form,period,year))}</span></div>`).join('')}</div>${check?.verification?`<div class="regulatory-source"><strong>${esc(check.verification.sourceReference)}</strong><a href="${esc(check.verification.sourceUrl)}" target="_blank" rel="noopener">Open official BIR source ↗</a>${check.verification.notes?`<p>${esc(check.verification.notes)}</p>`:''}</div>`:''}${history.length>1?`<p class="subtle">${history.length} source-review records retained for this form and year.</p>`:''}<div class="modal-actions"><button type="button" class="btn" id="cancel">Close</button>${isAdministrator()?'<button type="button" class="btn" id="edit-schedule">Edit schedule</button><button type="button" class="btn primary" id="verify-deadline-schedule">Verify BIR source</button>':''}</div>`;
  dialog.querySelector('#cancel').onclick=()=>closeModal(dialog);
  dialog.querySelector('#edit-schedule')?.addEventListener('click',()=>openDeadlineScheduleEditor(form,dialog));
  dialog.querySelector('#verify-deadline-schedule')?.addEventListener('click',()=>openRegulatoryVerificationDialog(form,dialog,check));
  dialog.showModal();
};

if(typeof fileModal!=='undefined'){
  const fileModalWithoutRegulatoryNotice=fileModal;
  fileModal=function(obligationKey,returnClientId){
    fileModalWithoutRegulatoryNotice(obligationKey,returnClientId);
    const taxYear=Number(String(obligationKey).split(':')[1]),formCode=String(obligationKey).split(':')[2];
    const form=[...document.querySelectorAll('dialog[open] #filing-form')].at(-1);
    if(!form||form.parentElement.querySelector('.regulatory-notice'))return;
    const anchor=form.parentElement.querySelector('.filing-task-section')||form;
    anchor.insertAdjacentHTML('beforebegin',regulatoryVerificationNotice(formCode,taxYear));
  };
}

function taxguardAssistantReply(question){
  const text=String(question||'').trim(),q=text.toLowerCase();
  const help=(message,pageTarget,pageLabel)=>({message,pageTarget,pageLabel});
  if(!text)return help('Ask me how to use TaxGuard, such as “How do I record a filing?”');
  if(/\b(hello|hi|help|what can you do)\b/.test(q))return help('I can guide you through clients, filing records, assignments, documents, deadlines, reminders, reports, transfers, backup, and settings. I only explain the system; I do not submit returns or change records for you.');
  if(/\b(record|save|add|create).*(filing|return)|\bfiling.*(record|save|add|create)\b/.test(q))return help('Open Compliance tracker, select the client and form row, enter the actual filing date and BIR confirmation/reference number, optionally attach the proof, then choose Save filing. TaxGuard tracks the submission; it does not file directly with BIR.','tracker','Open Compliance tracker');
  if(/\b(assign|assignment|staff|internal deadline|task)\b/.test(q))return help('Open a filing from Compliance tracker, then use Assign filing task. The internal deadline is your team’s target date before the statutory BIR due date; it does not change the BIR deadline.','tracker','Open Compliance tracker');
  if(/\b(document|attachment|archive|receipt|proof)\b/.test(q))return help('Attach the tax form, payment confirmation, or supporting evidence while saving a filing. Use Filing archive to search stored documents by client, year, form, or period and preview a document by clicking its row.','archive','Open Filing archive');
  if(/\b(deadline|due date|holiday|weekend|extension|bir source|verify)\b/.test(q))return help('Use Deadline reference to review the schedule. Weekend due dates move to the next working day. An administrator can add holidays or extensions and record the official BIR source review for a form and year.','deadlines','Open Deadline reference');
  if(/\b(pull.?out|pull.?in|service gap)\b/.test(q))return help('Use Client directory → View PULLOUT to pause a client’s service. Existing filings remain available, while unfiled periods in the service gap stay excluded. Pull in again by selecting the first day of resumed service.','clients','Open Client directory');
  if(/\b(email|reminder|smtp)\b/.test(q))return help('An administrator configures the sender, SMTP connection, recipients, timing, and message template in Settings. Reminder checks only send while TaxGuard is open, and they prevent duplicate reminders for the same filing threshold.','settings','Open Settings');
  if(/\b(export|import|excel|backup|restore)\b/.test(q))return help('Use Settings for client-and-filing Excel transfer. Select the clients and year range before exporting or importing. Use full SQLite backup and restore for a complete workspace copy, including accounts and configuration.','settings','Open Settings');
  if(/\b(report|pdf|summary|audit log)\b/.test(q))return help('Open Settings → Compliance & Audit Reports, choose the report card, then choose the clients and year range before opening a preview or exporting PDF or Excel.','settings','Open Settings');
  if(/\b(client|profile|tin|form allocation|registration)\b/.test(q))return help('Use Client directory to add or edit a client. Confirm the client’s registration and selected forms before saving the allocation review. A tax-profile or form change requires the allocation to be reviewed again.','clients','Open Client directory');
  if(/\b(password|user|account|role|sign.?out)\b/.test(q))return help('Administrators manage accounts and roles in Settings. Passwords are stored securely and cannot be displayed. Signing out clears the active session; sign in again with the relevant account.','settings','Open Settings');
  return help(`I do not have a specific answer for “${text}”. Try asking about filing, assignments, documents, deadlines, clients, reminders, reports, Excel transfer, backup, or accounts.`);
}
function createTaxguardAssistantPanel(){
  let panel=document.querySelector('#ai-chatbox-panel');if(panel)return panel;
  panel=document.createElement('section');panel.id='ai-chatbox-panel';panel.hidden=true;panel.setAttribute('aria-label','Taxy, your helpful bot');
  panel.innerHTML=`<div class="ai-chatbox-head"><div><span>✦ Taxy</span><small>Your helpful TaxGuard bot</small></div><button type="button" class="ai-chatbox-close" id="close-ai-chatbox" aria-label="Close Taxy">×</button></div><div class="ai-chatbox-notice">Free and local. Taxy explains TaxGuard features only and does not submit BIR returns, edit records, or send data online.</div><div class="ai-chatbox-messages" id="ai-chatbox-messages" aria-live="polite"></div><div class="ai-chatbox-prompts" id="ai-chatbox-prompts"><button type="button" data-ai-prompt="How do I record a filing?">Record a filing</button><button type="button" data-ai-prompt="How do I assign a staff task?">Assign a task</button><button type="button" data-ai-prompt="Where are documents stored?">Find documents</button><button type="button" data-ai-prompt="How do reminders work?">Email reminders</button></div><form class="ai-chatbox-form" id="ai-chatbox-form"><input id="ai-chatbox-input" maxlength="500" autocomplete="off" placeholder="Ask Taxy about TaxGuard…" aria-label="Ask Taxy"><button class="btn primary">Send</button></form>`;
  document.body.append(panel);
  const messages=panel.querySelector('#ai-chatbox-messages'),input=panel.querySelector('#ai-chatbox-input'),form=panel.querySelector('#ai-chatbox-form'),prompts=panel.querySelector('#ai-chatbox-prompts');
  let thinking=false;
  const scrollToLatest=()=>requestAnimationFrame(()=>messages.scrollTo({top:messages.scrollHeight,behavior:'smooth'}));
  const append=(role,message,reply)=>{messages.insertAdjacentHTML('beforeend',`<article class="ai-chat-message ${role}"><strong>${role==='user'?'You':'Taxy'}</strong><p>${esc(message)}</p>${reply?.pageTarget?`<button type="button" class="link" data-ai-go="${esc(reply.pageTarget)}">${esc(reply.pageLabel||'Open page')} →</button>`:''}</article>`);scrollToLatest();};
  const setBusy=busy=>{thinking=busy;input.disabled=busy;form.querySelector('button').disabled=busy;prompts.querySelectorAll('button').forEach(button=>button.disabled=busy);};
  const ask=question=>{const value=String(question||'').trim();if(!value||thinking)return;append('user',value);input.value='';setBusy(true);messages.insertAdjacentHTML('beforeend','<article class="ai-chat-message assistant ai-chat-typing" aria-label="Taxy is thinking"><strong>Taxy</strong><span><i></i><i></i><i></i></span></article>');scrollToLatest();setTimeout(()=>{messages.querySelector('.ai-chat-typing')?.remove();const reply=taxguardAssistantReply(value);append('assistant',reply.message,reply);setBusy(false);if(!panel.hidden)input.focus();},550);};
  append('assistant',`You are on ${({dashboard:'Overview',clients:'Client directory',tracker:'Compliance tracker',archive:'Filing archive',deadlines:'Deadline reference',settings:'Settings'}[page]||'TaxGuard')}. What would you like help with?`);
  panel.querySelector('#close-ai-chatbox').onclick=()=>{panel.hidden=true;document.querySelector('#open-ai-chatbox')?.setAttribute('aria-expanded','false');};
  form.onsubmit=event=>{event.preventDefault();ask(input.value);};
  prompts.onclick=event=>{const button=event.target.closest('[data-ai-prompt]');if(button)ask(button.dataset.aiPrompt);};
  messages.onclick=event=>{const button=event.target.closest('[data-ai-go]');if(!button)return;go(button.dataset.aiGo);};
  return panel;
}
function openTaxguardAssistant(){
  const panel=createTaxguardAssistantPanel(),opening=panel.hidden;panel.hidden=!opening;
  const toggle=document.querySelector('#open-ai-chatbox');toggle?.setAttribute('aria-expanded',String(opening));
  if(opening)panel.querySelector('#ai-chatbox-input')?.focus();
}
const aiChatboxButton=document.querySelector('#open-ai-chatbox');
if(aiChatboxButton){aiChatboxButton.textContent='✦ Taxy';aiChatboxButton.setAttribute('aria-label','Open Taxy, your helpful bot');}
aiChatboxButton?.setAttribute('aria-controls','ai-chatbox-panel');
aiChatboxButton?.setAttribute('aria-expanded','false');
aiChatboxButton?.removeAttribute('aria-haspopup');
aiChatboxButton?.addEventListener('click',openTaxguardAssistant);
