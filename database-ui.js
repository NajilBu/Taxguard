// Runs after the existing UI so all persistence consumers share the same records.
if (!database) {
  try {
    const savedForms=JSON.parse(localStorage.getItem('taxguard-custom-forms')||'null');
    if(Array.isArray(savedForms)) forms.splice(0,forms.length,...savedForms);
  } catch { notify('Saved deadline data could not be loaded.'); }
}

function exportToExcel(filename,headers,rows){
  const safeFilename=filename.endsWith('.xls')?filename:filename.replace(/\.[^.]+$/,'')+'.xls';
  const escapeXml=s=>String(s??'')
    .replace(/&/g,'&amp;')
    .replace(/</g,'&lt;')
    .replace(/>/g,'&gt;')
    .replace(/"/g,'&quot;')
    .replace(/'/g,'&apos;');

  const headerCells=headers.map(h=>
    `<Cell ss:StyleID="Header"><Data ss:Type="String">${escapeXml(h)}</Data></Cell>`
  ).join('');

  const bodyRows=rows.map(r=>{
    const cells=r.map(val=>{
      const s=String(val??'').trim();
      const isNum=typeof val==='number'||(s!==''&&!isNaN(s)&&!s.includes('-')&&!s.includes('/')&&!s.includes('%'));
      const type=isNum?'Number':'String';
      return `<Cell><Data ss:Type="${type}">${escapeXml(val)}</Data></Cell>`;
    }).join('');
    return `<Row ss:Height="20">${cells}</Row>`;
  }).join('\r\n');

  const xml=`<?xml version="1.0"?>
<?mso-application progid="Excel.Sheet"?>
<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet"
 xmlns:o="urn:schemas-microsoft-com:office:office"
 xmlns:x="urn:schemas-microsoft-com:office:excel"
 xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet"
 xmlns:html="http://www.w3.org/TR/REC-html40">
 <Styles>
  <Style ss:ID="Default" ss:Name="Normal">
   <Alignment ss:Vertical="Center"/>
   <Borders/>
   <Font ss:FontName="Segoe UI" ss:Size="10" ss:Color="#1B3047"/>
   <Interior/>
   <NumberFormat/>
   <Protection/>
  </Style>
  <Style ss:ID="Header">
   <Alignment ss:Horizontal="Center" ss:Vertical="Center"/>
   <Borders>
    <Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="2" ss:Color="#2766DB"/>
   </Borders>
   <Font ss:FontName="Segoe UI" ss:Size="11" ss:Bold="1" ss:Color="#FFFFFF"/>
   <Interior ss:Color="#112B46" ss:Pattern="Solid"/>
  </Style>
 </Styles>
 <Worksheet ss:Name="TaxGuard Export">
  <Table>
   <Row ss:Height="26">
    ${headerCells}
   </Row>
   ${bodyRows}
  </Table>
 </Worksheet>
</Workbook>`;

  const blob=new Blob(['\uFEFF'+xml],{type:'application/vnd.ms-excel;charset=utf-8;'});
  const url=URL.createObjectURL(blob);
  const a=document.createElement('a');
  a.href=url;a.download=safeFilename;a.click();
  setTimeout(()=>URL.revokeObjectURL(url),1000);
}

function downloadClientPdf(filename,title,subtitle,yearVal,analysis,headers,rows){
  const safeFilename=filename.endsWith('.pdf')?filename:filename.replace(/\.[^.]+$/,'')+'.pdf';
  const clean=s=>String(s??'').replace(/[\\()]/g,'\\$&').replace(/[^\x20-\x7E\r\n\t]/g,' ');
  const lines=[];

  lines.push('BT /F2 16 Tf 40 790 Td ('+clean(title)+') Tj ET');
  lines.push('BT /F1 10 Tf 40 772 Td ('+clean(subtitle)+' - Tax Year '+clean(yearVal)+') Tj ET');
  lines.push('0.14 0.38 0.86 rg 40 760 515 2 re f');
  lines.push('0 0 0 rg BT /F2 11 Tf 40 740 Td (EXECUTIVE SUMMARY & DESCRIPTIVE ANALYSIS) Tj ET');

  const analysisLines=String(analysis||'').split('\n');
  let currentY=722;
  lines.push('BT /F1 9 Tf 40 '+currentY+' Td 13 TL');
  for(let i=0;i<Math.min(analysisLines.length,12);i++){
    const l=analysisLines[i].trim();
    if(i>0) lines.push('T*');
    lines.push('('+clean(l).slice(0,105)+') Tj');
    currentY-=13;
  }
  lines.push('ET');

  currentY-=15;
  lines.push('0.07 0.17 0.27 rg 40 '+currentY+' 515 18 re f');
  lines.push('1 1 1 rg BT /F2 8 Tf 46 '+(currentY+5)+' Td');
  const headerSummary=(headers||[]).slice(0,7).join('   |   ');
  lines.push('('+clean(headerSummary).slice(0,110)+') Tj ET');

  currentY-=18;
  lines.push('0 0 0 rg');
  const safeRows=rows||[];
  for(let r=0;r<Math.min(safeRows.length,25);r++){
    const row=safeRows[r];
    const rowCells=Array.isArray(row)?row:Object.values(row);
    const rowText=rowCells.slice(0,7).map(c=>String(c??'').replace(/\n/g,' ')).join('  |  ');
    if(r%2===1){
      lines.push('0.96 0.97 0.98 rg 40 '+currentY+' 515 14 re f 0 0 0 rg');
    }
    lines.push('BT /F1 7.5 Tf 46 '+(currentY+4)+' Td ('+clean(rowText).slice(0,110)+') Tj ET');
    currentY-=14;
    if(currentY<50) break;
  }

  const streamContent=lines.join('\n');
  const streamLength=streamContent.length;

  const objects=[];
  objects.push('1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj');
  objects.push('2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj');
  objects.push('3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595.28 841.89] /Contents 4 0 R /Resources << /Font << /F1 5 0 R /F2 6 0 R >> >> >>\nendobj');
  objects.push('4 0 obj\n<< /Length '+streamLength+' >>\nstream\n'+streamContent+'\nendstream\nendobj');
  objects.push('5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj');
  objects.push('6 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>\nendobj');

  let body='%PDF-1.4\n';
  const xrefOffsets=[0];
  for(const obj of objects){
    xrefOffsets.push(body.length);
    body+=obj+'\n';
  }
  const xrefStart=body.length;
  body+='xref\n0 '+(objects.length+1)+'\n0000000000 65535 f \n';
  for(let i=1;i<=objects.length;i++){
    body+=String(xrefOffsets[i]).padStart(10,'0')+' 00000 n \n';
  }
  body+='trailer\n<< /Size '+(objects.length+1)+' /Root 1 0 R >>\nstartxref\n'+xrefStart+'\n%%EOF';

  const blob=new Blob([body],{type:'application/pdf'});
  const url=URL.createObjectURL(blob);
  const a=document.createElement('a');
  a.style.display='none';
  a.href=url;
  a.download=safeFilename;
  document.body.appendChild(a);
  a.click();
  setTimeout(()=>{
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  },1000);
}




function normalizedReportScope(input){
  const from=Number(typeof input==='object'?input.from:input||year);
  const to=Number(typeof input==='object'?input.to:input||year);
  const clientIds=typeof input==='object'&&Array.isArray(input.clientIds)?input.clientIds.map(Number):state.clients.map(c=>c.id);
  return {from,to,clientIds};
}
function scopedReportClients(scope){
  const ids=new Set(scope.clientIds);
  return state.clients.filter(c=>ids.has(c.id)&&String(c.start||'')<=`${scope.to}-12-31`).map(c=>clientForYear(c,scope.to));
}
function scopedReportClientYears(scope){
  const ids=new Set(scope.clientIds),rows=[];
  for(const client of state.clients){
    if(!ids.has(client.id))continue;
    const first=Math.max(scope.from,Number(String(client.start||'').slice(0,4))||scope.from);
    for(let taxYear=first;taxYear<=scope.to;taxYear++)rows.push({taxYear,client:clientForYear(client,taxYear)});
  }
  return rows;
}
function scopedReportObligations(scope){
  const ids=new Set(scope.clientIds),records=[];
  for(let y=scope.from;y<=scope.to;y++)records.push(...obligationsForYear(y).filter(o=>ids.has(o.c.id)));
  return sortReportByDueDate(records);
}
function reportYearLabel(scope){return scope.from===scope.to?String(scope.to):`${scope.from}–${scope.to}`;}
function getSummaryReportData(reportYear){
  const scope=normalizedReportScope(reportYear),label=reportYearLabel(scope);
  const obs=scopedReportObligations(scope);
  const headers=['Client Name','TIN','Business Type','Tax Type','Client Status','Start of Filing',`Total Obligations (${label})`,'Completed Filings','Pending Filings','Overdue Filings','Compliance Rate','Annual Status'];
  const rows=scopedReportClients(scope).map(c=>{
    const cObs=obs.filter(o=>o.c.id===c.id);
    const cDone=cObs.filter(o=>o.filing).length;
    const cOver=cObs.filter(o=>!o.filing&&o.due<today).length;
    const cPending=cObs.length-cDone-cOver;
    const cPct=cObs.length?Math.round(cDone/cObs.length*100):0;
    return [c.name,c.tin,c.type,c.tax,c.status,c.start,cObs.length,cDone,cPending,cOver,`${cPct}%`,status(c,obs)];
  });
  return { title:`TaxGuard-Compliance-Summary-${scope.from}-${scope.to}.xls`, headers, rows, obs };
}

function sortReportByDueDate(records){
  return [...records].sort((a,b)=>a.due.localeCompare(b.due)||a.c.name.localeCompare(b.c.name)||a.f.id.localeCompare(b.f.id)||a.p.localeCompare(b.p));
}

function getFilingsReportData(reportYear){
  const scope=normalizedReportScope(reportYear);
  const obs=scopedReportObligations(scope);
  const headers=['Client Name','TIN','BIR Form','Covered Period','Tax Year','Due Date','Filing Status','Filing Date','Confirmation / Reference','Remarks'];
  const rows=obs.map(o=>[
    o.c.name,
    o.c.tin,
    o.f.id,
    o.p,
    Number(o.key.split(':')[1]),
    o.due,
    filingStatus(o),
    o.filing?.date||'',
    o.filing?.reference||'',
    o.filing?.remarks||''
  ]);
  return { title:`TaxGuard-Filing-Log-${scope.from}-${scope.to}.xls`, headers, rows, obs };
}

function getClientsReportData(reportScope){
  const scope=normalizedReportScope(reportScope);
  const headers=['Client ID','Client Name','TIN','Business Type','Tax Type','Status','Start of Filing','Required BIR Forms','Remarks','Tax Year'];
  const rows=scopedReportClientYears(scope).map(({client:c,taxYear})=>[
    c.id,
    c.name,
    c.tin,
    c.type,
    c.tax,
    c.status,
    c.start,
    c.forms.join('; '),
    c.remarks||'',
    taxYear
  ]);
  return { title:`TaxGuard-Client-Master-${scope.from}-${scope.to}.xls`, headers, rows };
}

function renderSvgDonut(slices,pendingOrSub,overOrText,totalCount,pctVal){
  let items=[];
  let centerMain='';
  let centerLabel='';
  if(Array.isArray(slices)){
    items=slices;
    centerMain=pendingOrSub||'';
    centerLabel=overOrText||'';
  }else{
    const done=slices||0, pending=pendingOrSub||0, over=overOrText||0, total=totalCount||0, pct=pctVal||0;
    items=[
      { label:'Completed', value:done, color:'#16866b' },
      { label:'Pending', value:pending, color:'#2766db' },
      { label:'Overdue', value:over, color:'#c36959' }
    ];
    centerMain=`${pct}%`;
    centerLabel='COMPLIANT';
  }
  const total=items.reduce((sum,it)=>sum+Number(it.value||0),0);
  const C=282.743;
  let offset=0;
  const circlesSvg=items.map(it=>{
    const v=Number(it.value||0);
    const len=total>0?((v/total)*C):0;
    const circ=`<circle cx="65" cy="65" r="45" fill="none" stroke="${it.color}" stroke-width="15" stroke-dasharray="${len} ${C}" stroke-dashoffset="${-offset}" transform="rotate(-90 65 65)"/>`;
    offset+=len;
    return circ;
  }).join('');

  return `<svg width="130" height="130" viewBox="0 0 130 130" class="report-svg-donut">
    <circle cx="65" cy="65" r="45" fill="none" stroke="#edf1f6" stroke-width="15"/>
    ${circlesSvg}
    <text x="65" y="${centerLabel?'61':'68'}" text-anchor="middle" font-family="'DM Sans',sans-serif" font-weight="800" font-size="20" fill="#1b3047">${centerMain}</text>
    ${centerLabel?`<text x="65" y="75" text-anchor="middle" font-family="'DM Sans',sans-serif" font-size="9" font-weight="700" fill="#7b8999" letter-spacing="0.5">${centerLabel}</text>`:''}
  </svg>`;
}

function renderSvgFormBars(obsOrItems){
  let items=[];
  if(Array.isArray(obsOrItems)&&obsOrItems[0]?.label!==undefined){
    items=obsOrItems;
  }else{
    const obs=Array.isArray(obsOrItems)?obsOrItems:obligations();
    items=forms.map(f=>{
      const fObs=obs.filter(o=>o.f.id===f.id);
      const fDone=fObs.filter(o=>o.filing).length;
      return { label:f.id, done:fDone, total:fObs.length, color:'#2766db' };
    }).filter(f=>f.total>0);
  }
  if(!items.length) return '<div class="empty" style="padding:20px 0;">No active records for this schedule.</div>';
  const barMax=150;
  const h=Math.max(90,items.length*26+10);
  const rowsSvg=items.map((it,i)=>{
    const y=6+i*26;
    const barW=it.total>0?Math.round((it.done/it.total)*barMax):0;
    return `<g>
      <text x="0" y="${y+10}" font-family="'DM Sans',sans-serif" font-size="10.5" font-weight="700" fill="#244362">${esc(it.label)}</text>
      <rect x="65" y="${y}" width="${barMax}" height="13" rx="3" fill="#edf1f6"/>
      <rect x="65" y="${y}" width="${barW}" height="13" rx="3" fill="${it.color||'#2766db'}"/>
      <text x="222" y="${y+10}" font-family="'DM Sans',sans-serif" font-size="9.5" font-weight="600" fill="#677b90">${it.done}/${it.total}</text>
    </g>`;
  }).join('');
  return `<svg width="100%" height="${h}" viewBox="0 0 260 ${h}">${rowsSvg}</svg>`;
}

function clientSelectionRow(client,inputName,searchAttribute,checked){
  const pulled=client.status==='Pulled out';
  return `<tr class="client-selection-${pulled?'pulled':'active'}" ${searchAttribute}="${esc(`${client.name} ${client.tin||''}`.toLowerCase())}"><td><input type="checkbox" name="${inputName}" value="${client.id}" ${checked?'checked':''}></td><td>${esc(client.name)}</td><td>${esc(client.tin||'')}</td><td><span class="client-selection-status">${pulled?'Pulled out':'Active'}</span></td></tr>`;
}
function openReportSetup(reportType){
  const titles={summary:'Annual Compliance Summary',filings:'Filing Audit Log',clients:'Client Master Roster'};
  const dialog=workspaceDialog(),ordered=[...state.clients].sort((a,b)=>a.name.localeCompare(b.name));
  dialog.classList.remove('report-modal','data-export-modal');
  dialog.classList.add('report-setup-modal');
  dialog.innerHTML=`<h2>Set up ${esc(titles[reportType]||titles.summary)}</h2><p>Choose the tax years and clients to include. The preview, Excel export, and PDF will use this selection.</p><form id="report-setup-form"><div class="data-transfer-year-range"><label>From year<input id="report-year-from" type="number" min="2000" max="2100" value="${year}" required></label><label>To year<input id="report-year-to" type="number" min="2000" max="2100" value="${year}" required></label></div><div class="data-client-toolbar"><input id="report-client-search" type="search" placeholder="Search client or TIN" aria-label="Search clients"></div><p id="report-client-count" class="subtle"></p><div class="data-transfer-client-table"><table><thead><tr><th><input type="checkbox" id="report-select-all" aria-label="Select or clear all visible clients" checked></th><th>Client</th><th>TIN</th><th>Status</th></tr></thead><tbody>${ordered.map(c=>clientSelectionRow(c,'report-client','data-report-client-search',true)).join('')}</tbody></table></div><p id="report-setup-error" role="alert"></p><div class="modal-actions"><button type="button" class="btn" id="cancel-report-setup">Cancel</button><button type="submit" class="btn primary">Open report preview</button></div></form>`;
  const rows=[...dialog.querySelectorAll('[data-report-client-search]')],count=dialog.querySelector('#report-client-count');
  const selectAll=dialog.querySelector('#report-select-all');
  const updateCount=()=>{count.textContent=`${dialog.querySelectorAll('[name="report-client"]:checked').length} of ${ordered.length} clients selected`;const visible=rows.filter(row=>!row.hidden),selected=visible.filter(row=>row.querySelector('input').checked).length;selectAll.checked=visible.length>0&&selected===visible.length;selectAll.indeterminate=selected>0&&selected<visible.length;};
  dialog.querySelector('#report-client-search').oninput=e=>{const query=e.target.value.trim().toLowerCase();rows.forEach(row=>row.hidden=!!query&&!row.dataset.reportClientSearch.includes(query));updateCount();};
  selectAll.onchange=()=>{rows.filter(row=>!row.hidden).forEach(row=>row.querySelector('input').checked=selectAll.checked);updateCount();};
  dialog.querySelector('.data-transfer-client-table').onchange=updateCount;
  dialog.querySelector('#cancel-report-setup').onclick=()=>closeModal(dialog);
  dialog.querySelector('#report-setup-form').onsubmit=e=>{
    e.preventDefault();
    const from=Number(dialog.querySelector('#report-year-from').value),to=Number(dialog.querySelector('#report-year-to').value);
    const clientIds=[...dialog.querySelectorAll('[name="report-client"]:checked')].map(input=>Number(input.value));
    const error=dialog.querySelector('#report-setup-error');
    if(!Number.isInteger(from)||!Number.isInteger(to)||from<2000||to>2100||from>to||to-from>20){error.textContent='Choose a valid range of up to 21 tax years.';return;}
    if(!clientIds.length){error.textContent='Select at least one client.';return;}
    closeModal(dialog,()=>openReportPreview(reportType,{from,to,clientIds}));
  };
  updateCount();dialog.showModal();
}
function openReportPreview(reportType,reportYear){
  const type=typeof reportType==='string'?reportType:'summary';
  const scope=normalizedReportScope(reportYear),y=scope.to,yearLabel=reportYearLabel(scope);
  const m=workspaceDialog();
  if(!m)return;
  m.classList.remove('report-setup-modal','data-export-modal');
  const obs=scopedReportObligations(scope),clients=scopedReportClients(scope);
  const todayFormatted=new Date().toLocaleDateString('en-PH',{year:'numeric',month:'short',day:'numeric'});

  m.classList.add('report-modal');

  let reportTitle='';
  let reportSub='';
  let reportBadge='';
  let metricsHtml='';
  let chartsHtml='';
  let defaultAnalysis='';
  let tableHeaderHtml='';
  let tableRowsHtml='';
  let exportFn=null;
  let pdfExportHeaders=[];
  let pdfExportRows=[];

  if(type==='filings'){
    reportTitle='TAXGUARD FILING AUDIT LOG';
    reportSub='Chronological Submission Trail & Official BIR Confirmation Register';
    const done=obs.filter(o=>o.filing).length;
    const over=obs.filter(o=>!o.filing&&o.due<today).length;
    const pending=obs.length-done-over;
    const onTime=obs.filter(o=>o.filing&&o.filing.date<=o.due).length;
    const late=done-onTime;
    const pct=obs.length?Math.round(done/obs.length*100):0;
    reportBadge=complianceStatus(obs);

    metricsHtml=`
      <div class="sheet-metric-box"><small>Total Obligations</small><strong>${obs.length}</strong></div>
      <div class="sheet-metric-box"><small>Recorded Filings</small><strong style="color:var(--green)">${done}</strong></div>
      <div class="sheet-metric-box"><small>On-Time Submissions</small><strong style="color:#2766db">${onTime}</strong></div>
      <div class="sheet-metric-box"><small>Overdue / Exceptions</small><strong style="color:${over>0?'#c36959':'var(--ink)'}">${over}</strong></div>
    `;

    const donutSlices=[
      { label:'On-time', value:onTime, color:'#16866b' },
      { label:'Late', value:late, color:'#e67e22' },
      { label:'Pending', value:pending, color:'#2766db' },
      { label:'Overdue', value:over, color:'#c36959' }
    ];
    chartsHtml=`
      <div class="report-charts-grid">
        <div class="report-chart-card">
          <h3>Filing Timeliness Breakdown</h3>
          <div class="chart-content">
            ${renderSvgDonut(donutSlices,`${pct}%`,'FILED')}
            <div class="chart-legend">
              <div class="chart-legend-item"><span class="chart-legend-dot" style="background:#16866b"></span><span>On-time: <b>${onTime}</b></span></div>
              <div class="chart-legend-item"><span class="chart-legend-dot" style="background:#e67e22"></span><span>Late filed: <b>${late}</b></span></div>
              <div class="chart-legend-item"><span class="chart-legend-dot" style="background:#2766db"></span><span>Pending: <b>${pending}</b></span></div>
              <div class="chart-legend-item"><span class="chart-legend-dot" style="background:#c36959"></span><span>Overdue: <b>${over}</b></span></div>
            </div>
          </div>
        </div>
        <div class="report-chart-card">
          <h3>Submissions by BIR Return Form</h3>
          <div class="chart-content" style="display:block">
            ${renderSvgFormBars(obs)}
          </div>
        </div>
      </div>
    `;

    defaultAnalysis=`Filing Audit Log & Submission Verification for Tax Year ${yearLabel}:\n\n`+
      `• Audit Trail Scope: Monitored ${obs.length} statutory obligations for ${yearLabel}, with ${done} submissions recorded in the centralized register.\n`+
      `• Filing Timeliness: ${onTime} returns submitted on-time prior to statutory due dates (${done?Math.round(onTime/done*100):0}% on-time rate).\n`+
      (over>0?`• Audit Exceptions: ${over} obligations are currently overdue and require immediate follow-up to clear statutory liabilities.\n`:`• Audit Exceptions: Zero overdue obligations detected across all registered accounts.\n`)+
      `• Reference Verification: All electronic confirmation numbers and return filing dates are indexed for audit defensibility and BIR compliance inspections.`;

    tableHeaderHtml=`
      <tr>
        <th>Taxpayer Name</th>
        <th>TIN</th>
        <th>BIR Form</th>
        <th>Period</th>
        <th>Due Date</th>
        <th>Filing Status</th>
        <th>Filing Date</th>
        <th>Confirmation / Reference</th>
      </tr>
    `;
    tableRowsHtml=obs.map(o=>`
      <tr>
        <td><strong>${esc(o.c.name)}</strong></td>
        <td><small class="subtle">${esc(o.c.tin)}</small></td>
        <td><strong>${esc(o.f.id)}</strong></td>
        <td>${esc(o.p)}</td>
        <td>${esc(o.due)}</td>
        <td>${badge(filingStatus(o))}${!o.filing&&o.due<today?'<br><small>Overdue</small>':''}</td>
        <td>${esc(o.filing?.date||'—')}</td>
        <td><small>${esc(o.filing?.reference||'—')}</small></td>
      </tr>
    `).join('');

    const rep=getFilingsReportData(scope);
    pdfExportHeaders=rep.headers;
    pdfExportRows=rep.rows;
    exportFn=()=>{
      exportToExcel(rep.title,rep.headers,rep.rows);
      notify(`Filing audit log for ${yearLabel} exported to Excel.`);
    };

  }else if(type==='clients'){
    reportTitle='TAXGUARD CLIENT MASTER ROSTER';
    reportSub='Registered Taxpayer Directory, Entity Types & Statutory Form Assignments';
    const totalClients=clients.length;
    const activeCount=clients.filter(c=>c.status==='Active').length;
    const vatCount=clients.filter(c=>c.tax==='VAT').length;
    const nvatCount=clients.filter(c=>c.tax==='NVAT').length;
    const soleCount=clients.filter(c=>c.type==='Sole proprietorship').length;
    const corpCount=clients.filter(c=>c.type==='Corporation').length;
    const partCount=clients.filter(c=>c.type==='Partnership').length;
    reportBadge=`${activeCount} Active Entities`;

    metricsHtml=`
      <div class="sheet-metric-box"><small>Total Taxpayers</small><strong>${totalClients}</strong></div>
      <div class="sheet-metric-box"><small>Active Accounts</small><strong style="color:var(--green)">${activeCount}</strong></div>
      <div class="sheet-metric-box"><small>VAT Registered</small><strong style="color:#2766db">${vatCount}</strong></div>
      <div class="sheet-metric-box"><small>Non-VAT (NVAT)</small><strong style="color:#7656c7">${nvatCount}</strong></div>
    `;

    const entitySlices=[
      { label:'Sole Prop', value:soleCount, color:'#2766db' },
      { label:'Corporation', value:corpCount, color:'#112b46' },
      { label:'Partnership', value:partCount, color:'#7656c7' }
    ];
    const taxBars=[
      { label:'Non-VAT', done:nvatCount, total:totalClients, color:'#7656c7' },
      { label:'VAT', done:vatCount, total:totalClients, color:'#2766db' },
      { label:'Active', done:activeCount, total:totalClients, color:'#16866b' }
    ];
    chartsHtml=`
      <div class="report-charts-grid">
        <div class="report-chart-card">
          <h3>Business Structure Distribution</h3>
          <div class="chart-content">
            ${renderSvgDonut(entitySlices,`${totalClients}`,'ENTITIES')}
            <div class="chart-legend">
              <div class="chart-legend-item"><span class="chart-legend-dot" style="background:#2766db"></span><span>Sole Prop: <b>${soleCount}</b></span></div>
              <div class="chart-legend-item"><span class="chart-legend-dot" style="background:#112b46"></span><span>Corporation: <b>${corpCount}</b></span></div>
              <div class="chart-legend-item"><span class="chart-legend-dot" style="background:#7656c7"></span><span>Partnership: <b>${partCount}</b></span></div>
            </div>
          </div>
        </div>
        <div class="report-chart-card">
          <h3>Tax Classification &amp; Account Standing</h3>
          <div class="chart-content" style="display:block">
            ${renderSvgFormBars(taxBars)}
          </div>
        </div>
      </div>
    `;

    defaultAnalysis=`Client Master Roster & Form Schedule Assignment Analysis:\n\n`+
      `• Taxpayer Directory: ${totalClients} selected taxpayer accounts monitored across sole proprietorships, corporations, and partnerships.\n`+
      `• Tax Structure: ${nvatCount} Non-VAT entities and ${vatCount} VAT-registered businesses maintained under automated filing calendars.\n`+
      `• Schedule Assignments: Required BIR forms (2550-Q, 1701-Q, 0605) are configured according to statutory registration certificates.\n`+
      `• Governance: Client profiles, TIN formatting, and commencement dates have been verified for continuous compliance tracking.`;

    tableHeaderHtml=`
      <tr>
        <th>Taxpayer Name</th>
        <th>TIN</th>
        <th>Business Type</th>
        <th>Tax Type</th>
        <th>Status</th>
        <th>Start of Filing</th>
        <th>Required BIR Forms</th>
        <th>Tax Year</th>
      </tr>
    `;
    tableRowsHtml=scopedReportClientYears(scope).map(({client:c,taxYear})=>`
      <tr>
        <td><strong>${esc(c.name)}</strong></td>
        <td><small class="subtle">${esc(c.tin)}</small></td>
        <td>${esc(c.type)}</td>
        <td>${esc(c.tax)}</td>
        <td>${badge(c.status)}</td>
        <td>${esc(c.start)}</td>
        <td><small>${esc(c.forms.join(', '))}</small></td>
        <td>${taxYear}</td>
      </tr>
    `).join('');

    const rep=getClientsReportData(scope);
    pdfExportHeaders=rep.headers;
    pdfExportRows=rep.rows;
    exportFn=()=>{
      exportToExcel(rep.title,rep.headers,rep.rows);
      notify('Client directory roster exported to Excel.');
    };

  }else{
    // Annual Compliance Summary (default)
    reportTitle=scope.from===scope.to?'TAXGUARD ANNUAL COMPLIANCE SUMMARY':'TAXGUARD MULTI-YEAR COMPLIANCE SUMMARY';
    reportSub='Executive Statutory Compliance Audit, Filing Breakdown & Analysis';
    const done=obs.filter(o=>o.filing).length;
    const over=obs.filter(o=>!o.filing&&o.due<today).length;
    const pending=obs.length-done-over;
    const pct=obs.length?Math.round(done/obs.length*100):0;
    reportBadge=complianceStatus(obs);

    metricsHtml=`
      <div class="sheet-metric-box"><small>Total Obligations</small><strong>${obs.length}</strong></div>
      <div class="sheet-metric-box"><small>Filings Completed</small><strong style="color:var(--green)">${done}</strong></div>
      <div class="sheet-metric-box"><small>Pending Due</small><strong style="color:#2766db">${pending}</strong></div>
      <div class="sheet-metric-box"><small>Overdue Filings</small><strong style="color:${over>0?'#c36959':'var(--ink)'}">${over}</strong></div>
    `;

    chartsHtml=`
      <div class="report-charts-grid">
        <div class="report-chart-card">
          <h3>Filing Completion Status</h3>
          <div class="chart-content">
            ${renderSvgDonut(done,pending,over,obs.length,pct)}
            <div class="chart-legend">
              <div class="chart-legend-item"><span class="chart-legend-dot" style="background:#16866b"></span><span>Completed: <b>${done}</b></span></div>
              <div class="chart-legend-item"><span class="chart-legend-dot" style="background:#2766db"></span><span>Pending: <b>${pending}</b></span></div>
              <div class="chart-legend-item"><span class="chart-legend-dot" style="background:#c36959"></span><span>Overdue: <b>${over}</b></span></div>
            </div>
          </div>
        </div>
        <div class="report-chart-card">
          <h3>Filings by BIR Form Schedule</h3>
          <div class="chart-content" style="display:block">
            ${renderSvgFormBars(obs)}
          </div>
        </div>
      </div>
    `;

    defaultAnalysis=`Annual Statutory Compliance Analysis for Tax Year ${yearLabel}:\n\n`+
      `• Overall Standing: Current compliance rate is ${pct}%, with ${done} of ${obs.length} statutory obligations officially completed across selected taxpayers.\n`+
      `• Pending Pipeline: ${pending} obligations remain in active status for upcoming quarter and monthly BIR filing deadlines.\n`+
      (over>0?`• Risk Alert: ${over} obligations are currently overdue and require urgent submission to prevent BIR surcharges and compromise penalties.\n`:`• Risk Status: Zero overdue obligations detected across all monitored taxpayer accounts.\n`)+
      `• Operational Guidance: Reconcile all withholding certificates and eFPS acknowledgments prior to the subsequent period cut-off.`;

    tableHeaderHtml=`
      <tr>
        <th>Taxpayer Name / TIN</th>
        <th>Entity</th>
        <th>Total Obs</th>
        <th>Completed</th>
        <th>Pending</th>
        <th>Overdue</th>
        <th>Rate</th>
        <th>Status</th>
      </tr>
    `;
    tableRowsHtml=clients.map(c=>{
      const cObs=obs.filter(o=>o.c.id===c.id);
      const cDone=cObs.filter(o=>o.filing).length;
      const cOver=cObs.filter(o=>!o.filing&&o.due<today).length;
      const cPend=cObs.length-cDone-cOver;
      const cPct=cObs.length?Math.round(cDone/cObs.length*100):0;
      const st=status(c,obs);
      return `<tr>
        <td><strong>${esc(c.name)}</strong><br><small class="subtle">${esc(c.tin)}</small></td>
        <td>${esc(c.type)}</td>
        <td>${cObs.length}</td>
        <td style="color:var(--green);font-weight:600">${cDone}</td>
        <td style="color:#63778c">${cPend}</td>
        <td style="color:${cOver>0?'#c36959':'inherit'};font-weight:${cOver>0?'700':'normal'}">${cOver}</td>
        <td><strong>${cPct}%</strong></td>
        <td>${badge(st)}</td>
      </tr>`;
    }).join('');

    const rep=getSummaryReportData(scope);
    pdfExportHeaders=rep.headers;
    pdfExportRows=rep.rows;
    exportFn=()=>{
      exportToExcel(rep.title,rep.headers,rep.rows);
      notify(`Compliance summary report for ${yearLabel} exported to Excel.`);
    };
  }

  const companyProfile=getWorkspaceCompanyProfile();
  const reportCompanyLogo=companyProfile.logo?`<img class="report-company-logo" src="${companyProfile.logo}" alt="${esc(companyProfile.name)} logo">`:'';
  m.innerHTML=`<div class="report-preview-wrap">
    <div class="preview-toolbar no-print">
      <div class="preview-toolbar-title">
        <strong>${reportTitle}</strong>
        <small>${reportSub}</small>
      </div>
      <div class="preview-toolbar-actions">
        <button type="button" class="btn secondary" id="preview-export-excel">Export to Excel</button>
        <button type="button" class="btn primary" id="preview-save-pdf"><span>💾 Save as PDF</span></button>
        <button type="button" class="btn" id="preview-close">✕ Close</button>
      </div>
    </div>

    <div class="analysis-editor-wrap no-print">
      <div class="analysis-editor-header">
        <label for="report-analysis-input">Custom Descriptive Analysis &amp; Commentary</label>
        <small>Edit commentary below to update the report document in real-time</small>
      </div>
      <textarea id="report-analysis-input" class="report-analysis-textarea" rows="6">${esc(defaultAnalysis)}</textarea>
    </div>

    <div class="report-sheet">
      <div class="sheet-header">
        <div class="sheet-company-heading">
          ${reportCompanyLogo}
          <div>
          <small class="report-company-name">${esc(companyProfile.name)}</small>
          <h2>${reportTitle}</h2>
          <p>${reportSub}</p>
          </div>
        </div>
        <div class="sheet-meta">
          <strong>TAX ${scope.from===scope.to?'YEAR':'YEARS'}: ${yearLabel}</strong><br>
          <span>Clients included: ${clients.length}</span><br>
          <span>Generated: ${todayFormatted}</span><br>
          <span>Standing: ${reportBadge}</span>
        </div>
      </div>

      <div class="sheet-metrics">
        ${metricsHtml}
      </div>

      ${chartsHtml}

      <div class="sheet-analysis-card">
        <h3>Executive Summary &amp; Descriptive Analysis</h3>
        <p id="report-analysis-text">${esc(defaultAnalysis)}</p>
      </div>

      <div>
        <h3 style="font:700 12.5px Manrope,sans-serif;text-transform:uppercase;letter-spacing:.6px;color:#244362;margin:0 0 10px">Detailed Records</h3>
        <div class="sheet-table-wrap">
          <table class="sheet-table">
            <thead>
              ${tableHeaderHtml}
            </thead>
            <tbody>
              ${tableRowsHtml||'<tr><td colspan="8" style="text-align:center;padding:15px;color:#8998a9">No records available.</td></tr>'}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  </div>`;

  m.showModal();

  const textarea=m.querySelector('#report-analysis-input');
  const displayText=m.querySelector('#report-analysis-text');
  if(textarea&&displayText){
    textarea.addEventListener('input',()=>{
      displayText.textContent=textarea.value;
    });
  }

  m.querySelector('#preview-close')?.addEventListener('click',()=>closeModal(m));
  m.querySelector('#preview-export-excel')?.addEventListener('click',exportFn);
  m.querySelector('#preview-save-pdf')?.addEventListener('click',async()=>{
    const cleanName=reportTitle.toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/(^-|-$)/g,'');
    const pdfFilename=`${cleanName}-${scope.from}-${scope.to}.pdf`;
    if(window.taxguardDB?.savePdf){
      try{
        notify('Preparing PDF save dialog...');
        const res=await window.taxguardDB.savePdf(pdfFilename);
        if(res?.saved){
          notify('Report saved as PDF.');
          closeModal(m);
        }else if(res?.error){
          notify('Error: '+res.error);
        }
      }catch(err){
        notify('Could not save PDF: '+err.message);
      }
    }else{
      try{
        downloadClientPdf(pdfFilename,reportTitle,reportSub,yearLabel,displayText?.textContent||defaultAnalysis,pdfExportHeaders,pdfExportRows);
        notify('Report PDF downloaded to Downloads.');
        closeModal(m);
      }catch(err){
        notify('Download error: '+err.message);
      }
    }
  });
}


function getCurrentUserAuth(){
  try{
    const s=sessionStorage.getItem('taxguard_auth');
    return s?JSON.parse(s):{username:'',company:'TaxGuard',role:''};
  }catch{
    return {username:'',company:'TaxGuard',role:''};
  }
}
let auditFilters={username:'',action:'',from:'',to:''},auditPage=1;
const auditPageSize=5;
function auditLogPanel(isAdmin){
  if(!isAdmin||!database?.getAuditLogs)return '';
  let rows=[];try{rows=database.getAuditLogs(auditFilters)||[];}catch(error){return `<div class="panel" style="margin-top:24px"><div class="panel-body"><p>Audit log unavailable: ${esc(error.message)}</p></div></div>`;}
  const actions=[...new Set(rows.map(row=>row.action))].sort(),pages=Math.max(1,Math.ceil(rows.length/auditPageSize));auditPage=Math.min(Math.max(1,auditPage),pages);const start=(auditPage-1)*auditPageSize,visible=rows.slice(start,start+auditPageSize);
  return `<div class="panel audit-log-panel" style="margin-top:24px"><div class="panel-head"><div><h2>System audit log</h2><p>Backend-recorded history of successful changes. Entries cannot be edited from TaxGuard.</p></div><span class="subtle">${rows.length} ENTRIES</span></div><div class="panel-body"><form id="audit-filter-form" class="toolbar"><input name="username" value="${esc(auditFilters.username)}" placeholder="User" aria-label="Filter audit log by user"><select name="action"><option value="">All actions</option>${actions.map(action=>`<option value="${esc(action)}" ${auditFilters.action===action?'selected':''}>${esc(action)}</option>`).join('')}</select><input name="from" type="date" value="${esc(auditFilters.from)}" aria-label="From date"><input name="to" type="date" value="${esc(auditFilters.to)}" aria-label="To date"><button class="btn secondary">Apply filters</button><button type="button" class="btn" id="clear-audit-filters">Clear</button></form></div><div class="table-scroll audit-log-table"><table><thead><tr><th>Date and time</th><th>User</th><th>Role</th><th>Action</th></tr></thead><tbody>${visible.map(row=>`<tr><td>${esc(row.occurred_at)}</td><td>${esc(row.username)}</td><td>${esc(row.role)}</td><td><strong>${esc(row.action)}</strong></td></tr>`).join('')||'<tr><td colspan="4" class="empty">No audit entries match these filters.</td></tr>'}</tbody></table></div><div class="audit-pagination"><span>Showing ${rows.length?start+1:0}–${Math.min(start+auditPageSize,rows.length)} of ${rows.length} entries</span><div><button type="button" class="btn" id="audit-previous-page" ${auditPage===1?'disabled':''}>Previous</button><span>Page ${auditPage} of ${pages}</span><button type="button" class="btn" id="audit-next-page" ${auditPage===pages?'disabled':''}>Next</button></div></div></div>`;
}

function openClientDocuments(clientId,parent){
  if(!window.taxguardDB?.listClientDocuments){notify('Document storage requires SQLite.');return;}
  const client=state.clients.find(c=>c.id===clientId);
  if(!client)return;
  const dialog=document.createElement('dialog');dialog.className='client-documents-dialog';
  const filingKeys=Object.keys(state.filings).filter(key=>key.startsWith(clientId+':')).sort().reverse();
  const renderDocuments=()=>{
    const documents=window.taxguardDB.listClientDocuments(clientId);
    dialog.innerHTML=`<h2>${esc(client.name)} — Documents</h2><p>Store filing receipts and supporting PDF or image files with this client. Maximum 5 MB per file.</p>
      <form id="document-upload-form"><label for="document-filing-key">Related filing</label><select id="document-filing-key"><option value="">General client document</option>${filingKeys.map(key=>`<option value="${esc(key)}">${esc(key.split(':').slice(1).join(' · '))}</option>`).join('')}</select><label for="client-document-file">Choose document</label><input id="client-document-file" type="file" accept="application/pdf,image/png,image/jpeg,image/webp,.pdf,.png,.jpg,.jpeg,.webp" required><div class="modal-actions"><button class="btn primary">Add document</button></div></form>
      <div class="table-scroll"><table><thead><tr><th>File</th><th>Filing</th><th>Added</th><th></th></tr></thead><tbody>${documents.map(doc=>`<tr><td>${esc(doc.filename)}</td><td>${esc(doc.filing_key?doc.filing_key.split(':').slice(1).join(' · '):'General')}</td><td>${esc(doc.created_at)}</td><td><button type="button" class="link" data-document-download="${doc.id}">Download</button> <button type="button" class="link" data-document-delete="${doc.id}">Delete</button></td></tr>`).join('')||'<tr><td colspan="4" class="empty">No documents stored.</td></tr>'}</tbody></table></div><div class="modal-actions"><button type="button" class="btn" id="close-documents">Back</button></div>`;
    dialog.querySelector('#close-documents').onclick=()=>dialog.close();
    dialog.querySelector('#document-upload-form').onsubmit=async event=>{
      event.preventDefault();const file=dialog.querySelector('#client-document-file').files[0];
      if(!file)return;
      if(file.size>5*1024*1024){notify('Document must be 5 MB or less.');return;}
      if(!['application/pdf','image/png','image/jpeg','image/webp'].includes(file.type)){notify('Choose a PDF, PNG, JPEG, or WebP file.');return;}
      const submit=event.submitter||event.target.querySelector('button[type="submit"],button:not([type])');if(submit.disabled)return;submit.disabled=true;submit.textContent='Saving…';
      try{
        const base64=await new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(String(reader.result).split(',')[1]);reader.onerror=()=>reject(Error('Could not read document.'));reader.readAsDataURL(file);});
        window.taxguardDB.saveClientDocument({clientId,filename:file.name,mime:file.type,base64,filingKey:dialog.querySelector('#document-filing-key').value});
        renderDocuments();notify('Document saved.');
      }catch(error){submit.disabled=false;submit.textContent='Add document';notify('Document not saved: '+error.message);}
    };
    dialog.querySelectorAll('[data-document-download]').forEach(button=>button.onclick=()=>{
      try{
        const doc=window.taxguardDB.getClientDocument(Number(button.dataset.documentDownload));
        const bytes=Uint8Array.from(atob(doc.content_base64),c=>c.charCodeAt(0));
        const url=URL.createObjectURL(new Blob([bytes],{type:doc.mime_type}));
        const link=document.createElement('a');link.href=url;link.download=doc.filename;link.click();setTimeout(()=>URL.revokeObjectURL(url),30000);
      }catch(error){notify('Download failed: '+error.message);}
    });
    dialog.querySelectorAll('[data-document-delete]').forEach(button=>button.onclick=()=>{
      const confirm=document.createElement('dialog');confirm.innerHTML='<h2>Delete document?</h2><p>This removes the stored copy.</p><div class="modal-actions"><button type="button" class="btn" id="keep-document">Keep</button><button type="button" class="btn primary" id="confirm-document-delete">Delete</button></div>';
      document.body.append(confirm);const close=()=>closeModal(confirm,()=>confirm.remove());
      confirm.querySelector('#keep-document').onclick=close;
      confirm.querySelector('#confirm-document-delete').onclick=()=>{try{window.taxguardDB.deleteClientDocument(Number(button.dataset.documentDelete));close();renderDocuments();notify('Document deleted.');}catch(error){notify('Delete failed: '+error.message);}};
      confirm.showModal();
    });
  };
  renderDocuments();document.body.append(dialog);
  const parentClosed=()=>{if(dialog.open)dialog.close();};
  parent?.addEventListener('close',parentClosed,{once:true});
  dialog.addEventListener('close',()=>{parent?.removeEventListener('close',parentClosed);dialog.remove();},{once:true});
  dialog.showModal();
}
function persistCustomClientFields(fields){
  if(database?.saveClientFields)customClientFields=database.saveClientFields(fields);
  else{
    const clean=fields.map(field=>field.trim());
    if(clean.length>10||clean.some(field=>!field||field.length>50)||new Set(clean.map(field=>field.toLowerCase())).size!==clean.length)throw Error('Use up to 10 uniquely named client fields.');
    customClientFields=clean;localStorage.setItem('taxguard-client-fields',JSON.stringify(clean));
  }
  render();
}
function confirmClientFieldChange(title,message,action,label='Confirm change'){
  const dialog=workspaceDialog();
  dialog.innerHTML=`<h2>${esc(title)}</h2><p>${esc(message)}</p><p id="client-field-change-error" role="alert"></p><div class="modal-actions"><button type="button" class="btn" id="cancel-client-field-change">Cancel</button><button type="button" class="btn primary" id="confirm-client-field-change">${esc(label)}</button></div>`;
  dialog.querySelector('#cancel-client-field-change').onclick=()=>closeModal(dialog);
  dialog.querySelector('#confirm-client-field-change').onclick=()=>{
    try{action();closeModal(dialog);}catch(error){dialog.querySelector('#client-field-change-error').textContent=error.message;}
  };
  dialog.showModal();
}
function editClientField(oldName){
  const dialog=workspaceDialog();
  dialog.innerHTML=`<h2>Rename client field</h2><p>Values already entered for clients will move to the new field name.</p><form id="rename-client-field-form"><label for="rename-client-field-input">Field name</label><input id="rename-client-field-input" required maxlength="50" value="${esc(oldName)}"><p id="rename-client-field-error" role="alert"></p><div class="modal-actions"><button type="button" class="btn" id="cancel-rename-client-field">Cancel</button><button class="btn primary">Review rename</button></div></form>`;
  dialog.querySelector('#cancel-rename-client-field').onclick=()=>closeModal(dialog);
  dialog.querySelector('#rename-client-field-form').onsubmit=e=>{
    e.preventDefault();const next=dialog.querySelector('#rename-client-field-input').value.trim();
    if(next===oldName){closeModal(dialog);return;}
    if(!next||customClientFields.some(field=>field!==oldName&&field.toLowerCase()===next.toLowerCase())){dialog.querySelector('#rename-client-field-error').textContent='Choose a unique field name.';return;}
    confirmClientFieldChange('Confirm field rename',`Rename “${oldName}” to “${next}”? Existing client values will be kept.`,()=>{
      if(database?.renameClientField){database.renameClientField(oldName,next,databaseRevision);restoreDatabase();customClientFields=database.getClientFields();}
      else{
        for(const client of state.clients){if(Object.hasOwn(client.customFields||{},oldName)){client.customFields[next]=client.customFields[oldName];delete client.customFields[oldName];}}
        save();
        persistCustomClientFields(customClientFields.map(field=>field===oldName?next:field));
      }
      closeModal(dialog);render();notify('Client field renamed.');
    },'Rename field');
  };
  dialog.showModal();
}
function backupSettingsPanel(isAdmin=true){
  if(!database?.saveBackup)return '';
  return `<div class="panel backup-panel" style="margin-top:24px"><div class="panel-head"><div><h2>Backup${isAdmin?' &amp; restore':''}</h2><p>The desktop app saves a daily SQLite backup on launch. You can also save a complete copy of clients, filings, users, documents, company profile, and calendar adjustments.</p></div></div><div class="panel-body storage-actions"><button type="button" class="btn primary" id="save-full-backup">Save backup</button>${isAdmin?'<button type="button" class="btn secondary" id="restore-full-backup">Restore backup</button>':''}</div></div>`;
}
function userPhotoMarkup(username,photo){
  return typeof photo==='string'&&/^data:image\/(png|jpeg|webp);base64,[a-zA-Z0-9+/]+={0,2}$/.test(photo)
    ?`<img src="${photo}" alt="${esc(username)} profile picture">`
    :esc(getUserInitials(username));
}
function readUserProfilePhoto(file){
  return new Promise((resolve,reject)=>{
    if(!['image/png','image/jpeg','image/webp'].includes(file.type))return reject(Error('Choose a PNG, JPEG, or WebP image.'));
    if(file.size>2*1024*1024)return reject(Error('Profile picture must be smaller than 2 MB.'));
    const reader=new FileReader();
    reader.onerror=()=>reject(Error('Could not read that image.'));
    reader.onload=()=>{
      const data=String(reader.result||'');
      const image=new Image();
      image.onload=()=>resolve(data);
      image.onerror=()=>reject(Error('The selected file is not a valid image.'));
      image.src=data;
    };
    reader.readAsDataURL(file);
  });
}

