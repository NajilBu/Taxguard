// Fixed operation gateway used by PHP; no SQL or filesystem paths come from the browser.
const path=require('node:path');
const {Store,safeErrorMessage}=require('./database.cjs');
const {seedSamples}=require('./seed.cjs');
const {parseXlsxBuffer}=require('./migration.cjs');
const dataTransfer=require('./data-transfer.cjs');
const excelTransfer=require('./excel-transfer.cjs');
const root=path.join(__dirname,'..');
let input='';
process.stdin.setEncoding('utf8');
process.stdin.on('data',chunk=>{input+=chunk;if(input.length>10*1024*1024)process.exit(1)});
process.stdin.on('end',async()=>{
  let store,auditTransaction=false;
  try{
    const {action,data,revision,sessionToken}=JSON.parse(input);
    store=new Store(process.env.TAXGUARD_DB_PATH||path.join(root,'database/taxguard.db'),root);
    seedSamples(store,root);
    const publicActions=new Set(['auth:status','auth:setup','login']);
    let session=null;
    if(!publicActions.has(action)&&action!=='logout')session=store.authorizeSession(sessionToken,'browser',action);
    const auditBefore=store.auditSnapshot(action);
    auditTransaction=store.isAuditedAction(action);if(auditTransaction)store.db.exec('BEGIN IMMEDIATE');
    let value;
    if(action==='load')value=store.load();
    else if(action==='auth:status')value=store.authStatus();
    else if(action==='auth:setup')value=store.setupAdministrator(data);
    else if(action==='login'){value=store.login(data?.username,data?.password);value.sessionToken=store.createSession(value.username,'browser');}
    else if(action==='logout')value={signedOut:store.revokeSession(sessionToken,'browser')};
    else if(action==='users:list')value=store.getUsers();
    else if(action==='users:save')value=store.saveUser(data);
    else if(action==='users:delete')value=store.deleteUser(data?.id);
    else if(action==='tasks:save')value=store.saveTaskAssignment(data,revision,session.username);
    else if(action==='tasks:delete')value=store.deleteTaskAssignment(data?.obligationKey,revision);
    else if(action==='filings:history')value=store.getFilingReversals(data?.obligationKey);
    else if(action==='filings:reopen')value=store.reopenFiling(data,revision,session.username);
    else if(action==='allocation:history')value=store.getAllocationReviewHistory(data?.clientId,data?.taxYear);
    else if(action==='email:settings:get')value=store.getEmailSettings();
    else if(action==='email:logs')value=store.getEmailReminderLogs(data?.limit);
    else if(action==='company:profile:get')value=store.getCompanyProfile();
    else if(action==='company:profile:save')value=store.saveCompanyProfile(data);
    else if(action==='documents:list')value=store.listClientDocuments(data?.clientId);
    else if(action==='documents:archive')value=store.listArchiveDocuments();
    else if(action==='documents:save')value=store.saveClientDocument(data);
    else if(action==='documents:get')value=store.getClientDocument(data?.id);
    else if(action==='documents:delete')value=store.deleteClientDocument(data?.id);
    else if(action==='data:export')value=dataTransfer.exportData(store,data?.sections);
    else if(action==='data:preview-import')value=dataTransfer.previewDataImport(store,data?.payload,data?.sections);
    else if(action==='data:import')value=dataTransfer.importData(store,data?.payload,data?.sections,revision);
    else if(action==='data:export-xlsx')value=await excelTransfer.exportWorkbook(store,data?.sections,data?.options);
    else if(action==='data:read-xlsx')value=await excelTransfer.readWorkbook(data?.base64);
    else if(action==='clients:import-csv')value=store.importClientsCsv(data?.text);
    else if(action==='clients:import-xlsx'){
      if(typeof data?.base64!=='string'||data.base64.length>7*1024*1024||!/^[A-Za-z0-9+/]+={0,2}$/.test(data.base64))throw Error('Invalid Excel file.');
      value=store.importClientsRows(await parseXlsxBuffer(Buffer.from(data.base64,'base64')));
    }
    else if(action==='clients:fields:get')value=store.getClientFields();
    else if(action==='clients:fields:save')value=store.saveClientFields(data?.fields);
    else if(action==='clients:fields:rename')value=store.renameClientField(data?.oldName,data?.newName,revision);
    else if(action==='calendar:list')value=store.getCalendarRules();
    else if(action==='calendar:save')value=store.saveCalendarRule(data);
    else if(action==='calendar:delete')value=store.deleteCalendarRule(data?.id);
    else if(action==='audit:list')value=store.getAuditLogs(data);
    else if(action==='save'||action==='forms'){
      if(!Number.isSafeInteger(revision))throw Error('Reload TaxGuard before saving.');
      value=action==='save'?store.saveState(data,revision,session.username):store.saveForms(data,revision);
    }else throw Error('Unsupported database operation.');
    store.recordAudit(session,action,data,auditBefore);
    if(auditTransaction){store.db.exec('COMMIT');auditTransaction=false;}
    process.stdout.write(JSON.stringify({ok:true,value}));
  }catch(error){if(auditTransaction)try{store.db.exec('ROLLBACK')}catch{}console.error('TaxGuard API operation failed:',error);process.stdout.write(JSON.stringify({ok:false,error:safeErrorMessage(error)}));}
  finally{store?.close();}
});
