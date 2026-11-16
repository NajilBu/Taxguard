const {app,BrowserWindow,ipcMain,dialog,Menu,shell,safeStorage}=require('electron');
const fs=require('node:fs');
const path=require('node:path');
const {pathToFileURL}=require('node:url');
const {Store,safeErrorMessage}=require('./database.cjs');
const {parseXlsxBuffer}=require('./migration.cjs');
const dataTransfer=require('./data-transfer.cjs');
const excelTransfer=require('./excel-transfer.cjs');
const nodemailer=require('nodemailer');
const root=path.join(__dirname,'..');
const smoke=process.argv.includes('--smoke-test');
const entry=pathToFileURL(path.join(root,'index.html')).href;
// TaxGuard does not require GPU rendering. Disabling it avoids startup failures
// on Windows workstations with missing or incompatible graphics runtimes.
app.disableHardwareAcceleration();
if(smoke)app.setPath('userData',fs.mkdtempSync(path.join(require('node:os').tmpdir(),'taxguard-smoke-')));
let db,win;
if(!app.requestSingleInstanceLock())app.quit();
else app.whenReady().then(async()=>{
  const filename=smoke
    ? path.join(app.getPath('userData'),'taxguard.db')
    : (process.env.TAXGUARD_DB_PATH || (app.isPackaged ? path.join(app.getPath('userData'),'taxguard.db') : path.join(root,'database/taxguard.db')));
  db=new Store(filename,root);
  db.revokeSessions('electron');
  const decryptEmailPassword=()=>{
    const cipher=db.getEmailPasswordCipher();
    if(!cipher)return '';
    if(!safeStorage.isEncryptionAvailable())throw Error('Windows credential encryption is unavailable on this computer.');
    try{return safeStorage.decryptString(Buffer.from(cipher,'base64'));}catch{throw Error('The saved email password cannot be decrypted for this Windows account. Re-enter it in Settings.');}
  };
  const createEmailTransport=()=>{
    const settings=db.getEmailSettings(),password=decryptEmailPassword();
    if(!settings.smtpHost||!settings.senderEmail||!settings.smtpUser||!password)throw Error('Complete the SMTP server, sender, username, and app password settings first.');
    return {settings,transport:nodemailer.createTransport({host:settings.smtpHost,port:settings.smtpPort,secure:settings.security==='tls',requireTLS:settings.security==='starttls',auth:{user:settings.smtpUser,pass:password},tls:{rejectUnauthorized:true}})};
  };
  const fillTemplate=(template,item,days)=>String(template).replace(/\{(client_name|form_code|period|due_date|internal_deadline|assigned_employee|priority|days_remaining)\}/g,(_match,key)=>({client_name:item.clientName,form_code:item.formCode,period:item.period,due_date:item.dueDate,internal_deadline:item.dueDate,assigned_employee:item.assignedEmployee,priority:item.priority,days_remaining:days<0?`${Math.abs(days)} day(s) overdue`:String(days)}[key]||''));
  const processEmailReminders=async({force=false}={})=>{
    const settings=db.getEmailSettings();if(!settings.enabled&&!force)return {sent:0,failed:0,skipped:0,message:'Automatic reminders are disabled.'};
    const recipients=settings.recipients.split(',').map(value=>value.trim()).filter(Boolean);if(!recipients.length)throw Error('Add at least one reminder recipient.');
    const {transport}=createEmailTransport(),today=new Date(),todayUtc=Date.UTC(today.getFullYear(),today.getMonth(),today.getDate());let sent=0,failed=0,skipped=0;
    for(const item of db.getReminderCandidates()){
      const [y,m,d]=item.dueDate.split('-').map(Number),days=Math.round((Date.UTC(y,m-1,d)-todayUtc)/86400000);
      const threshold=days<0?(settings.thresholds.includes(-1)?-1:undefined):settings.thresholds.filter(value=>value>=0&&days<=value).sort((a,b)=>a-b)[0];
      if(threshold===undefined)continue;
      const subject=fillTemplate(settings.subjectTemplate,item,days),text=fillTemplate(settings.bodyTemplate,item,days);
      for(const recipient of recipients){
        if(db.emailReminderWasSent(item.obligationKey,threshold,recipient)){skipped++;continue;}
        try{await transport.sendMail({from:{name:settings.senderName||settings.senderEmail,address:settings.senderEmail},to:recipient,subject,text});db.recordEmailReminder({obligationKey:item.obligationKey,threshold,recipient,status:'sent',subject});sent++;}
        catch(error){db.recordEmailReminder({obligationKey:item.obligationKey,threshold,recipient,status:'failed',subject,error:error.message});failed++;}
      }
    }
    return {sent,failed,skipped,message:`${sent} sent, ${failed} failed, ${skipped} already sent.`};
  };
  if(!smoke){
    try{
      const backupDir=path.join(app.getPath('userData'),'backups');
      fs.mkdirSync(backupDir,{recursive:true});
      const daily=path.join(backupDir,'TaxGuard-'+new Date().toISOString().slice(0,10)+'.db');
      if(!fs.existsSync(daily))db.backupTo(daily);
    }catch(error){console.error('Automatic backup failed:',error);}
  }
  const valid=e=>e.sender===win?.webContents && e.senderFrame===win.webContents.mainFrame;
  const authorize=(e,token,action)=>{if(!valid(e))throw Error('Untrusted database request.');return db.authorizeSession(token,'electron',action);};
  ipcMain.on('records:sync',(e,action,data,revision,sessionToken)=>{
    let auditTransaction=false;
    try{
      if(!valid(e))throw Error('Untrusted database request.');
      let session=null;if(!['auth:status','auth:setup','login','logout'].includes(action))session=db.authorizeSession(sessionToken,'electron',action);
      const auditBefore=db.auditSnapshot(action);
      auditTransaction=db.isAuditedAction(action);if(auditTransaction)db.db.exec('BEGIN IMMEDIATE');
      let value;
      if(action==='load')value=db.load();
      else if(action==='auth:status')value=db.authStatus();
      else if(action==='auth:setup')value=db.setupAdministrator(data);
      else if(action==='login'){value=db.login(data?.username,data?.password);value.sessionToken=db.createSession(value.username,'electron');}
      else if(action==='logout')value={signedOut:db.revokeSession(sessionToken,'electron')};
      else if(action==='users:list')value=db.getUsers();
      else if(action==='users:save')value=db.saveUser(data);
      else if(action==='users:delete')value=db.deleteUser(data?.id);
      else if(action==='tasks:save')value=db.saveTaskAssignment(data,revision,session.username);
      else if(action==='tasks:delete')value=db.deleteTaskAssignment(data?.obligationKey,revision);
      else if(action==='email:settings:get')value=db.getEmailSettings();
      else if(action==='email:logs')value=db.getEmailReminderLogs(data?.limit);
      else if(action==='company:get')value=db.getCompanyName();
      else if(action==='company:save')value=db.saveCompanyName(data?.name);
      else if(action==='company:profile:get')value=db.getCompanyProfile();
      else if(action==='company:profile:save')value=db.saveCompanyProfile(data);
      else if(action==='documents:list')value=db.listClientDocuments(data?.clientId);
      else if(action==='documents:save')value=db.saveClientDocument(data);
      else if(action==='documents:get')value=db.getClientDocument(data?.id);
      else if(action==='documents:delete')value=db.deleteClientDocument(data?.id);
      else if(action==='data:export')value=dataTransfer.exportData(db,data?.sections);
      else if(action==='data:preview-import')value=dataTransfer.previewDataImport(db,data?.payload,data?.sections);
      else if(action==='data:import')value=dataTransfer.importData(db,data?.payload,data?.sections,revision);
      else if(action==='clients:import-csv')value=db.importClientsCsv(data?.text);
      else if(action==='clients:fields:get')value=db.getClientFields();
      else if(action==='clients:fields:save')value=db.saveClientFields(data?.fields);
      else if(action==='clients:fields:rename')value=db.renameClientField(data?.oldName,data?.newName,revision);
      else if(action==='calendar:list')value=db.getCalendarRules();
      else if(action==='calendar:save')value=db.saveCalendarRule(data);
      else if(action==='calendar:delete')value=db.deleteCalendarRule(data?.id);
      else if(action==='audit:list')value=db.getAuditLogs(data);
      else if(action==='save'||action==='forms'){
        if(!Number.isSafeInteger(revision))throw Error('Reload TaxGuard before saving.');
        value=action==='save'?db.saveState(data,revision):db.saveForms(data,revision);
      }
      else throw Error('Unsupported database operation.');
      db.recordAudit(session,action,data,auditBefore);
      if(auditTransaction){db.db.exec('COMMIT');auditTransaction=false;}
      e.returnValue={ok:true,value};
    }catch(err){if(auditTransaction)try{db.db.exec('ROLLBACK')}catch{}console.error('TaxGuard database operation failed:',err);e.returnValue={ok:false,error:safeErrorMessage(err)}}
  });
  ipcMain.handle('records:import',async(e,sessionToken)=>{
    const session=authorize(e,sessionToken,'records:import');
    const result=await dialog.showOpenDialog(win,{title:'Import TaxGuard browser records',properties:['openFile'],filters:[{name:'TaxGuard export',extensions:['json']}]});
    if(result.canceled)return null;
    const filename=result.filePaths[0];
    if(fs.statSync(filename).size>10*1024*1024)throw Error('Import file exceeds 10 MB.');
    db.db.exec('BEGIN IMMEDIATE');try{const value=db.importWorkspace(JSON.parse(fs.readFileSync(filename,'utf8')));db.recordAudit(session,'records:import',{});db.db.exec('COMMIT');return value;}catch(error){try{db.db.exec('ROLLBACK')}catch{}throw error;}
  });
  ipcMain.handle('email:settings:save',async(e,data,sessionToken)=>{
    const session=authorize(e,sessionToken,'email:settings:save');let cipher;
    if(data?.clearPassword)cipher='';
    else if(data?.password){if(!safeStorage.isEncryptionAvailable())throw Error('Windows credential encryption is unavailable.');cipher=safeStorage.encryptString(String(data.password)).toString('base64');}
    const settings=db.saveEmailSettings(data?.settings,cipher);db.recordAudit(session,'email:settings:save',data?.settings||{});return settings;
  });
  ipcMain.handle('email:test',async(e,recipient,sessionToken)=>{
    const session=authorize(e,sessionToken,'email:test'),{settings,transport}=createEmailTransport();
    const target=String(recipient||settings.recipients.split(',')[0]||'').trim();if(!target)throw Error('Enter a test recipient.');
    await transport.sendMail({from:{name:settings.senderName||settings.senderEmail,address:settings.senderEmail},to:target,subject:'TaxGuard email configuration test',text:'This test confirms that TaxGuard can send deadline reminder emails from this workstation.'});
    db.recordAudit(session,'email:test',{recipient:target});return {sent:true,recipient:target};
  });
  ipcMain.handle('email:run',async(e,sessionToken)=>{const session=authorize(e,sessionToken,'email:run'),result=await processEmailReminders({force:true});db.recordAudit(session,'email:run',result);return result;});
  ipcMain.handle('data:export-xlsx',async(e,sections,options,sessionToken)=>{
    authorize(e,sessionToken,'data:export-xlsx');
    return excelTransfer.exportWorkbook(db,sections,options);
  });
  ipcMain.handle('data:save-xlsx',async(e,sections,options,sessionToken)=>{
    authorize(e,sessionToken,'data:export-xlsx');
    const result=await dialog.showSaveDialog(win,{title:'Save TaxGuard Excel export',defaultPath:`TaxGuard-data-${new Date().toISOString().slice(0,10)}.xlsx`,filters:[{name:'Excel workbook',extensions:['xlsx']}]});
    if(result.canceled||!result.filePath)return {saved:false};
    const base64=await excelTransfer.exportWorkbook(db,sections,options);
    fs.writeFileSync(result.filePath,Buffer.from(base64,'base64'));
    return {saved:true,path:result.filePath};
  });
  ipcMain.handle('data:read-xlsx',async(e,base64,sessionToken)=>{
    authorize(e,sessionToken,'data:read-xlsx');
    return excelTransfer.readWorkbook(base64);
  });
  ipcMain.handle('clients:import-xlsx',async(e,base64,sessionToken)=>{
    const session=authorize(e,sessionToken,'clients:import-xlsx');
    if(typeof base64!=='string'||base64.length>7*1024*1024||!/^[A-Za-z0-9+/]+={0,2}$/.test(base64))throw Error('Invalid Excel file.');
    const rows=await parseXlsxBuffer(Buffer.from(base64,'base64'));db.db.exec('BEGIN IMMEDIATE');try{const value=db.importClientsRows(rows);db.recordAudit(session,'clients:import-xlsx',{});db.db.exec('COMMIT');return value;}catch(error){try{db.db.exec('ROLLBACK')}catch{}throw error;}
  });
  ipcMain.handle('backup:save',async(e,sessionToken)=>{
    authorize(e,sessionToken,'backup:save');
    const result=await dialog.showSaveDialog(win,{title:'Save complete TaxGuard backup',defaultPath:'TaxGuard-backup-'+new Date().toISOString().slice(0,10)+'.db',filters:[{name:'TaxGuard SQLite backup',extensions:['db']} ]});
    if(result.canceled||!result.filePath)return {saved:false};
    db.backupTo(result.filePath);Store.validateBackup(result.filePath);
    return {saved:true,filePath:result.filePath};
  });
  ipcMain.handle('backup:restore',async(e,sessionToken)=>{
    const session=authorize(e,sessionToken,'backup:restore');
    const chosen=await dialog.showOpenDialog(win,{title:'Choose TaxGuard backup to restore',properties:['openFile'],filters:[{name:'TaxGuard SQLite backup',extensions:['db']} ]});
    if(chosen.canceled)return {restored:false};
    const backup=chosen.filePaths[0];
    if(path.resolve(backup)===path.resolve(filename))throw Error('Choose a separate backup file, not the active database.');
    Store.validateBackup(backup);
    const confirmation=await dialog.showMessageBox(win,{type:'warning',buttons:['Cancel','Restore backup'],defaultId:0,cancelId:0,title:'Restore TaxGuard backup?',message:'Current records will be replaced by the selected backup.',detail:'Close any localhost TaxGuard browser tabs and other app windows first. A recovery copy of the current database will be saved automatically.'});
    if(confirmation.response!==1)return {restored:false};
    const recovery=path.join(app.getPath('userData'),'TaxGuard-before-restore-'+Date.now()+'.db');
    db.backupTo(recovery);db.close();
    try{
      fs.copyFileSync(backup,filename);
      db=new Store(filename,root);
      db.revokeSessions('electron');
      db.recordAudit(session,'backup:restore',{filename:path.basename(backup)});
      if(db.db.prepare('PRAGMA integrity_check').get().integrity_check!=='ok')throw Error('Restored database failed integrity check.');
    }catch(error){
      try{db?.close()}catch{}
      fs.copyFileSync(recovery,filename);db=new Store(filename,root);db.revokeSessions('electron');
      throw error;
    }
    win.reload();return {restored:true,recovery};
  });
  ipcMain.handle('report:savePdf',async(e,defaultName,sessionToken)=>{
    authorize(e,sessionToken,'report:savePdf');
    const currentWin=BrowserWindow.fromWebContents(e.sender)||win;
    const pdfData=await e.sender.printToPDF({
      printBackground:true,
      preferCSSPageSize:true
    });
    const result=await dialog.showSaveDialog(currentWin,{
      title:'Save TaxGuard Report as PDF',
      defaultPath:defaultName||'TaxGuard-Report.pdf',
      filters:[{name:'PDF Document',extensions:['pdf']}]
    });
    if(result.canceled||!result.filePath)return{saved:false};
    fs.writeFileSync(result.filePath,pdfData);
    return{saved:true,filePath:result.filePath};
  });
  Menu.setApplicationMenu(null);
  const appIconPath=path.join(__dirname,'icon.ico');
  win=new BrowserWindow({width:1400,height:900,icon:appIconPath,autoHideMenuBar:true,show:false,webPreferences:{preload:path.join(__dirname,'preload.cjs'),nodeIntegration:false,contextIsolation:true,sandbox:true}});
  win.once('ready-to-show',()=>{
    if(!smoke){win.maximize();win.show();}
  });
  win.webContents.on('before-input-event',(event,input)=>{
    if(input.type==='keyDown' && input.control && input.shift && input.key.toLowerCase()==='j'){
      event.preventDefault();
      if(win.webContents.isDevToolsOpened()) win.webContents.closeDevTools();
      else win.webContents.openDevTools({mode:'detach'});
    }
  });
  win.removeMenu();
  win.webContents.setWindowOpenHandler(({url})=>{
    try{if(new URL(url).protocol==='https:')shell.openExternal(url);}catch{}
    return {action:'deny'};
  });
  win.webContents.on('will-navigate',(e,url)=>{if(url!==entry && !url.startsWith('blob:') && !url.startsWith('data:'))e.preventDefault()});
  win.webContents.session.on('will-download',(event,item)=>{
    const defaultPath=path.join(app.getPath('downloads'),item.getFilename());
    item.setSavePath(defaultPath);
    item.once('done',(event,state)=>{
      if(state==='completed'){
        try{win.webContents.executeJavaScript(`notify('Report saved to Downloads: ${item.getFilename().replace(/'/g,"\\'")}')`);}catch(e){}
      }
    });
  });
  win.webContents.session.setPermissionRequestHandler((_w,_p,callback)=>callback(false));

  win.webContents.session.webRequest.onHeadersReceived((details,callback)=>callback({responseHeaders:{...details.responseHeaders,'Content-Security-Policy':["default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; img-src 'self' data:; connect-src 'none'"]}}));
  win.on('close',()=>{
    try{win.webContents.executeJavaScript('sessionStorage.removeItem("taxguard_auth");localStorage.removeItem("taxguard_auth");');}catch(e){}
  });
  await win.loadFile(path.join(root,'index.html'));
  if(!smoke){setTimeout(()=>processEmailReminders().catch(error=>console.error('Automatic email reminder check failed:',safeErrorMessage(error))),30000);setInterval(()=>processEmailReminders().catch(error=>console.error('Automatic email reminder check failed:',safeErrorMessage(error))),15*60*1000);}
  if(smoke&&process.argv.includes('--allocation-test')){
    await require('./allocation-smoke.cjs')(win,root);
    app.quit();return;
  }
  if(smoke){
    await win.webContents.executeJavaScript(`(async()=>{
      if(getComputedStyle(document.querySelector('aside')).display!=='none')throw Error('Sidebar visible before login');
      if(window.taxguardDB.authStatus().needsSetup){
        const setup=document.querySelector('#setup-form');
        if(!setup?.checkVisibility()||document.querySelector('#login-form')?.checkVisibility())throw Error('First-run administrator setup is not shown');
        setup.elements.company.value='Smoke Test Firm';setup.elements.username.value='admin';setup.elements.password.value='taxguard2026';setup.elements.password_confirmation.value='taxguard2026';setup.requestSubmit();
        if(window.taxguardDB.authStatus().needsSetup||!document.querySelector('#login-form')?.checkVisibility())throw Error('First-run administrator was not created');
      }
      attemptLogin('admin','taxguard2026');
      await new Promise(r=>setTimeout(r,550));
      if(!document.body.classList.contains('logged-in'))throw Error('Desktop login failed');
      if(getComputedStyle(document.querySelector('#login-landing')).display!=='none')throw Error('Landing still visible after login');
      go('settings');
      const emailSettings=document.querySelector('#email-settings-form');
      if(!emailSettings)throw Error('Admin email settings are missing');
      emailSettings.elements.smtpHost.value='smtp.example.com';emailSettings.elements.smtpPort.value='587';emailSettings.elements.security.value='starttls';emailSettings.elements.smtpUser.value='sender@example.com';emailSettings.elements.password.value='app-password';emailSettings.elements.senderName.value='TaxGuard';emailSettings.elements.senderEmail.value='sender@example.com';emailSettings.elements.recipients.value='recipient@example.com';emailSettings.requestSubmit();await new Promise(r=>setTimeout(r,250));
      const savedEmailSettings=window.taxguardDB.getEmailSettings();if(savedEmailSettings.smtpHost!=='smtp.example.com'||!savedEmailSettings.passwordConfigured)throw Error('Protected email settings did not persist');
      const companyInput=document.querySelector('#company-name-input');
      companyInput.value='Smoke Test Firm';companyInput.dispatchEvent(new Event('input',{bubbles:true}));
      const descriptionInput=document.querySelector('#company-description-input');descriptionInput.value='Smoke test description';descriptionInput.dispatchEvent(new Event('input',{bubbles:true}));
      const logoInput=document.querySelector('#company-logo-input'),transfer=new DataTransfer();
      window.dispatchEvent(new Event('focus'));
      if(document.querySelector('#company-logo-input')!==logoInput)throw Error('Focus refresh replaced the file input');
      const logoBytes=Uint8Array.from(atob('${fs.readFileSync(path.join(__dirname,'icon.png')).toString('base64')}'),c=>c.charCodeAt(0));
      transfer.items.add(new File([logoBytes],'logo.png',{type:'image/png'}));
      logoInput.files=transfer.files;logoInput.dispatchEvent(new Event('change',{bubbles:true}));
      for(let attempt=0;attempt<40&&!document.querySelector('#company-logo-preview img');attempt++)await new Promise(r=>setTimeout(r,50));
      if(companyInput.value!=='Smoke Test Firm'||!document.querySelector('#company-logo-preview img'))throw Error('Company profile draft was reset');
      await document.querySelector('#company-logo-preview img').decode();
      document.querySelector('#company-profile-form').requestSubmit();await new Promise(r=>setTimeout(r,100));
      if(window.taxguardDB.getCompanyProfile().name!=='Smoke Test Firm'||window.taxguardDB.getCompanyProfile().description!=='Smoke test description')throw Error('Company profile did not persist');
      go('clients');editClient();
      const f=document.querySelector('#client-form');
      f.elements.name.value='SQLite integration test';f.elements.tin.value='987-654-321-000';
      f.elements.start.value='2025-01-01';f.querySelector('input[name="forms"][value="2550-Q"]').checked=true;
      f.requestSubmit();await new Promise(r=>setTimeout(r,240));
      const c=state.clients.find(c=>c.name==='SQLite integration test');if(!c)throw Error('Client form did not save');
      go('tracker');fileModal(c.id+':2026:2550-Q:Q1');
      const filing=document.querySelector('#filing-form');filing.elements.date.value='2026-04-20';filing.elements.reference.value='SQLITE-TEST';filing.requestSubmit();
      document.querySelector('#confirm-save-filing').click();
      await new Promise(r=>setTimeout(r,240));
      go('deadlines');deadlineModal('2550-Q');document.querySelector('#edit-schedule').click();
      document.querySelector('#schedule-form input[name="date"]').value='2026-04-28';document.querySelector('#schedule-form').requestSubmit();
      await new Promise(r=>setTimeout(r,240));
      const loaded=window.taxguardDB.load();
      if(loaded.filings[c.id+':2026:2550-Q:Q1']?.reference!=='SQLITE-TEST')throw Error('Filing form did not persist');
      if(loaded.forms.find(f=>f.id==='2550-Q').overrides?.[2026]?.Q1!=='2026-04-28')throw Error('Deadline edit did not persist');
      year=2026;go('clients');editClient(c.id);
      const edit=document.querySelector('#client-form');
      if(!edit.querySelector('[value="2550-Q"]').disabled)throw Error('Filed form can be removed');
      edit.elements.tax.value='VAT';edit.elements.calendar.value='calendar';edit.elements.income.value='itemized';
      edit.elements.compensation.value='no';edit.elements.expanded.value='yes';
      document.querySelector('#suggest-client-forms').click();
      if(edit.querySelector('[value="1701-Q"]').checked)throw Error('Suggestions applied before review');
      document.querySelector('#apply-client-forms').click();
      if(!edit.querySelector('[value="1701-Q"]').checked)throw Error('Suggestions not applied');
      edit.requestSubmit();await new Promise(r=>setTimeout(r,240));
      if(obligations().filter(o=>o.f.id==='0619-E').length!==8)throw Error('Expanded withholding allocation failed');
      if(!getClientsReportData().rows[0][7].includes('1701-Q'))throw Error('Report uses old forms');
      year=2025;
      if(obligations().length!==0)throw Error('New assignment leaked into another year');
      year=2026;
      editClient(c.id);document.querySelector('#client-form').elements.name.value='Cancelled edit';
      document.querySelector('#cancel').click();await new Promise(r=>setTimeout(r,240));
      if(state.clients[0].name==='Cancelled edit')throw Error('Cancelled edit was saved');
    })()`);
    await win.loadFile(path.join(root,'index.html'));
    await win.webContents.executeJavaScript(`year=2026;if(obligations().filter(o=>o.f.id==='0619-E').length!==8)throw Error('Year allocation lost after reload');`);
    await win.webContents.executeJavaScript(`(async()=>{go('settings');const image=document.querySelector('#company-logo-preview img');if(!image)throw Error('Saved logo missing after reload');await image.decode();if(!image.naturalWidth)throw Error('Saved logo did not decode');})()`);
    const result=await win.webContents.executeJavaScript(`({connected:!!window.taxguardDB,clients:state.clients.length,forms:forms.length,footer:document.querySelector('footer span').textContent,settings:(go('settings'),document.querySelector('#company-name-input')?.value==='Smoke Test Firm'&&!!document.querySelector('#company-logo-preview img'))})`);
    if(!result.connected||result.clients!==1||!result.forms||!result.settings)throw Error(JSON.stringify(result));
    console.log('DESKTOP PASS',JSON.stringify(result));app.quit();
  }
}).catch(e=>{console.error(e);if(!smoke)dialog.showErrorBox('TaxGuard could not open',e.message);app.exit(1)});
app.on('window-all-closed',()=>app.quit());
app.on('will-quit',()=>{try{db?.revokeSessions('electron')}catch{}db?.close()});