function getWorkspaceCompanyName(){
  if(window.taxguardDB?.getCompanyName){
    try{return window.taxguardDB.getCompanyName();}catch(e){}
  }
  return localStorage.getItem('taxguard_company_name')||getCurrentUserAuth().company||'TaxGuard';
}

let lastCompanyProfile=null;
function getWorkspaceCompanyProfile(){
  if(window.taxguardDB?.getCompanyProfile){
    try{
      const profile=window.taxguardDB.getCompanyProfile();
      lastCompanyProfile=profile;
      return profile;
    }catch(e){}
  }
  return lastCompanyProfile||{name:getWorkspaceCompanyName(),logo:localStorage.getItem('taxguard_company_logo')||'',description:localStorage.getItem('taxguard_company_description')||''};
}
let companyProfileDraft=null;

function setCompanyLogoSlot(element,logo,company){
  if(!element)return;
  element.classList.add('company-logo-slot');
  if(logo){
    element.innerHTML=`<img src="${logo}" alt="${esc(company)} logo">`;
    element.classList.add('has-company-logo');
  }else{
    element.textContent=getUserInitials(company);
    element.classList.remove('has-company-logo');
  }
}

function applyWorkspaceCompanyProfile(profile){
  lastCompanyProfile=profile;
  const company=profile.name;
  const currentAuth=getCurrentUserAuth();
  const updatedAuth={...currentAuth,company};
  sessionStorage.setItem('taxguard_auth',JSON.stringify(updatedAuth));
  const firmEl=document.querySelector('.firm .firm-info');
  if(firmEl)firmEl.innerHTML=`${esc(company)}<small>${esc(profile.description||'Compliance team')}</small>`;
  const loginDisplay=document.querySelector('#login-company-display');
  if(loginDisplay)loginDisplay.textContent=company;
  setCompanyLogoSlot(document.querySelector('.firm .avatar'),profile.logo,company);
  setCompanyLogoSlot(document.querySelector('.firm-chip .avatar'),profile.logo,company);
}

function persistWorkspaceCompanyProfile(profile){
  const saved=window.taxguardDB?.saveCompanyProfile
    ?window.taxguardDB.saveCompanyProfile(profile)
    :profile;
  if(!window.taxguardDB){
    localStorage.setItem('taxguard_company_name',saved.name);
    localStorage.setItem('taxguard_company_logo',saved.logo||'');
    localStorage.setItem('taxguard_company_description',saved.description||'');
    const users=fetchWorkstationUsers().map(user=>({...user,company_name:saved.name}));
    localStorage.setItem('taxguard_users',JSON.stringify(users));
  }
  applyWorkspaceCompanyProfile(saved);
  return saved;
}

function persistWorkspaceCompanyName(company){
  return persistWorkspaceCompanyProfile({...getWorkspaceCompanyProfile(),name:company}).name;
}

applyWorkspaceCompanyProfile(getWorkspaceCompanyProfile());
window.refreshCompanyProfile=()=>applyWorkspaceCompanyProfile(getWorkspaceCompanyProfile());

function fetchWorkstationUsers(){
  if(window.taxguardDB?.getUsers){
    try{const res=window.taxguardDB.getUsers();if(Array.isArray(res))return res;}catch(e){}
  }
  try{
    const stored=localStorage.getItem('taxguard_users');
    if(stored)return JSON.parse(stored);
  }catch(e){}
  return [];
}

function persistWorkstationUser(userData){
  if(window.taxguardDB?.saveUser){
    return window.taxguardDB.saveUser(userData);
  }
  let users=fetchWorkstationUsers();
  if(userData.id){
    const idx=users.findIndex(u=>u.id===Number(userData.id));
    if(idx>=0){
      users[idx]={
        ...users[idx],
        company_name:userData.company_name||users[idx].company_name,
        profile_photo:userData.profile_photo!==undefined?userData.profile_photo:(users[idx].profile_photo||''),
        role:userData.role||users[idx].role,
        is_active:userData.is_active!==undefined?(userData.is_active?1:0):users[idx].is_active,
        updated_at:new Date().toISOString()
      };
      if(userData.password) users[idx].password=userData.password;
    }
  }else{
    if(users.some(u=>u.username.toLowerCase()===userData.username.toLowerCase()))throw Error('Username already exists.');
    users.push({
      id:Date.now(),
      username:userData.username,
      company_name:userData.company_name||'TaxGuard',
      profile_photo:userData.profile_photo||'',
      role:userData.role||'Staff',
      password:userData.password,
      is_active:userData.is_active!==undefined?(userData.is_active?1:0):1,
      created_at:new Date().toISOString()
    });
  }
  localStorage.setItem('taxguard_users',JSON.stringify(users));
  return users;
}

function deleteWorkstationUser(id){
  if(window.taxguardDB?.deleteUser){
    return window.taxguardDB.deleteUser(id);
  }
  let users=fetchWorkstationUsers();
  users=users.filter(u=>u.id!==Number(id));
  localStorage.setItem('taxguard_users',JSON.stringify(users));
  return users;
}

function openUserAccountModal(userId,initialData=null){
  const users=fetchWorkstationUsers();
  const currentAuth=getCurrentUserAuth();
  const user=userId?users.find(u=>u.id===Number(userId)):null;
  const isEditing=!!user;
  const isCurrent=isEditing&&user.username.toLowerCase()===currentAuth.username.toLowerCase();
  const m=workspaceDialog();
  if(!m)return;

  const totalActive=users.filter(u=>u.is_active).length;
  const cannotDeactivate=isEditing&&user.is_active&&totalActive<=1;
  const canDelete=isEditing&&!isCurrent&&!(user.is_active&&totalActive<=1);

  const usernameVal=initialData?.username!==undefined?initialData.username:(user?.username||'');
  const companyVal=initialData?.company_name!==undefined?initialData.company_name:(user?.company_name||'TaxGuard');
  const roleVal=initialData?.role!==undefined?initialData.role:(user?.role||'Staff');
  const isActiveVal=initialData?.is_active!==undefined?initialData.is_active:((!user||user.is_active)?1:0);
  const passwordVal=initialData?.password!==undefined?initialData.password:'';
  let photoDraft=initialData?.profile_photo!==undefined?initialData.profile_photo:(user?.profile_photo||'');

  m.innerHTML=`
    <h2>${isEditing?(isCurrent?'Edit Your Account Info':'Edit User Account'):'Add New User Account'}</h2>
    <p>${isEditing?'Update workstation identity, display name, role, or change password.':'Create new login credentials for staff or tax associates.'}</p>
    <form id="user-account-form" style="margin-top:16px">
      <label>Profile picture</label>
      <div class="user-photo-editor"><span class="avatar ${photoDraft?'has-user-photo':''}" id="user-photo-preview">${userPhotoMarkup(usernameVal||'New user',photoDraft)}</span>
        <div class="user-photo-actions"><button type="button" class="btn" id="choose-user-photo">Change picture</button><button type="button" class="btn" id="remove-user-photo" ${photoDraft?'':'disabled'}>Remove</button><small>PNG, JPEG, or WebP. Maximum 2 MB.</small></div></div>
      <input type="file" id="user-photo-input" accept="image/png,image/jpeg,image/webp" hidden>
      <small id="user-photo-error" role="status" style="color:#b45309"></small>
      <label for="user-input-username">Username</label>
      <input id="user-input-username" name="username" required ${isEditing?'readonly':''} value="${esc(usernameVal)}" placeholder="e.g. jdelacruz" pattern="^[a-zA-Z0-9._ -]+$" title="Letters, numbers, spaces, dots, dashes, or underscores only" style="${isEditing?'background:#f1f5f9;cursor:not-allowed':''}">
      ${isEditing?'':'<small style="display:block;color:#64748b;font-size:11px;margin-top:3px">Login username (letters, numbers, spaces, dots, dashes, underscores)</small>'}

      <label for="user-input-company">Display / Firm Name</label>
      <input id="user-input-company" name="company_name" required value="${esc(companyVal)}" placeholder="Firm or team display name">

      <div class="form-grid">
        <div>
          <label for="user-input-role">Workstation Role</label>
          <select id="user-input-role" name="role">
            <option value="Admin" ${roleVal==='Admin'?'selected':''}>Admin</option>
            <option value="Staff" ${roleVal==='Staff'?'selected':''}>Staff</option>
            <option value="Tax Associate" ${roleVal==='Tax Associate'?'selected':''}>Tax Associate</option>
            <option value="Auditor" ${roleVal==='Auditor'?'selected':''}>Auditor</option>
          </select>
        </div>
        <div>
          <label for="user-input-status">Account Standing</label>
          <div style="padding:10px 0">
            <label style="display:flex;align-items:center;gap:8px;font-size:12px;cursor:${cannotDeactivate?'not-allowed':'pointer'};margin:0">
              <input type="checkbox" name="is_active" ${isActiveVal?'checked':''} ${cannotDeactivate?'disabled':''} style="width:auto">
              <span>Active Account</span>
            </label>
            ${cannotDeactivate?'<small style="color:#c36959;display:block;font-size:10px;margin-top:4px">Cannot deactivate only active user</small>':''}
          </div>
        </div>
      </div>

      <label for="user-input-password">${isEditing?'Change Password (leave blank to keep current)':'Account Password'}</label>
      <div class="input-with-icon" style="position:relative;display:flex;align-items:center">
        <span class="input-icon" style="position:absolute;left:13px;font-size:13px;color:#8899aa;pointer-events:none;user-select:none">🔒</span>
        <input id="user-input-password" type="password" name="password" ${isEditing?'':'required'} minlength="8" value="${esc(passwordVal)}" placeholder="${isEditing?'Enter at least 8 characters to change':'At least 8 characters'}" style="padding-left:36px;padding-right:42px;width:100%">
        <button type="button" id="toggle-user-password" class="pw-toggle-btn" title="Show password" aria-label="Show password" style="position:absolute;right:8px;background:none;border:0;cursor:pointer;font-size:15px;color:#64748b;padding:4px 6px;line-height:1">👁</button>
      </div>

      <div id="user-modal-error-alert" style="display:none;background:#fff0ee;border:1px solid #fed7d7;color:#c36959;padding:9px 13px;border-radius:6px;font-size:12px;margin-top:14px"></div>

      <div class="modal-actions">
        ${canDelete?'<button type="button" class="btn danger-btn" id="delete-user-from-modal">Delete account</button>':''}
        <button type="button" class="btn" id="cancel-user-modal">Cancel</button>
        <button type="submit" class="btn primary" id="save-user-btn">${isEditing?'Save changes':'Create account'}</button>
      </div>
    </form>
  `;

  m.classList.remove('closing');
  m.showModal();
  m.addEventListener('close',()=>m.classList.remove('report-modal'),{once:true});
  const photoInput=m.querySelector('#user-photo-input');
  const photoPreview=m.querySelector('#user-photo-preview');
  const updatePhotoPreview=()=>{
    photoPreview.innerHTML=userPhotoMarkup(m.querySelector('#user-input-username').value||'New user',photoDraft);
    photoPreview.classList.toggle('has-user-photo',!!photoDraft);
    m.querySelector('#remove-user-photo').disabled=!photoDraft;
  };
  m.querySelector('#choose-user-photo').onclick=()=>photoInput.click();
  m.querySelector('#remove-user-photo').onclick=()=>{photoDraft='';photoInput.value='';updatePhotoPreview();};
  photoInput.onchange=async()=>{
    if(!photoInput.files?.[0])return;
    try{photoDraft=await readUserProfilePhoto(photoInput.files[0]);m.querySelector('#user-photo-error').textContent='';updatePhotoPreview();}
    catch(error){m.querySelector('#user-photo-error').textContent=error.message;photoInput.value='';}
  };
  m.querySelector('#user-input-username').addEventListener('input',updatePhotoPreview);

  const pwInput = m.querySelector('#user-input-password');
  const pwToggle = m.querySelector('#toggle-user-password');
  if(pwInput && pwToggle){
    pwToggle.addEventListener('click', () => {
      const isPw = pwInput.type === 'password';
      pwInput.type = isPw ? 'text' : 'password';
      pwToggle.textContent = isPw ? '🙈' : '👁';
      pwToggle.title = isPw ? 'Hide password' : 'Show password';
      pwToggle.setAttribute('aria-label', isPw ? 'Hide password' : 'Show password');
    });
  }

  m.querySelector('#cancel-user-modal')?.addEventListener('click',()=>{
    closeModal(m,()=>{m.innerHTML='';});
  });
  m.querySelector('#delete-user-from-modal')?.addEventListener('click',()=>{
    confirmDeleteUser(user.id,user.username);
  });
  m.querySelector('#user-account-form')?.addEventListener('submit',e=>{
    e.preventDefault();
    const errorAlert=m.querySelector('#user-modal-error-alert');
    if(errorAlert) errorAlert.style.display='none';
    const fd=new FormData(e.target);
    const username=String(fd.get('username')||'').trim();
    const company_name=String(fd.get('company_name')||'').trim();
    const role=String(fd.get('role')||'Staff');
    const is_active=cannotDeactivate?1:(fd.get('is_active')!==null?1:0);
    const password=String(fd.get('password')||'');

    const accountData={
      id:user?.id,
      username,
      company_name,
      role,
      is_active,
      profile_photo:photoDraft,
      password:password.trim()||undefined
    };

    if(!isEditing){
      if(!username){
        if(errorAlert){errorAlert.textContent='Username is required.';errorAlert.style.display='block';}
        notify('Error: Username is required.');
        return;
      }
      if(!/^[a-zA-Z0-9._ -]+$/.test(username)){
        if(errorAlert){errorAlert.textContent='Username must contain only letters, numbers, spaces, dots, dashes, or underscores.';errorAlert.style.display='block';}
        notify('Error: Username must contain only letters, numbers, spaces, dots, dashes, or underscores.');
        return;
      }
      if(users.some(u=>u.username.toLowerCase()===username.toLowerCase())){
        if(errorAlert){errorAlert.textContent='Username already exists.';errorAlert.style.display='block';}
        notify('Error: Username already exists.');
        return;
      }
      if(!password||password.trim().length<8){
        if(errorAlert){errorAlert.textContent='Password must be at least 8 characters.';errorAlert.style.display='block';}
        notify('Error: Password must be at least 8 characters.');
        return;
      }

      confirmCreateUser(accountData,()=>{
        openUserAccountModal(null,accountData);
      });
      return;
    }

    try{
      persistWorkstationUser(accountData);

      if(isCurrent||(!isEditing&&user?.username===currentAuth.username)){
        const updatedAuth={...currentAuth,company:company_name,role,profile_photo:photoDraft};
        sessionStorage.setItem('taxguard_auth',JSON.stringify(updatedAuth));
        const firmEl=document.querySelector('.firm .firm-info');
        if(firmEl) firmEl.innerHTML=`${esc(company_name)}<small>Compliance team</small>`;
        const loginDisplay=document.querySelector('#login-company-display');
        if(loginDisplay) loginDisplay.textContent=company_name;
        const headerAvatar=document.querySelector('.header-right .avatar');
        if(headerAvatar){
          setUserAvatarSlot(headerAvatar,updatedAuth.username,photoDraft);
        }
        window.refreshCompanyProfile?.();
      }

      closeModal(m,()=>{
        m.innerHTML='';
      });
      render();
      notify('User account updated successfully.');
    }catch(err){
      if(errorAlert){
        errorAlert.textContent=err.message||'Could not save user account.';
        errorAlert.style.display='block';
      }
      notify('Error: '+err.message);
    }
  });
}
document.querySelector('.header-user-avatar')?.addEventListener('click',()=>{
  const auth=getCurrentUserAuth();if(auth.role!=='Admin'){notify('Administrator access is required to edit user accounts.');return;}
  const username=auth.username;
  const user=fetchWorkstationUsers().find(u=>u.username.toLowerCase()===String(username||'').toLowerCase());
  if(user)openUserAccountModal(user.id);
});

function confirmCreateUser(userData,onBack){
  const m=workspaceDialog();
  if(!m)return;
  m.innerHTML=`
    <h2>Confirm New User Account</h2>
    <p>Please review and confirm the account details before adding this user to the workstation.</p>
    
    <div style="background:#f8fafc;border:1px solid var(--line);border-radius:9px;padding:16px 20px;margin:18px 0;display:grid;gap:11px">
      <div style="display:flex;justify-content:space-between;align-items:center;border-bottom:1px solid #edf2f7;padding-bottom:9px">
        <span style="font-size:11px;color:#64748b;text-transform:uppercase;font-weight:600;letter-spacing:0.5px">Login Username</span>
        <strong style="font-size:13px;color:#1e293b">${esc(userData.username)}</strong>
      </div>
      <div style="display:flex;justify-content:space-between;align-items:center;border-bottom:1px solid #edf2f7;padding-bottom:9px">
        <span style="font-size:11px;color:#64748b;text-transform:uppercase;font-weight:600;letter-spacing:0.5px">Display / Firm Name</span>
        <strong style="font-size:13px;color:#1e293b">${esc(userData.company_name)}</strong>
      </div>
      <div style="display:flex;justify-content:space-between;align-items:center;border-bottom:1px solid #edf2f7;padding-bottom:9px">
        <span style="font-size:11px;color:#64748b;text-transform:uppercase;font-weight:600;letter-spacing:0.5px">Workstation Role</span>
        <span class="badge" style="background:#e8f4fd;color:#2766db;font-weight:700">${esc(userData.role)}</span>
      </div>
      <div style="display:flex;justify-content:space-between;align-items:center">
        <span style="font-size:11px;color:#64748b;text-transform:uppercase;font-weight:600;letter-spacing:0.5px">Account Status</span>
        <span class="badge ${userData.is_active?'active':'inactive'}">${userData.is_active?'Active':'Inactive'}</span>
      </div>
    </div>

    <div id="confirm-create-error-alert" style="display:none;background:#fff0ee;border:1px solid #fed7d7;color:#c36959;padding:9px 13px;border-radius:6px;font-size:12px;margin-bottom:16px"></div>

    <p style="font-size:12px;color:#64748b;margin:0 0 16px;line-height:1.5">Are you sure you want to create this account? This user will be authorized to access the TaxGuard workstation.</p>

    <div class="modal-actions">
      <button type="button" class="btn" id="btn-back-create-user">← Back to edit</button>
      <button type="button" class="btn primary" id="btn-confirm-create-user">Confirm &amp; create account</button>
    </div>
  `;

  m.classList.remove('closing');
  m.showModal();

  m.querySelector('#btn-back-create-user')?.addEventListener('click',()=>{
    // This confirmation is read-only. Close only the top layer so the
    // underlying editor and its unsaved account draft remain untouched.
    const editor=m.workspaceParent;
    closeModal(m,()=>{
      if(!editor?.isConnected)return;
      editor.id='modal';
      if(!editor.open)editor.showModal();
    });
  });

  m.querySelector('#btn-confirm-create-user')?.addEventListener('click',()=>{
    const confirmAlert=m.querySelector('#confirm-create-error-alert');
    try{
      persistWorkstationUser(userData);
      const editor=m.workspaceParent;
      closeModal(m,()=>{
        m.innerHTML='';
      });
      if(editor?.open)editor.close();
      render();
      notify('New user account created.');
    }catch(err){
      if(confirmAlert){
        confirmAlert.textContent=err.message||'Could not create user account.';
        confirmAlert.style.display='block';
      }
      notify('Error: '+err.message);
    }
  });
}

function confirmDeleteUser(userId,username){
  const m=workspaceDialog();
  if(!m)return;
  m.innerHTML=`
    <h2>Delete User Account?</h2>
    <p>Are you sure you want to delete account <strong>${esc(username)}</strong>? This user will no longer be able to log in to TaxGuard.</p>
    <div class="modal-actions">
      <button type="button" class="btn" id="cancel-delete-user">Cancel</button>
      <button type="button" class="btn" id="confirm-delete-user-btn" style="background:#c36959;border-color:#c36959;color:white">Delete user</button>
    </div>
  `;
  m.classList.remove('closing');
  m.showModal();
  m.querySelector('#cancel-delete-user')?.addEventListener('click',()=>{
    closeModal(m,()=>{m.innerHTML='';});
  });
  m.querySelector('#confirm-delete-user-btn')?.addEventListener('click',()=>{
    try{
      deleteWorkstationUser(userId);
      const editor=m.workspaceParent;
      closeModal(m,()=>{m.innerHTML='';});
      if(editor?.open)editor.close();
      render();
      notify(`User ${username} deleted.`);
    }catch(err){
      notify('Could not delete user: '+err.message);
    }
  });
}

function emailReminderSettingsPanel(){
  let settings,logs=[];try{settings=database.getEmailSettings();logs=database.getEmailReminderLogs(20);}catch(error){return `<div class="panel email-settings-panel"><div class="panel-head"><div><h2>Email &amp; reminders</h2><p>${esc(error.message)}</p></div></div></div>`;}
  const desktopReady=!!database.saveEmailSettings,checked=value=>settings.thresholds.includes(value)?'checked':'';
  return `<div class="panel email-settings-panel" style="margin-top:24px"><div class="panel-head"><div><h2>Email &amp; deadline reminders</h2><p>Configure SMTP delivery, reminder timing, recipients, and editable message templates.</p></div><span class="badge ${settings.enabled?'active':'inactive'}">${settings.enabled?'Enabled':'Disabled'}</span></div><div class="panel-body"><form id="email-settings-form"><label class="email-enable"><input type="checkbox" name="enabled" ${settings.enabled?'checked':''} ${desktopReady?'':'disabled'}> Automatically check assigned, unfiled tasks every 15 minutes while TaxGuard is running</label><div class="email-settings-grid"><div><label>SMTP server</label><input name="smtpHost" required maxlength="255" value="${esc(settings.smtpHost)}" placeholder="smtp.gmail.com" ${desktopReady?'':'disabled'}></div><div><label>Port</label><input name="smtpPort" type="number" required min="1" max="65535" value="${settings.smtpPort}" ${desktopReady?'':'disabled'}></div><div><label>Security</label><select name="security" ${desktopReady?'':'disabled'}>${[['starttls','STARTTLS'],['tls','TLS / SSL'],['none','None']].map(([value,label])=>`<option value="${value}" ${settings.security===value?'selected':''}>${label}</option>`).join('')}</select></div><div><label>SMTP username</label><input name="smtpUser" maxlength="255" value="${esc(settings.smtpUser)}" ${desktopReady?'':'disabled'}></div><div><label>App password</label><input name="password" type="password" autocomplete="new-password" placeholder="${settings.passwordConfigured?'Saved securely · leave blank to keep':'Enter provider app password'}" ${desktopReady?'':'disabled'}><small>${settings.passwordConfigured?'A protected password is saved for this Windows account.':'Use an app password instead of your normal email password.'}</small></div><div><label>Sender name</label><input name="senderName" maxlength="120" value="${esc(settings.senderName)}" placeholder="TaxGuard Compliance" ${desktopReady?'':'disabled'}></div><div><label>Sender email</label><input name="senderEmail" type="email" value="${esc(settings.senderEmail)}" placeholder="reminders@example.com" ${desktopReady?'':'disabled'}></div><div class="email-recipient-field"><label>Reminder recipients</label><textarea name="recipients" rows="2" placeholder="person@example.com, manager@example.com" ${desktopReady?'':'disabled'}>${esc(settings.recipients)}</textarea><small>Separate multiple addresses with commas. Each address receives its own duplicate-safe reminder.</small></div></div><fieldset class="email-thresholds"><legend>Send reminders</legend>${[[7,'7 days before'],[3,'3 days before'],[0,'Due today'],[-1,'Once overdue']].map(([value,label])=>`<label><input type="checkbox" name="threshold" value="${value}" ${checked(value)} ${desktopReady?'':'disabled'}>${label}</label>`).join('')}</fieldset><div class="email-template-grid"><div><label>Email subject</label><input name="subjectTemplate" maxlength="500" value="${esc(settings.subjectTemplate)}" ${desktopReady?'':'disabled'}><label>Email message</label><textarea name="bodyTemplate" rows="9" maxlength="4000" ${desktopReady?'':'disabled'}>${esc(settings.bodyTemplate)}</textarea><small>Available: {client_name}, {form_code}, {period}, {due_date}, {internal_deadline}, {assigned_employee}, {priority}, {days_remaining}</small></div><div><label>Live preview</label><div id="email-template-preview" class="email-template-preview"></div><label>Test recipient</label><input id="email-test-recipient" type="email" placeholder="test@example.com" ${desktopReady?'':'disabled'}><div class="email-test-actions"><button type="button" class="btn" id="send-test-email" ${desktopReady?'':'disabled'}>Send test email</button><button type="button" class="btn" id="run-email-reminders" ${desktopReady?'':'disabled'}>Run reminder check now</button></div></div></div><div class="modal-actions"><button class="btn primary" ${desktopReady?'':'disabled'}>Save email settings</button></div>${desktopReady?'':'<div class="deadline-note">Email credentials and sending are available in the Windows desktop app because the password uses Windows encryption.</div>'}</form></div><div class="email-log"><h3>Recent reminder delivery</h3><div class="table-scroll"><table><thead><tr><th>Time</th><th>Obligation</th><th>Recipient</th><th>Status</th></tr></thead><tbody>${logs.map(log=>`<tr><td>${esc(log.attemptedAt)}</td><td>${esc(log.obligationKey)}<br><span class="period">${esc(log.threshold==='-1'?'Overdue':log.threshold+' day(s) before')}</span></td><td>${esc(log.recipient)}</td><td>${badge(log.status==='sent'?'Complete':log.status==='failed'?'Incomplete':'Pending')}${log.error?`<br><span class="period">${esc(log.error)}</span>`:''}</td></tr>`).join('')||'<tr><td colspan="4" class="empty">No reminder emails have been attempted.</td></tr>'}</tbody></table></div></div></div>`;
}
function updateEmailTemplatePreview(form){
  const sample={client_name:'Sample Client Corporation',client_email:'client@example.com',form_code:'2550-Q',period:'Q3 2026',due_date:'2026-10-25',internal_deadline:'2026-10-20',assigned_employee:'Tax Associate',priority:'High',days_remaining:'3'},fill=value=>String(value||'').replace(/\{([a-z_]+)\}/g,(_match,key)=>sample[key]||'');
  const preview=form.querySelector('#email-template-preview');if(preview)preview.innerHTML=`<strong>${esc(fill(form.elements.subjectTemplate.value))}</strong><pre>${esc(fill(form.elements.bodyTemplate.value))}</pre>`;
}
const bindBeforeEmailSettings=bind;
bind=function(){bindBeforeEmailSettings();const form=document.querySelector('#email-settings-form');if(form)updateEmailTemplatePreview(form);};
const expandedEmailReminderSettingsPanel=emailReminderSettingsPanel;
emailReminderSettingsPanel=function(){
  let settings,logs=[];try{settings=database.getEmailSettings();logs=database.getEmailReminderLogs(20);}catch(error){return `<div class="panel email-settings-panel"><div class="panel-head"><div><h2>Email &amp; reminders</h2><p>${esc(error.message)}</p></div></div></div>`;}
  const desktopReady=!!database.saveEmailSettings,internalCount=settings.recipients.split(',').map(value=>value.trim()).filter(Boolean).length,recipientMode=settings.recipientMode||'internal',recipientCount=recipientMode==='client'?'Client email':recipientMode==='both'?`Client email + ${internalCount} internal recipient${internalCount===1?'':'s'}`:`${internalCount} internal recipient${internalCount===1?'':'s'}`,timingLabels={7:'7 days before',3:'3 days before',0:'Due today','-1':'Once overdue'},timings=settings.thresholds.map(value=>timingLabels[value]).filter(Boolean).join(' · ')||'Not configured';
  return `<div class="panel email-settings-panel email-settings-summary" style="margin-top:24px"><div class="panel-head"><div><h2>Email &amp; deadline reminders</h2><p>Review the current delivery setup and open an editor only when changes are needed.</p></div><span class="badge ${settings.enabled?'active':'inactive'}">${settings.enabled?'Enabled':'Disabled'}</span></div><div class="panel-body"><div class="email-summary-grid"><div><small>SMTP server</small><strong>${esc(settings.smtpHost||'Not configured')}${settings.smtpHost?`:${settings.smtpPort}`:''}</strong></div><div><small>Security</small><strong>${esc(settings.security==='tls'?'TLS / SSL':settings.security==='starttls'?'STARTTLS':settings.security==='none'?'None':'Not configured')}</strong></div><div><small>Credential</small><strong>${settings.passwordConfigured?'Protected password saved':'Not configured'}</strong></div><div><small>Sender</small><strong>${esc(settings.senderName||'Not configured')}</strong><span>${esc(settings.senderEmail||'')}</span></div><div><small>SMTP username</small><strong>${esc(settings.smtpUser||'Not configured')}</strong></div><div><small>Recipients</small><strong>${recipientCount} configured</strong><span>${esc(settings.recipients||'No recipients')}</span></div><div class="email-summary-timing"><small>Reminder schedule</small><strong>${esc(timings)}</strong></div><div><small>Last updated</small><strong>${esc(settings.updatedAt||'Not yet saved')}</strong></div></div><div class="email-summary-actions"><button type="button" class="btn primary" id="edit-email-configuration" ${desktopReady?'':'disabled'}>Edit email configuration</button><button type="button" class="btn" id="edit-reminder-content" ${desktopReady?'':'disabled'}>Edit reminder content</button><input id="email-test-recipient" type="email" placeholder="Test recipient email" ${desktopReady?'':'disabled'}><button type="button" class="btn" id="send-test-email" ${desktopReady?'':'disabled'}>Send test email</button><button type="button" class="btn" id="run-email-reminders" ${desktopReady?'':'disabled'}>Run reminder check now</button></div>${desktopReady?'':'<div class="deadline-note">Email credentials and sending are available in the Windows desktop app.</div>'}</div><div class="email-log"><h3>Recent reminder delivery</h3><div class="table-scroll"><table><thead><tr><th>Time</th><th>Obligation</th><th>Recipient</th><th>Status</th></tr></thead><tbody>${logs.map(log=>`<tr><td>${esc(log.attemptedAt)}</td><td>${esc(log.obligationKey)}<br><span class="period">${esc(log.threshold==='-1'?'Overdue':log.threshold+' day(s) before')}</span></td><td>${esc(log.recipient)}</td><td>${badge(log.status==='sent'?'Complete':log.status==='failed'?'Incomplete':'Pending')}${log.error?`<br><span class="period">${esc(log.error)}</span>`:''}</td></tr>`).join('')||'<tr><td colspan="4" class="empty">No reminder emails have been attempted.</td></tr>'}</tbody></table></div></div></div>`;
};
function emailSettingsPayload(settings,form,includeContent=false){
  const data=new FormData(form);return {enabled:form.elements.enabled?!!form.elements.enabled.checked:settings.enabled,smtpHost:String(data.get('smtpHost')??settings.smtpHost),smtpPort:Number(data.get('smtpPort')??settings.smtpPort),security:String(data.get('security')??settings.security),smtpUser:String(data.get('smtpUser')??settings.smtpUser),senderName:String(data.get('senderName')??settings.senderName),senderEmail:String(data.get('senderEmail')??settings.senderEmail),recipientMode:String(data.get('recipientMode')??settings.recipientMode??'internal'),recipients:String(data.get('recipients')??settings.recipients),thresholds:form.querySelectorAll('[name="threshold"]').length?data.getAll('threshold').map(Number):settings.thresholds,subjectTemplate:includeContent?String(data.get('subjectTemplate')):settings.subjectTemplate,bodyTemplate:includeContent?String(data.get('bodyTemplate')):settings.bodyTemplate};
}
function openEmailConfigurationDialog(){
  const settings=database.getEmailSettings(),dialog=workspaceDialog(),checked=value=>settings.thresholds.includes(value)?'checked':'';dialog.classList.add('email-configuration-dialog');
  const mode=settings.recipientMode||'internal';
  dialog.innerHTML=`<h2>Email configuration</h2><p>Configure the protected SMTP account, sender, recipients, and automatic reminder timing.</p><form id="email-configuration-form"><label class="email-enable"><input type="checkbox" name="enabled" ${settings.enabled?'checked':''}> Automatically check assigned, unfiled tasks every 15 minutes while TaxGuard is running</label><div class="email-settings-grid"><div><label>SMTP server</label><input name="smtpHost" required maxlength="255" value="${esc(settings.smtpHost)}" placeholder="smtp.gmail.com"></div><div><label>Port</label><input name="smtpPort" type="number" required min="1" max="65535" value="${settings.smtpPort}"></div><div><label>Security</label><select name="security">${[['starttls','STARTTLS'],['tls','TLS / SSL'],['none','None']].map(([value,label])=>`<option value="${value}" ${settings.security===value?'selected':''}>${label}</option>`).join('')}</select></div><div><label>SMTP username</label><input name="smtpUser" maxlength="255" value="${esc(settings.smtpUser)}"></div><div><label>App password</label><input name="password" type="password" autocomplete="new-password" placeholder="${settings.passwordConfigured?'Saved securely · leave blank to keep':'Enter provider app password'}"><small>${settings.passwordConfigured?'A protected password is saved for this Windows account.':'Use an app password instead of your normal email password.'}</small></div><div><label>Sender name</label><input name="senderName" maxlength="120" value="${esc(settings.senderName)}" placeholder="TaxGuard Compliance"></div><div><label>Sender email</label><input name="senderEmail" type="email" value="${esc(settings.senderEmail)}" placeholder="reminders@example.com"></div><div><label>Send reminders to</label><select name="recipientMode">${[['client','Each active client email'],['internal','Internal recipients only'],['both','Client email and internal recipients']].map(([value,label])=>`<option value="${value}" ${mode===value?'selected':''}>${label}</option>`).join('')}</select><small>Every client receives a separate message containing only that client's filing details.</small></div><div class="email-recipient-field"><label>Internal reminder recipients</label><textarea name="recipients" rows="3" placeholder="person@example.com, manager@example.com">${esc(settings.recipients)}</textarea><small>Required for Internal or Both. Client-only mode uses the email saved in each active client profile.</small></div></div><fieldset class="email-thresholds"><legend>Send reminders</legend>${[[7,'7 days before'],[3,'3 days before'],[0,'Due today'],[-1,'Once overdue']].map(([value,label])=>`<label><input type="checkbox" name="threshold" value="${value}" ${checked(value)}>${label}</label>`).join('')}</fieldset><div class="modal-actions"><button type="button" class="btn" id="cancel-email-configuration">Cancel</button><button class="btn primary">Save configuration</button></div></form>`;
  const companyProfile=getWorkspaceCompanyProfile(),senderInput=dialog.querySelector('[name="senderName"]'),senderEmailInput=dialog.querySelector('[name="senderEmail"]'),senderField=senderInput.closest('div'),senderPreview=document.createElement('div');
  senderPreview.className='email-sender-preview';
  const refreshSenderPreview=()=>{const displayName=senderInput.value.trim()||companyProfile.name,senderLogo=companyProfile.logo?`<img src="${companyProfile.logo}" alt="${esc(companyProfile.name)} logo">`:`<span>${esc(getUserInitials(displayName))}</span>`;senderPreview.innerHTML=`${senderLogo}<div><small>Email sender preview</small><strong>${esc(displayName)}</strong><span>${esc(senderEmailInput.value.trim()||'Sender email not configured')}</span></div>`;};
  senderField.append(senderPreview);senderField.insertAdjacentHTML('beforeend','<small>The company logo is included inside branded emails. To show it as the circular inbox avatar, upload the same logo to the sender account with your email provider.</small>');senderInput.addEventListener('input',refreshSenderPreview);senderEmailInput.addEventListener('input',refreshSenderPreview);refreshSenderPreview();
  dialog.querySelector('#cancel-email-configuration').onclick=()=>dismissWorkspaceDialog(dialog);
  dialog.querySelector('#email-configuration-form').onsubmit=async event=>{event.preventDefault();const password=String(new FormData(event.target).get('password')||'');try{await database.saveEmailSettings(emailSettingsPayload(settings,event.target),password,false);closeModal(dialog);render();notify('Email configuration saved.');}catch(error){notify('Could not save email configuration: '+error.message);}};
  dialog.showModal();
}
function openReminderContentDialog(){
  const settings=database.getEmailSettings(),dialog=workspaceDialog();dialog.classList.add('email-content-dialog');
  dialog.innerHTML=`<h2>Reminder content</h2><p>Adjust the subject and message used for automatic deadline emails.</p><form id="email-content-form"><div class="email-template-grid"><div><label>Email subject</label><input name="subjectTemplate" maxlength="500" required value="${esc(settings.subjectTemplate)}"><label>Email message</label><textarea name="bodyTemplate" rows="11" maxlength="4000" required>${esc(settings.bodyTemplate)}</textarea><small>Available: {client_name}, {client_email}, {form_code}, {period}, {due_date}, {internal_deadline}, {assigned_employee}, {priority}, {days_remaining}</small></div><div><label>Live preview</label><div id="email-template-preview" class="email-template-preview"></div></div></div><div class="modal-actions"><button type="button" class="btn" id="cancel-reminder-content">Cancel</button><button class="btn primary">Save reminder content</button></div></form>`;
  const form=dialog.querySelector('#email-content-form'),refresh=()=>updateEmailTemplatePreview(form);form.addEventListener('input',refresh);dialog.querySelector('#cancel-reminder-content').onclick=()=>dismissWorkspaceDialog(dialog);form.onsubmit=async event=>{event.preventDefault();try{await database.saveEmailSettings(emailSettingsPayload(settings,event.target,true),'',false);closeModal(dialog);render();notify('Reminder content saved.');}catch(error){notify('Could not save reminder content: '+error.message);}};
  dialog.showModal();refresh();
}
function showEmailSendingModal(title,detail){
  const dialog=document.createElement('dialog');dialog.className='email-sending-dialog';dialog.setAttribute('aria-labelledby','email-sending-title');dialog.setAttribute('aria-describedby','email-sending-detail');dialog.innerHTML=`<div class="email-sending-spinner" aria-hidden="true"></div><h2 id="email-sending-title">${esc(title)}</h2><p id="email-sending-detail">${esc(detail)}</p><small>Please keep TaxGuard open until this finishes.</small>`;
  dialog.addEventListener('cancel',event=>event.preventDefault());dialog.addEventListener('close',()=>dialog.remove(),{once:true});document.body.append(dialog);dialog.showModal();
  return {close:afterClose=>closeModal(dialog,afterClose)};
}
async function openReminderCheckDialog(){
  const preview=await database.previewEmailReminders(),dialog=workspaceDialog();dialog.classList.add('reminder-check-dialog');
  const rows=Array.isArray(preview.rows)?preview.rows:[],available=rows.filter(row=>row.available).length;
  const timing=row=>row.daysRemaining<0?`${Math.abs(row.daysRemaining)} day(s) overdue`:row.daysRemaining===0?'Due today':`${row.daysRemaining} day(s) remaining`;
  dialog.innerHTML=`<h2>Available reminder emails</h2><p>Review the recipients below. Nothing is sent until you confirm the selected rows.</p><form id="reminder-check-form"><div class="reminder-check-toolbar"><span id="reminder-selection-count">${available} of ${available} available reminders selected</span><div><button type="button" class="btn" id="select-all-reminders">Select all</button><button type="button" class="btn" id="clear-all-reminders">Clear all</button></div></div><div class="reminder-check-table"><table><thead><tr><th aria-label="Select reminder"></th><th>Client</th><th>Recipient</th><th>Filing</th><th>Due date</th><th>Status</th></tr></thead><tbody>${rows.map(row=>`<tr class="${row.available?'reminder-ready':'reminder-unavailable'}"><td><input type="checkbox" name="reminder" value="${esc(row.id)}" ${row.available?'checked':'disabled'} aria-label="Select reminder for ${esc(row.clientName)}"></td><td><strong>${esc(row.clientName)}</strong></td><td>${esc(row.recipient)}</td><td><strong>${esc(row.formCode)}</strong><span>${esc(row.period)}</span></td><td>${esc(row.dueDate)}<span>${esc(timing(row))}</span></td><td><span class="reminder-state ${row.available?'ready':'unavailable'}">${esc(row.reason)}</span></td></tr>`).join('')||'<tr><td colspan="6" class="empty">No obligations currently match the configured reminder timings.</td></tr>'}</tbody></table></div><div class="modal-actions"><button type="button" class="btn" id="cancel-reminder-check">Cancel</button><button class="btn primary" id="send-selected-reminders" ${available?'':'disabled'}>Send selected reminders</button></div></form>`;
  const form=dialog.querySelector('#reminder-check-form'),checks=()=>[...form.querySelectorAll('input[name="reminder"]:not(:disabled)')],count=dialog.querySelector('#reminder-selection-count'),send=dialog.querySelector('#send-selected-reminders');
  const refresh=()=>{const selected=checks().filter(input=>input.checked).length;count.textContent=`${selected} of ${available} available reminders selected`;send.disabled=selected===0;};
  dialog.querySelector('#select-all-reminders').onclick=()=>{checks().forEach(input=>input.checked=true);refresh();};
  dialog.querySelector('#clear-all-reminders').onclick=()=>{checks().forEach(input=>input.checked=false);refresh();};
  dialog.querySelector('#cancel-reminder-check').onclick=()=>dismissWorkspaceDialog(dialog);
  form.addEventListener('change',refresh);
  form.onsubmit=async event=>{event.preventDefault();const selected=checks().filter(input=>input.checked).map(input=>input.value);if(!selected.length)return;const loading=showEmailSendingModal('Sending reminder emails',`Sending ${selected.length} selected reminder${selected.length===1?'':'s'}…`);try{send.disabled=true;send.textContent='Sending reminders…';const result=await database.runEmailReminders(selected);loading.close(()=>{closeModal(dialog);render();notify('Reminder check finished: '+result.message);});}catch(error){loading.close(()=>{send.disabled=false;send.textContent='Send selected reminders';notify('Reminder sending failed: '+error.message);});}};
  dialog.showModal();refresh();
}
settings=function(){
  const current=document.body.dataset.theme||'blue';
  const obs=obligations();
  const done=obs.filter(o=>o.filing).length;
  const over=obs.filter(o=>!o.filing&&o.due<today).length;
  const pct=obs.length?Math.round(done/obs.length*100):0;

  const currentAuth=getCurrentUserAuth();
  const isAdmin=currentAuth.role==='Admin';
  const users=isAdmin?fetchWorkstationUsers():[];
  const companyProfile=companyProfileDraft||getWorkspaceCompanyProfile();
  const companyName=companyProfile.name;
  const companyLogoPreview=companyProfile.logo
    ?`<img src="${companyProfile.logo}" alt="${esc(companyName)} logo">`
    :`<span>${esc(getUserInitials(companyName))}</span>`;
  const usersRowsHtml=users.map(u=>{
    const isCurrent=u.username.toLowerCase()===currentAuth.username.toLowerCase();
    const initials=getUserInitials(u.username);
    const roleColors={
      Admin:{bg:'#eef4fd',text:'#2766db',border:'#d0e2fb'},
      Staff:{bg:'#f0fdf4',text:'#16866b',border:'#bbf7d0'},
      'Tax Associate':{bg:'#faf5ff',text:'#7656c7',border:'#e9d5ff'},
      Auditor:{bg:'#fffbeb',text:'#b45309',border:'#fde68a'}
    }[u.role]||{bg:'#edf2f7',text:'#334e68',border:'#cbd5e1'};

    return `<tr class="user-account-row" data-user-id="${u.id}" role="button" tabindex="0" aria-label="Edit user ${esc(u.username)}">
      <td style="padding:12px 16px">
        <div style="display:flex;align-items:center;gap:10px">
          <span class="avatar ${u.profile_photo?'has-user-photo':''}" style="width:30px;height:30px;min-width:30px;font-size:11px;font-weight:700;background:#e2e8f0;color:#334e68">${userPhotoMarkup(u.username,u.profile_photo)}</span>
          <div>
            <strong style="font-size:13px">${esc(u.username)}</strong>
            ${isCurrent?'<span class="badge" style="background:#e8f4fd;color:#2766db;font-weight:700;margin-left:6px;font-size:9.5px;vertical-align:middle">Current Account</span>':''}
          </div>
        </div>
      </td>
      <td style="padding:12px 16px;color:#334e68">${esc(u.company_name||'TaxGuard')}</td>
      <td style="padding:12px 16px">
        <span class="badge" style="background:${roleColors.bg};color:${roleColors.text};border:1px solid ${roleColors.border};font-weight:700">${esc(u.role||'Staff')}</span>
      </td>
      <td style="padding:12px 16px">
        ${u.is_active?'<span class="badge active">Active</span>':'<span class="badge inactive">Inactive</span>'}
      </td>
    </tr>`;
  }).join('');

  return heading('Settings','Personalize the TaxGuard workspace.','')+`
    <div class="profile-settings-grid" ${isAdmin?'':'hidden'}><div class="panel company-settings-panel">
      <div class="panel-head"><div><h2>Company Profile</h2><p>Set the firm name and logo shown throughout this workspace and in reports.</p></div></div>
      <div class="panel-body">
        <form id="company-profile-form" class="company-profile-form">
          <div class="company-logo-editor">
            <button type="button" class="company-logo-preview ${companyProfile.logo?'has-logo':''}" id="company-logo-preview" aria-label="Preview or change company logo" title="Preview or change company logo">${companyLogoPreview}</button>
            <div><span>Company Logo</span><small>Click the logo to preview or change it.</small><input id="company-logo-input" name="company_logo" type="file" hidden accept="image/png,image/jpeg,image/webp,image/gif,image/bmp,image/x-icon,image/vnd.microsoft.icon,.jpg,.jpeg,.jfif,.ico"><small id="company-logo-error" class="company-logo-error" aria-live="polite"></small></div>
          </div>
          <div class="company-name-editor"><label for="company-name-input" style="margin-top:0">Company / Firm Name</label><input id="company-name-input" name="company_name" required maxlength="120" value="${esc(companyName)}"></div>
          <div class="company-description-editor"><label for="company-description-input">Company Description</label><textarea id="company-description-input" name="company_description" maxlength="500" rows="2" placeholder="Briefly describe your company">${esc(companyProfile.description||'')}</textarea></div>
          <button type="submit" class="btn primary company-profile-save">Save company profile</button>
        </form>
      </div>
    </div>
    <div class="panel custom-fields-panel"><div class="panel-head"><div><h2>Client list fields</h2><p>Manage extra details shown for each client.</p></div></div><div class="panel-body"><div class="selected-pills">${customClientFields.map(field=>`<span class="form-pill">${esc(field)} <button type="button" data-edit-client-field="${esc(field)}" aria-label="Rename ${esc(field)}" title="Rename field">✎</button><button type="button" data-remove-client-field="${esc(field)}" aria-label="Remove ${esc(field)}" title="Remove field">×</button></span>`).join('')||'<span class="subtle">No custom fields.</span>'}</div><form id="add-client-field-form" class="storage-actions"><input id="new-client-field" maxlength="50" required placeholder="Field name, e.g. RDO"><button class="btn secondary">Add field</button></form></div></div></div>
    <div class="settings-grid">
      <div class="panel settings-panel">
        <div class="panel-head"><div><h2>Color theme</h2><p>Choose a preset workspace accent color.</p></div></div>
        <div class="theme-options">${[['blue','Blue'],['navy','Navy'],['green','Green'],['purple','Purple'],['orange','Orange'],['red','Red']].map(([v,l])=>`<button class="theme-option ${current===v?'active':''}" data-theme="${v}"><span class="theme-swatch ${v}"></span><span>${l}</span>${current===v?'<b>✓</b>':''}</button>`).join('')}</div>
      </div>
      <div class="panel storage-panel"><div class="panel-head"><div><h2>Data export${isAdmin?' &amp; import':''}</h2><p>Choose specific records to ${isAdmin?'move between TaxGuard workstations':'export from TaxGuard'}.</p></div></div><div class="panel-body data-transfer-actions"><button type="button" class="btn secondary" id="open-data-export">Export selected data</button>${isAdmin?'<button type="button" class="btn secondary" id="open-data-import">Import selected data</button>':''}<small>Excel workbooks include selected client profiles and filing records. User accounts and passwords are excluded.</small></div></div>
    </div>
    ${isAdmin?`${emailReminderSettingsPanel()}<div class="panel users-panel" style="margin-top:24px"><div class="panel-head"><div><h2>User Account Management</h2><p>Manage workstation accounts.</p></div><button type="button" class="btn primary" id="btn-add-user">+ Add user account</button></div><div class="panel-body" style="padding:0"><div class="table-scroll"><table><thead><tr><th>User account</th><th>Firm / display name</th><th>Role</th><th>Status</th></tr></thead><tbody>${usersRowsHtml}</tbody></table></div></div></div>${auditLogPanel(true)}`:''}
    <div class="panel reports-panel" style="margin-top:24px"><div class="panel-head"><div><h2>Compliance &amp; Audit Reports</h2><p>Click any report card below to open its executive preview with visual charts, custom commentary, and PDF or Excel export.</p></div><span class="subtle">${year} TAX YEAR</span></div><div class="panel-body"><div class="report-stat-strip"><div class="report-stat-card"><small>Total obligations (${year})</small><strong>${obs.length}</strong></div><div class="report-stat-card"><small>Filings completed</small><strong style="color:var(--green)">${done}</strong></div><div class="report-stat-card"><small>Compliance rate</small><strong>${pct}%</strong></div><div class="report-stat-card"><small>Overdue items</small><strong style="color:${over>0?'#c36959':'var(--ink)'}">${over}</strong></div></div><div class="reports-grid"><div class="report-card" id="open-report-preview" data-report="summary" role="button" tabindex="0"><div class="report-card-head"><span class="report-icon">📊</span><div><strong>Annual Compliance Summary</strong><small>Client compliance standing, completion percentage, and obligation counts for ${year}.</small></div></div><div class="report-card-footer"><span class="report-open-link">👁️ Open preview &amp; export &rarr;</span><span class="badge" style="background:#eef4fd;color:#2766db;font-weight:600">PDF / Excel</span></div></div><div class="report-card" id="export-filings-report" data-report="filings" role="button" tabindex="0"><div class="report-card-head"><span class="report-icon">📑</span><div><strong>Filing Audit Log</strong><small>Detailed submission trail with BIR confirmation numbers, filing dates, and periods.</small></div></div><div class="report-card-footer"><span class="report-open-link">👁️ Open preview &amp; export &rarr;</span><span class="badge" style="background:#eef4fd;color:#2766db;font-weight:600">PDF / Excel</span></div></div><div class="report-card" id="export-clients-report" data-report="clients" role="button" tabindex="0"><div class="report-card-head"><span class="report-icon">👥</span><div><strong>Client Master Roster</strong><small>Complete directory of registered taxpayers, TINs, tax types, and required BIR forms.</small></div></div><div class="report-card-footer"><span class="report-open-link">👁️ Open preview &amp; export &rarr;</span><span class="badge" style="background:#eef4fd;color:#2766db;font-weight:600">PDF / Excel</span></div></div></div></div></div>${backupSettingsPanel(isAdmin)}`;
};
const dataSectionLabels={clients:'Clients & tax profiles',filings:'Filing records',forms:'Form schedules',documents:'Client documents',companyProfile:'Company profile'};
function dataSectionChoices(available,defaults=available){
  return `<div class="data-section-choices">${available.map(key=>`<label><input type="checkbox" name="data-section" value="${key}" ${defaults.includes(key)?'checked':''}><span>${dataSectionLabels[key]}</span></label>`).join('')}</div>`;
}
function selectedDataSections(dialog){return [...dialog.querySelectorAll('input[name="data-section"]:checked')].map(input=>input.value);}
function openDataExportDialog(){
  if(!database?.exportDataXlsx){notify('Selective export requires SQLite.');return;}
  const dialog=workspaceDialog();
  const clients=(state.clients||[]).slice().sort((a,b)=>String(a.name).localeCompare(String(b.name)));
  const currentYear=new Date().getFullYear();
  dialog.classList.add('data-export-modal');
  dialog.innerHTML=`<h2>Export client data</h2><p>Select clients and a year range. Each selected client includes their profile and filing records for the selected years.</p><div class="data-client-toolbar"><input id="export-client-search" type="search" placeholder="Search by client name or TIN"></div><form id="data-export-form"><div class="data-transfer-client-table"><table><thead><tr><th><input type="checkbox" id="select-all-export-clients" aria-label="Select or clear all visible clients"></th><th>Client</th><th>TIN</th><th>Status</th></tr></thead><tbody>${clients.map(c=>clientSelectionRow(c,'export-client','data-client-search',false)).join('')}</tbody></table></div><div class="data-transfer-year-range"><label>From year<input type="number" id="export-year-from" min="2000" max="2100" value="${currentYear}"></label><label>To year<input type="number" id="export-year-to" min="2000" max="2100" value="${currentYear}"></label></div><div class="modal-actions"><button type="button" class="btn" id="cancel-data-export">Cancel</button><button class="btn primary">Export Excel workbook</button></div></form>`;
  const rows=[...dialog.querySelectorAll('[data-client-search]')];
  const selectAll=dialog.querySelector('#select-all-export-clients');
  const updateSelection=()=>{const visible=rows.filter(row=>!row.hidden),selected=visible.filter(row=>row.querySelector('input').checked).length;selectAll.checked=visible.length>0&&selected===visible.length;selectAll.indeterminate=selected>0&&selected<visible.length;};
  dialog.querySelector('#export-client-search').oninput=e=>{const query=e.target.value.trim().toLowerCase();rows.forEach(row=>row.hidden=!!query&&!row.dataset.clientSearch.includes(query));updateSelection();};
  selectAll.onchange=()=>{rows.filter(row=>!row.hidden).forEach(row=>row.querySelector('input').checked=selectAll.checked);updateSelection();};
  dialog.querySelector('.data-transfer-client-table').onchange=updateSelection;
  dialog.querySelector('#cancel-data-export').onclick=()=>closeModal(dialog);
  dialog.querySelector('#data-export-form').onsubmit=async e=>{
    e.preventDefault();
    try{
      const clientIds=[...dialog.querySelectorAll('input[name="export-client"]:checked')].map(input=>Number(input.value));
      const yearFrom=Number(dialog.querySelector('#export-year-from').value),yearTo=Number(dialog.querySelector('#export-year-to').value);
      if(!clientIds.length){notify('Select at least one client.');return;}
      if(!Number.isInteger(yearFrom)||!Number.isInteger(yearTo)||yearFrom>yearTo){notify('Enter a valid year range.');return;}
      const options={clientIds,yearFrom,yearTo};
      if(database.saveDataXlsx){
        const result=await database.saveDataXlsx(['clients','filings'],options);
        if(result?.saved){closeModal(dialog);notify('Selected data exported.');}else notify('Export cancelled.');
        return;
      }
      const base64=await database.exportDataXlsx(['clients','filings'],options);
      const bytes=Uint8Array.from(atob(base64),character=>character.charCodeAt(0));
      const url=URL.createObjectURL(new Blob([bytes],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'}));
      const link=document.createElement('a');link.href=url;link.download=`TaxGuard-data-${new Date().toISOString().slice(0,10)}.xlsx`;link.click();setTimeout(()=>URL.revokeObjectURL(url),30000);
      closeModal(dialog);notify('Selected data exported.');
    }catch(error){notify('Export failed: '+error.message);}
  };
  dialog.showModal();
}
function dataImportSummary(summary,sections){
  return `<div class="data-import-preview"><strong>Import preview</strong><ul>${sections.map(key=>{
    const info=summary[key];
    const detail=key==='forms'?`${info.new} new, ${info.updated} updated`:key==='companyProfile'?'Company name and logo will be replaced':`${info.new} new, ${info.skipped} already present`;
    return `<li>${dataSectionLabels[key]}: ${detail}</li>`;
  }).join('')}</ul><small>Existing clients with the same TIN and filings with the same key are kept. Only selected categories are imported.</small></div>`;
}
function openDataImportDialog(){
  if(!database?.importData){notify('Selective import requires SQLite.');return;}
  const dialog=workspaceDialog();
  dialog.classList.add('data-export-modal');
  dialog.innerHTML=`<h2>Import client data</h2><p>Choose a TaxGuard Excel export, then select the clients and filing years to import. Existing clients and filings are preserved.</p><input id="data-import-file" type="file" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"><div id="data-import-sections"></div><div id="data-import-status" role="status"></div><div class="modal-actions"><button type="button" class="btn" id="cancel-data-import">Cancel</button><button type="button" class="btn primary" id="confirm-data-import" disabled>Import selected data</button></div>`;
  dialog.querySelector('#cancel-data-import').onclick=()=>closeModal(dialog);
  const status=dialog.querySelector('#data-import-status'),choices=dialog.querySelector('#data-import-sections'),confirm=dialog.querySelector('#confirm-data-import');
  let selectedFile=null,payload=null;
  const sections=()=>payload?.sections?.filings?['clients','filings']:['clients'];
  const scopedPayload=()=>{
    if(!payload)return payload;
    const ids=new Set([...dialog.querySelectorAll('input[name="import-client"]:checked')].map(input=>Number(input.value)));
    const from=Number(dialog.querySelector('#import-year-from')?.value),to=Number(dialog.querySelector('#import-year-to')?.value);
    const clients=(payload.sections.clients||[]).filter(c=>ids.has(Number(c.id)));
    const filings=Object.fromEntries(Object.entries(payload.sections.filings||{}).filter(([key])=>{const parts=key.split(':');const year=Number(parts[1]);return ids.has(Number(parts[0]))&&year>=from&&year<=to;}));
    return {...payload,sections:{clients,...(payload.sections.filings?{filings}:{})},references:{clients:clients.map(c=>({id:c.id,tin:c.tin}))}};
  };
  const preview=()=>{
    confirm.disabled=true;
    if(!dialog.querySelector('input[name="import-client"]:checked')){status.textContent='Select at least one client.';return;}
    const from=Number(dialog.querySelector('#import-year-from')?.value),to=Number(dialog.querySelector('#import-year-to')?.value);
    if(!Number.isInteger(from)||!Number.isInteger(to)||from<2000||to>2100||from>to){status.textContent='Choose a valid filing-year range.';return;}
    try{const summary=database.previewDataImport(scopedPayload(),sections());status.innerHTML=dataImportSummary(summary,sections());confirm.disabled=false;}
    catch(error){status.textContent='Import cannot proceed: '+error.message;}
  };
  choices.addEventListener('change',e=>{
    if(e.target.id==='select-all-import-clients'){
      choices.querySelectorAll('tbody tr:not([hidden]) input[name="import-client"]').forEach(input=>input.checked=e.target.checked);
    }
    const visible=[...choices.querySelectorAll('tbody tr:not([hidden]) input[name="import-client"]')],selected=visible.filter(input=>input.checked).length,all=choices.querySelector('#select-all-import-clients');
    if(all){all.checked=visible.length>0&&selected===visible.length;all.indeterminate=selected>0&&selected<visible.length;}
    const count=choices.querySelector('#import-client-count');
    if(count)count.textContent=`${choices.querySelectorAll('input[name="import-client"]:checked').length} of ${payload?.sections?.clients?.length||0} clients selected`;
    preview();
  });
  dialog.querySelector('#data-import-file').onchange=async e=>{
    confirm.disabled=true;choices.innerHTML='';status.textContent='';selectedFile=e.target.files?.[0];payload=null;
    if(!selectedFile)return;
    if(selectedFile.size>5*1024*1024){status.textContent='Excel file exceeds 5 MB. Use a full SQLite backup for larger transfers.';return;}
    const extension=selectedFile.name.split('.').pop()?.toLowerCase();
    try{
      if(extension!=='xlsx')throw Error('Choose a TaxGuard .xlsx export.');
      const base64=await new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(String(reader.result).split(',')[1]);reader.onerror=()=>reject(Error('Could not read Excel file.'));reader.readAsDataURL(selectedFile);});
      payload=await database.readDataXlsx(base64);
      if(!Array.isArray(payload.sections?.clients))throw Error('This workbook has no client records.');
      const importedClients=payload.sections.clients||[];
      const years=Object.keys(payload.sections.filings||{}).map(key=>Number(key.split(':')[1])).filter(Number.isInteger),fromYear=years.length?Math.min(...years):new Date().getFullYear(),toYear=years.length?Math.max(...years):new Date().getFullYear();
      choices.innerHTML=`<div class="data-client-toolbar"><input id="import-client-search" type="search" placeholder="Search by client name or TIN" aria-label="Search clients"></div><p id="import-client-count" class="subtle"></p><div class="data-transfer-client-table"><table><thead><tr><th><input type="checkbox" id="select-all-import-clients" aria-label="Select or clear all visible clients" checked></th><th>Client</th><th>TIN</th><th>Status</th></tr></thead><tbody>${importedClients.map(c=>clientSelectionRow(c,'import-client','data-import-client-search',true)).join('')}</tbody></table></div><div class="data-transfer-year-range"><label>From year<input type="number" id="import-year-from" min="2000" max="2100" value="${fromYear}"></label><label>To year<input type="number" id="import-year-to" min="2000" max="2100" value="${toYear}"></label></div>`;
      const rows=[...choices.querySelectorAll('[data-import-client-search]')],all=choices.querySelector('#select-all-import-clients'),count=choices.querySelector('#import-client-count');
      const updateSelection=()=>{const visible=rows.filter(row=>!row.hidden),selected=visible.filter(row=>row.querySelector('input').checked).length;all.checked=visible.length>0&&selected===visible.length;all.indeterminate=selected>0&&selected<visible.length;count.textContent=`${choices.querySelectorAll('input[name="import-client"]:checked').length} of ${importedClients.length} clients selected`;};
      choices.querySelector('#import-client-search').oninput=e=>{const query=e.target.value.trim().toLowerCase();rows.forEach(row=>row.hidden=!!query&&!row.dataset.importClientSearch.includes(query));updateSelection();};
      updateSelection();
      preview();
    }catch(error){status.textContent='Could not read file: '+error.message;}
  };
  confirm.onclick=async()=>{
    if(!selectedFile||confirm.disabled)return;
    confirm.disabled=true;
    try{
      database.importData(scopedPayload(),sections(),databaseRevision);
      restoreDatabase();customClientFields=database.getClientFields();window.refreshCompanyProfile?.();
      closeModal(dialog);render();notify('Selected data imported.');
    }catch(error){status.textContent='Import failed: '+error.message;confirm.disabled=false;}
  };
  dialog.showModal();
}
document.querySelector('footer span').textContent=database?'Saved to SQLite on this computer':'Changes saved in this browser';
document.addEventListener('click',async e=>{
  if(e.target.closest('#company-logo-preview')){
    const profile=companyProfileDraft||getWorkspaceCompanyProfile();
    const m=workspaceDialog();
    m.classList.remove('report-modal','closing');
    m.innerHTML=`<h2>Company logo</h2><p>PNG, JPEG, WebP, GIF, BMP, or ICO. Maximum 5 MB.</p><div id="company-logo-modal-preview" class="company-logo-modal-preview">${profile.logo?`<img src="${profile.logo}" alt="Company logo">`:esc(getUserInitials(profile.name))}</div><p id="company-logo-modal-status" role="status">Changes are saved with Save company profile.</p><div class="modal-actions"><button type="button" class="btn" id="remove-company-logo">Remove logo</button><button type="button" class="btn primary" id="change-company-logo">Change logo</button><button type="button" class="btn" id="close-company-logo">Close</button></div>`;
    m.querySelector('#change-company-logo').onclick=()=>document.querySelector('#company-logo-input').click();
    m.querySelector('#close-company-logo').onclick=()=>closeModal(m);
    m.showModal();
    return;
  }
  if(e.target.closest('#remove-company-logo')){
    const company=String(document.querySelector('#company-name-input')?.value||getWorkspaceCompanyName()).trim();
    companyProfileDraft={...(companyProfileDraft||getWorkspaceCompanyProfile()),name:company,logo:''};
    const preview=document.querySelector('#company-logo-preview');
    if(preview){preview.textContent=getUserInitials(company);preview.classList.remove('has-logo');}
    const largePreview=document.querySelector('#company-logo-modal-preview');
    if(largePreview)largePreview.textContent=getUserInitials(company);
    document.querySelector('#company-logo-input').value='';
    e.target.closest('#remove-company-logo').remove();
    return;
  }
  if(e.target.closest('#btn-add-user')){
    openUserAccountModal(null);
  }
  const userRow=e.target.closest('.user-account-row');
  if(userRow){
    openUserAccountModal(userRow.dataset.userId);
  }
  if(e.target.closest('#open-data-export'))openDataExportDialog();
  if(e.target.closest('#open-data-import'))openDataImportDialog();
  if(e.target.closest('#edit-email-configuration')){openEmailConfigurationDialog();return;}
  if(e.target.closest('#edit-reminder-content')){openReminderContentDialog();return;}
  if(e.target.closest('#send-test-email')){
    const recipient=document.querySelector('#email-test-recipient')?.value.trim();if(!recipient){notify('Enter a test recipient email address.');return;}
    const button=e.target.closest('#send-test-email'),loading=showEmailSendingModal('Sending test email',`Sending a configuration test to ${recipient}…`);button.disabled=true;
    try{const result=await database.sendTestEmail(recipient);loading.close(()=>notify('Test email sent to '+result.recipient+'.'));}catch(error){loading.close(()=>notify('Email test failed: '+error.message));}finally{button.disabled=false;}return;
  }
  if(e.target.closest('#run-email-reminders')){
    try{e.target.disabled=true;await openReminderCheckDialog();}catch(error){notify('Reminder check failed: '+error.message);}finally{if(e.target)e.target.disabled=false;}return;
  }
  if(e.target.closest('#audit-previous-page')){auditPage=Math.max(1,auditPage-1);render();return;}
  if(e.target.closest('#audit-next-page')){auditPage++;render();return;}
  if(e.target.closest('#clear-audit-filters')){auditFilters={username:'',action:'',from:'',to:''};auditPage=1;render();return;}
  const removeField=e.target.closest('[data-remove-client-field]');
  if(removeField){
    const field=removeField.dataset.removeClientField;
    confirmClientFieldChange('Remove client field',`Remove “${field}” from client forms and the directory? Saved values will remain available if you add this field again.`,()=>{persistCustomClientFields(customClientFields.filter(name=>name!==field));notify('Client field removed; saved values are retained.');},'Remove field');
  }
  const editField=e.target.closest('[data-edit-client-field]');
  if(editField)editClientField(editField.dataset.editClientField);
  if(e.target.closest('#save-full-backup')){
    try{const result=await database.saveBackup();if(result?.saved)notify('Complete backup saved.');}catch(error){notify('Backup failed: '+error.message);}
  }
  if(e.target.closest('#restore-full-backup')){
    try{await database.restoreBackup();}catch(error){notify('Restore failed: '+error.message);}
  }
  const reportCard=e.target.closest('.report-card[data-report]');
  if(reportCard){
    openReportSetup(reportCard.dataset.report);
  }
});
document.addEventListener('change',async e=>{
  if(e.target.id!=='company-logo-input'||!e.target.files?.[0])return;
  const file=e.target.files[0];
  const company=String(document.querySelector('#company-name-input')?.value||getWorkspaceCompanyName()).trim();
  const extension=file.name.split('.').pop()?.toLowerCase();
  const inferredMime={png:'image/png',jpg:'image/jpeg',jpeg:'image/jpeg',jfif:'image/jpeg',webp:'image/webp',gif:'image/gif',bmp:'image/bmp',ico:'image/x-icon'}[extension];
  const logoMime=file.type||inferredMime;
  const allowed=['image/png','image/jpeg','image/webp','image/gif','image/bmp','image/x-icon','image/vnd.microsoft.icon'];
  const error=document.querySelector('#company-logo-error');
  if(file.size>5*1024*1024||!allowed.includes(logoMime)){
    const message=file.size>5*1024*1024?'The selected logo is larger than 5 MB.':'That image format is not supported. Choose PNG, JPEG, WebP, GIF, BMP, or ICO.';
    if(error)error.textContent=message;
    const status=document.querySelector('#company-logo-modal-status');if(status)status.textContent=message;
    notify(message);companyProfileDraft={...(companyProfileDraft||getWorkspaceCompanyProfile()),name:company};return;
  }
  if(error)error.textContent='';
  const reader=new FileReader();
  reader.onload=async()=>{
    const dataUrl=String(reader.result).replace(/^data:[^;]*;/,`data:${logoMime};`);
    const image=new Image();
    image.src=dataUrl;
    try{await image.decode();}catch{
      const message='This image could not be opened. Choose another picture.';
      if(error)error.textContent=message;
      const status=document.querySelector('#company-logo-modal-status');if(status)status.textContent=message;
      return;
    }
    companyProfileDraft={...(companyProfileDraft||getWorkspaceCompanyProfile()),name:document.querySelector('#company-name-input')?.value??company,logo:dataUrl};
    const preview=document.querySelector('#company-logo-preview');
    if(preview){image.alt='Company logo preview';preview.replaceChildren(image);preview.classList.add('has-logo');}
    const modal=document.querySelector('#modal');
    if(modal?.open&&modal.querySelector('#company-logo-modal-preview'))closeModal(modal);
  };
  reader.onerror=()=>notify('Could not read the selected logo.');
  reader.readAsDataURL(file);
});
document.addEventListener('input',e=>{
  if(e.target.id==='company-name-input')companyProfileDraft={...(companyProfileDraft||getWorkspaceCompanyProfile()),name:e.target.value};
  if(e.target.id==='company-description-input')companyProfileDraft={...(companyProfileDraft||getWorkspaceCompanyProfile()),description:e.target.value};
  if(e.target.closest('#email-settings-form')&&['subjectTemplate','bodyTemplate'].includes(e.target.name))updateEmailTemplatePreview(e.target.form);
});
document.addEventListener('submit',async e=>{
  if(e.target.id==='audit-filter-form'){
    e.preventDefault();const data=new FormData(e.target);auditFilters={username:String(data.get('username')||'').trim(),action:String(data.get('action')||''),from:String(data.get('from')||''),to:String(data.get('to')||'')};auditPage=1;render();return;
  }
  if(e.target.id==='add-client-field-form'){
    e.preventDefault();
    const field=e.target.querySelector('#new-client-field').value.trim();
    if(!field||customClientFields.some(name=>name.toLowerCase()===field.toLowerCase())){notify('Choose a unique field name.');return;}
    confirmClientFieldChange('Add client field',`Add “${field}” to client records and the directory?`,()=>{persistCustomClientFields([...customClientFields,field]);notify('Client field added.');},'Add field');
    return;
  }
  if(e.target.id==='email-settings-form'){
    e.preventDefault();const data=new FormData(e.target),settings={enabled:!!e.target.elements.enabled.checked,smtpHost:String(data.get('smtpHost')||''),smtpPort:Number(data.get('smtpPort')),security:String(data.get('security')||''),smtpUser:String(data.get('smtpUser')||''),senderName:String(data.get('senderName')||''),senderEmail:String(data.get('senderEmail')||''),recipientMode:String(data.get('recipientMode')||'internal'),recipients:String(data.get('recipients')||''),thresholds:data.getAll('threshold').map(Number),subjectTemplate:String(data.get('subjectTemplate')||''),bodyTemplate:String(data.get('bodyTemplate')||'')},password=String(data.get('password')||'');
    try{await database.saveEmailSettings(settings,password,false);render();notify('Email and reminder settings saved.');}catch(error){notify('Could not save email settings: '+error.message);}return;
  }
  if(e.target.id!=='company-profile-form')return;
  e.preventDefault();
  const company=String(new FormData(e.target).get('company_name')||'').trim();
  const description=String(new FormData(e.target).get('company_description')||'').trim();
  try{
    const logo=(companyProfileDraft||getWorkspaceCompanyProfile()).logo;
    persistWorkspaceCompanyProfile({name:company,logo,description});
    companyProfileDraft=null;
    render();
    notify('Company profile updated.');
  }catch(error){
    notify('Could not update company profile: '+error.message);
  }
});
document.addEventListener('keydown',e=>{
  if(e.key==='Enter'||e.key===' '){
    const userRow=document.activeElement?.closest?.('.user-account-row');
    if(userRow){
      e.preventDefault();
      openUserAccountModal(userRow.dataset.userId);
      return;
    }
    const card=document.activeElement?.closest?.('.report-card[data-report]');
    if(card){
      e.preventDefault();
      openReportSetup(card.dataset.report);
    }
  }
});
window.openReportPreview=openReportPreview;
window.TaxGuardReports={openReportPreview,exportToExcel,downloadClientPdf,getSummaryReportData,getFilingsReportData,getClientsReportData,renderSvgDonut,renderSvgFormBars};
// The earlier page bindings predate the add-deadline control.
document.addEventListener('click',e=>{
  if(e.target.closest('#add-deadline')){e.stopImmediatePropagation();deadlineEditModal();}
},true);
// Save failures stop submission handlers before their success messages.
window.addEventListener('error',e=>{if(e.error){notify(e.error.message);}});
window.addEventListener('focus',()=>{
  // Native file pickers return focus before delivering the selected file.
  // Replacing this form here detaches its input and loses that event.
  if(document.querySelector('#company-profile-form'))return;
  if(!document.body.classList.contains('logged-in')||!getCurrentUserAuth().username)return;
  window.refreshCompanyProfile?.();
  if(database&&!document.querySelector('#modal').open){try{restoreDatabase();render();}catch(error){notify('Could not refresh records: '+error.message);}}
});
render();
// Scroll reveal is self-contained so it can be removed without changing page layouts.
(() => {
  const content = document.querySelector('#content');
  if (!content || !Element.prototype.animate) return;
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const active = new Map();
  const entrances = new Map();
  let frame = 0, printing = false;
  function update() {
    frame = 0;
    const height = window.innerHeight;
    const band = Math.min(180, height * .22);
    // Top-anchored scaling keeps this measurement stable as the card expands.
    const positions = [...active].map(([card, animation]) => [card, animation, card.getBoundingClientRect().top]);
    for (const [card, animation, top] of positions) {
      const progress = card.contains(document.activeElement) ? 1 : Math.max(0, Math.min(1, (height - top) / band));
      animation.currentTime = progress * 1000;
    }
  }
  function scheduleUpdate() { if (!frame) frame = requestAnimationFrame(update); }
  function observeCards() {
    for (const [card, animation] of active) {
      if (!content.contains(card) || reducedMotion.matches || printing) {
        entrances.get(card)?.cancel();
        entrances.delete(card);
        animation.cancel(); active.delete(card);
      }
    }
    if (reducedMotion.matches || printing) return;
    content.querySelectorAll('.stat, .panel, .deadline-card').forEach(card => {
      // Avoid animating a card twice when it is inside another card.
      if (card.parentElement.closest('.stat, .panel, .deadline-card')) return;
      if (active.has(card)) return;
      const animation = card.animate([
        { opacity: 0, scale: '0.86', transformOrigin: 'center top' },
        { opacity: 1, scale: '1', transformOrigin: 'center top' }
      ], { duration: 1000, fill: 'both', easing: 'ease-out' });
      animation.pause();
      active.set(card, animation);
      const top = card.getBoundingClientRect().top;
      const band = Math.min(180, window.innerHeight * .22);
      // Cards already on screen also get an entrance; cards below use scroll progress.
      if (top >= 0 && top <= window.innerHeight - band && !card.contains(document.activeElement)) {
        const entrance = card.animate([
          { opacity: 0, scale: '0.86', transformOrigin: 'center top' },
          { opacity: 1, scale: '1', transformOrigin: 'center top' }
        ], { duration: 650, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' });
        entrances.set(card, entrance);
        entrance.finished.catch(() => {}).finally(() => {
          if (entrances.get(card) === entrance) entrances.delete(card);
        });
      }
    });
    scheduleUpdate();
  }
  new MutationObserver(observeCards).observe(content, { childList: true, subtree: true });
  window.addEventListener('scroll', () => {
    // Hand control to scrolling immediately, rather than finishing an entrance first.
    entrances.forEach(animation => animation.cancel());
    entrances.clear();
    scheduleUpdate();
  }, { passive: true });
  window.addEventListener('resize', scheduleUpdate);
  content.addEventListener('focusin', scheduleUpdate);
  content.addEventListener('focusout', scheduleUpdate);
  reducedMotion.addEventListener('change', observeCards);
  window.addEventListener('beforeprint', () => { printing = true; observeCards(); });
  window.addEventListener('afterprint', () => { printing = false; observeCards(); });
  observeCards();
})();
