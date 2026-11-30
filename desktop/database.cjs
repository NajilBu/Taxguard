const { DatabaseSync } = require('node:sqlite');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const {parseCsv}=require('./migration.cjs');
const allocation=require('../form-allocation.js');

const SCRYPT_N=16384,SCRYPT_R=8,SCRYPT_P=1,SCRYPT_BYTES=64;
const SESSION_IDLE_MS=30*60*1000;
const CURRENT_SCHEMA_VERSION=12;
const ADMIN_ACTIONS=new Set(['users:list','users:save','users:delete','company:save','company:profile:save','forms','tasks:save','tasks:delete','filings:reopen','regulatory:verify','email:settings:get','email:settings:save','email:logs','email:preview','email:test','email:run','data:preview-import','data:import','data:read-xlsx','clients:import-csv','clients:import-xlsx','clients:fields:save','clients:fields:rename','calendar:save','calendar:delete','records:import','backup:restore','audit:list']);
const AUDITED_ACTIONS=new Set(['save','forms','users:save','users:delete','company:save','company:profile:save','tasks:save','tasks:delete','filings:reopen','regulatory:verify','email:settings:save','email:test','email:run','documents:save','documents:delete','data:import','clients:import-csv','clients:import-xlsx','clients:fields:save','clients:fields:rename','calendar:save','calendar:delete','records:import','backup:restore']);
function legacyPasswordHash(password){return crypto.createHash('sha256').update(String(password)).digest('hex')}
function hashPassword(password) {
  const salt=crypto.randomBytes(16),derived=crypto.scryptSync(String(password),salt,SCRYPT_BYTES,{N:SCRYPT_N,r:SCRYPT_R,p:SCRYPT_P});
  return `scrypt$${SCRYPT_N}$${SCRYPT_R}$${SCRYPT_P}$${salt.toString('base64')}$${derived.toString('base64')}`;
}
function verifyPassword(password,stored){
  if(typeof stored!=='string')return {valid:false,needsUpgrade:false};
  if(/^[a-f0-9]{64}$/i.test(stored)){
    const actual=Buffer.from(legacyPasswordHash(password),'hex'),expected=Buffer.from(stored,'hex');
    return {valid:actual.length===expected.length&&crypto.timingSafeEqual(actual,expected),needsUpgrade:true};
  }
  const parts=stored.split('$');
  if(parts.length!==6||parts[0]!=='scrypt')return {valid:false,needsUpgrade:false};
  const n=Number(parts[1]),r=Number(parts[2]),p=Number(parts[3]);
  if(n!==SCRYPT_N||r!==SCRYPT_R||p!==SCRYPT_P)return {valid:false,needsUpgrade:false};
  try{
    const salt=Buffer.from(parts[4],'base64'),expected=Buffer.from(parts[5],'base64');
    if(salt.length!==16||expected.length!==SCRYPT_BYTES)return {valid:false,needsUpgrade:false};
    const actual=crypto.scryptSync(String(password),salt,expected.length,{N:n,r,p});
    return {valid:crypto.timingSafeEqual(actual,expected),needsUpgrade:false};
  }catch{return {valid:false,needsUpgrade:false}}
}
function safeErrorMessage(error){
  const message=String(error?.message||'Unexpected error.');
  if(error?.code||/SQLITE_|sqlite (?:error|busy|locked)|constraint failed|no such (?:table|column)|ENOENT|EACCES|EPERM/i.test(message))return 'The database operation could not be completed. No changes were saved.';
  return message.length>500?'The operation could not be completed. No changes were saved.':message;
}
function fileSignatureMatches(buffer,mime){
  if(!Buffer.isBuffer(buffer)||!buffer.length)return false;
  const hex=buffer.subarray(0,12).toString('hex'),ascii=buffer.subarray(0,12).toString('ascii');
  if(mime==='application/pdf')return ascii.startsWith('%PDF-');
  if(mime==='image/png')return hex.startsWith('89504e470d0a1a0a');
  if(mime==='image/jpeg')return hex.startsWith('ffd8ff');
  if(mime==='image/webp')return ascii.startsWith('RIFF')&&ascii.slice(8,12)==='WEBP';
  if(mime==='image/gif')return ascii.startsWith('GIF87a')||ascii.startsWith('GIF89a');
  if(mime==='image/bmp')return ascii.startsWith('BM');
  if(mime==='image/x-icon'||mime==='image/vnd.microsoft.icon')return hex.startsWith('00000100');
  return false;
}
function validatedDataImage(value,allowed,label,maxBytes){
  if(value==='')return '';
  if(typeof value!=='string'||value.length>Math.ceil(maxBytes*4/3)+200)throw Error(`${label} is too large.`);
  const match=value.match(/^data:image\/(png|jpeg|webp|gif|bmp|x-icon|vnd\.microsoft\.icon);base64,([a-zA-Z0-9+/]+={0,2})$/);
  if(!match)throw Error(label==='Company logo'?'Company logo must be a PNG, JPEG, WebP, GIF, BMP, or ICO image.':`${label} must be a PNG, JPEG, or WebP image.`);
  const mime='image/'+match[1],buffer=Buffer.from(match[2],'base64');
  if(!allowed.includes(mime)||buffer.length>maxBytes||!fileSignatureMatches(buffer,mime))throw Error(`${label} content does not match its image format.`);
  return value;
}

function date(value) {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    !Number.isNaN(Date.parse(value)) && new Date(value).toISOString().slice(0,10) === value;
}
function required(value, label) {
  if (typeof value !== 'string' || !value.trim() || value.length > 4000) throw Error(`${label} is required.`);
  return value.trim();
}
function scheduleDate(f, period, year) {
  if(f.overrides?.[year]?.[period]) return f.overrides[year][period];
  const i=f.periods.indexOf(period), raw=f.dates[i];
  if (date(raw)) return raw;
  if(f.frequency==='Monthly'||f.id==='1601-C'||f.id==='0619-E') return `${i===11?year+1:year}-${String(i===11?1:i+2).padStart(2,'0')}-${i===11?'15':'10'}`;
  return `${period==='Annual'||period==='Q4'?year+1:year}-${raw}`;
}
class Store {
  constructor(filename, root) {
    fs.mkdirSync(path.dirname(filename), {recursive:true});
    const existed=fs.existsSync(filename)&&fs.statSync(filename).size>0;
    this.filename=filename;this.db = new DatabaseSync(filename);
    try{
      this.db.exec('PRAGMA busy_timeout=5000;');
      const integrity=this.db.prepare('PRAGMA integrity_check').get()?.integrity_check;
      if(integrity!=='ok')throw Error(`Database integrity check failed: ${integrity||'unknown SQLite error'}. Restore a known-good backup.`);
      this.db.exec('PRAGMA foreign_keys=ON; PRAGMA journal_mode=WAL;');
      const version=Number(this.db.prepare('PRAGMA user_version').get().user_version||0);
      if(version>CURRENT_SCHEMA_VERSION)throw Error(`This database uses schema version ${version}, but this TaxGuard release supports up to version ${CURRENT_SCHEMA_VERSION}. Install a newer TaxGuard release.`);
      if(existed&&version<CURRENT_SCHEMA_VERSION)this.migrationBackupPath=this.createMigrationBackup(version,CURRENT_SCHEMA_VERSION);
      for(let next=version+1;next<=CURRENT_SCHEMA_VERSION;next++)this.applyMigration(next,root);
      this.ensureRuntimeTables();
    }catch(error){try{this.db.close()}catch{}throw Error(error.message.startsWith('Database')||error.message.startsWith('This database')?error.message:`Database could not be opened safely: ${error.message}`);}
    const defaults=JSON.parse(fs.readFileSync(path.join(root,'database/default-forms.json'),'utf8'));
    const insert=this.db.prepare('INSERT OR IGNORE INTO forms(code,name,frequency,schedule_json) VALUES(?,?,?,?)');
    const fill=this.db.prepare("UPDATE forms SET schedule_json=? WHERE code=? AND schedule_json='{}'");
    let changed=false;
    for(const f of defaults){changed=!!insert.run(f.id,f.name,f.frequency,JSON.stringify(f)).changes||changed;changed=!!fill.run(JSON.stringify(f),f.id).changes||changed;}
    if(changed||!this.db.prepare('SELECT id FROM deadlines LIMIT 1').get())this.saveForms(this.load().forms);
  }
  ensureRuntimeTables(){
    this.db.exec("CREATE TABLE IF NOT EXISTS auth_sessions(token_hash TEXT PRIMARY KEY,username TEXT NOT NULL,scope TEXT NOT NULL CHECK(scope IN ('electron','browser')),expires_at INTEGER NOT NULL,last_seen INTEGER NOT NULL); CREATE INDEX IF NOT EXISTS idx_auth_sessions_expiry ON auth_sessions(expires_at); CREATE TABLE IF NOT EXISTS audit_log(id INTEGER PRIMARY KEY AUTOINCREMENT,occurred_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,username TEXT NOT NULL,role TEXT NOT NULL,action TEXT NOT NULL,entity_type TEXT NOT NULL,entity_id TEXT NOT NULL DEFAULT '',summary_json TEXT NOT NULL DEFAULT '{}'); CREATE INDEX IF NOT EXISTS idx_audit_log_time ON audit_log(occurred_at DESC); CREATE INDEX IF NOT EXISTS idx_audit_log_user ON audit_log(username); CREATE INDEX IF NOT EXISTS idx_audit_log_action ON audit_log(action); CREATE TABLE IF NOT EXISTS task_assignments(obligation_key TEXT PRIMARY KEY,client_id INTEGER NOT NULL REFERENCES clients(id) ON DELETE CASCADE,tax_year INTEGER NOT NULL,form_code TEXT NOT NULL,period TEXT NOT NULL,assigned_user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE RESTRICT,priority TEXT NOT NULL DEFAULT 'Normal' CHECK(priority IN ('Low','Normal','High','Urgent')),internal_due_date TEXT NOT NULL DEFAULT '',notes TEXT NOT NULL DEFAULT '',assigned_by TEXT NOT NULL,assigned_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP); CREATE INDEX IF NOT EXISTS idx_task_assignments_user ON task_assignments(assigned_user_id); CREATE INDEX IF NOT EXISTS idx_task_assignments_year ON task_assignments(tax_year);");
    this.db.exec("CREATE TABLE IF NOT EXISTS filing_reversals(id INTEGER PRIMARY KEY AUTOINCREMENT,obligation_key TEXT NOT NULL,client_id INTEGER NOT NULL REFERENCES clients(id) ON DELETE CASCADE,form_code TEXT NOT NULL,tax_year INTEGER NOT NULL,period TEXT NOT NULL,filing_date TEXT NOT NULL,reference_number TEXT NOT NULL DEFAULT '',remarks TEXT NOT NULL DEFAULT '',reason TEXT NOT NULL,reversed_by TEXT NOT NULL,reversed_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP); CREATE INDEX IF NOT EXISTS idx_filing_reversals_key ON filing_reversals(obligation_key,reversed_at DESC);");
    this.db.exec("CREATE TABLE IF NOT EXISTS allocation_review_history(id INTEGER PRIMARY KEY AUTOINCREMENT,client_id INTEGER NOT NULL REFERENCES clients(id) ON DELETE CASCADE,tax_year INTEGER NOT NULL,status TEXT NOT NULL,reviewer TEXT NOT NULL,reviewed_at TEXT NOT NULL,registration_reference TEXT NOT NULL DEFAULT '',notes TEXT NOT NULL DEFAULT '',issues_json TEXT NOT NULL DEFAULT '[]',forms_json TEXT NOT NULL DEFAULT '[]',profile_json TEXT NOT NULL DEFAULT '{}',created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP); CREATE INDEX IF NOT EXISTS idx_allocation_review_client_year ON allocation_review_history(client_id,tax_year,id DESC);");
    this.db.exec("CREATE TABLE IF NOT EXISTS regulatory_verifications(id INTEGER PRIMARY KEY AUTOINCREMENT,form_code TEXT NOT NULL,tax_year INTEGER NOT NULL,schedule_fingerprint TEXT NOT NULL,source_url TEXT NOT NULL,source_reference TEXT NOT NULL,notes TEXT NOT NULL DEFAULT '',verified_by TEXT NOT NULL,verified_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP); CREATE INDEX IF NOT EXISTS idx_regulatory_verification_form_year ON regulatory_verifications(form_code,tax_year,id DESC);");
    this.db.exec("CREATE TABLE IF NOT EXISTS email_settings(id INTEGER PRIMARY KEY CHECK(id=1),enabled INTEGER NOT NULL DEFAULT 0 CHECK(enabled IN (0,1)),smtp_host TEXT NOT NULL DEFAULT '',smtp_port INTEGER NOT NULL DEFAULT 587,security TEXT NOT NULL DEFAULT 'starttls' CHECK(security IN ('starttls','tls','none')),smtp_user TEXT NOT NULL DEFAULT '',password_cipher TEXT NOT NULL DEFAULT '',sender_name TEXT NOT NULL DEFAULT '',sender_email TEXT NOT NULL DEFAULT '',recipient_mode TEXT NOT NULL DEFAULT 'internal' CHECK(recipient_mode IN ('client','internal','both')),recipients TEXT NOT NULL DEFAULT '',thresholds_json TEXT NOT NULL DEFAULT '[7,3,0,-1]',subject_template TEXT NOT NULL DEFAULT 'TaxGuard reminder: {form_code} for {client_name} is due {due_date}',body_template TEXT NOT NULL DEFAULT 'Client: {client_name}\\nForm: {form_code}\\nPeriod: {period}\\nDue date: {due_date}\\nAssigned to: {assigned_employee}\\nPriority: {priority}\\n\\nPlease review this filing in TaxGuard.',updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP); INSERT OR IGNORE INTO email_settings(id) VALUES(1); CREATE TABLE IF NOT EXISTS email_reminder_log(id INTEGER PRIMARY KEY AUTOINCREMENT,obligation_key TEXT NOT NULL,threshold TEXT NOT NULL,recipient TEXT NOT NULL,status TEXT NOT NULL CHECK(status IN ('sent','failed','skipped')),subject TEXT NOT NULL DEFAULT '',error TEXT NOT NULL DEFAULT '',attempted_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,UNIQUE(obligation_key,threshold,recipient,status)); CREATE INDEX IF NOT EXISTS idx_email_reminder_log_time ON email_reminder_log(attempted_at DESC);");
  }
  createMigrationBackup(from,to){
    const stamp=new Date().toISOString().replace(/[:.]/g,'-'),target=`${this.filename}.pre-migration-v${from}-to-v${to}-${stamp}.db`;
    this.db.exec("VACUUM INTO '"+target.replace(/'/g,"''")+"'");
    Store.validateBackup(target,{allowUnversioned:true});
    return target;
  }
  applyMigration(version,root){
    const hasColumn=(table,column)=>this.db.prepare(`PRAGMA table_info(${table})`).all().some(item=>item.name===column);
    this.db.exec('BEGIN IMMEDIATE');
    try{
      if(version===1)this.db.exec(fs.readFileSync(path.join(root,'database/schema.sql'),'utf8'));
      else if(version===2){
        if(!hasColumn('users','profile_photo'))this.db.exec("ALTER TABLE users ADD COLUMN profile_photo TEXT NOT NULL DEFAULT ''");
        if(!hasColumn('clients','pulled_out_at'))this.db.exec('ALTER TABLE clients ADD COLUMN pulled_out_at TEXT');
        if(!hasColumn('clients','service_history_json'))this.db.exec("ALTER TABLE clients ADD COLUMN service_history_json TEXT NOT NULL DEFAULT '[]'");
        if(!hasColumn('clients','custom_fields_json'))this.db.exec("ALTER TABLE clients ADD COLUMN custom_fields_json TEXT NOT NULL DEFAULT '{}'");
        if(!hasColumn('forms','schedule_json'))this.db.exec("ALTER TABLE forms ADD COLUMN schedule_json TEXT NOT NULL DEFAULT '{}'");
        this.db.exec("CREATE UNIQUE INDEX IF NOT EXISTS unique_client_deadline ON filings(client_id,deadline_id); CREATE TABLE IF NOT EXISTS workspace_meta(key TEXT PRIMARY KEY,value TEXT NOT NULL); INSERT OR IGNORE INTO workspace_meta VALUES('revision','0'); CREATE TABLE IF NOT EXISTS client_year_profiles(client_id INTEGER NOT NULL REFERENCES clients(id) ON DELETE CASCADE,tax_year INTEGER NOT NULL,profile_json TEXT NOT NULL,PRIMARY KEY(client_id,tax_year));");
      }else if(version===3)this.db.exec("CREATE TABLE IF NOT EXISTS client_documents(id INTEGER PRIMARY KEY AUTOINCREMENT,client_id INTEGER NOT NULL REFERENCES clients(id) ON DELETE CASCADE,filing_key TEXT NOT NULL DEFAULT '',filename TEXT NOT NULL,mime_type TEXT NOT NULL,content_base64 TEXT NOT NULL,created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP); CREATE INDEX IF NOT EXISTS idx_client_documents_client ON client_documents(client_id); CREATE TABLE IF NOT EXISTS calendar_rules(id INTEGER PRIMARY KEY AUTOINCREMENT,rule_type TEXT NOT NULL CHECK(rule_type IN ('holiday','extension')),rule_date TEXT NOT NULL,label TEXT NOT NULL DEFAULT '',form_code TEXT NOT NULL DEFAULT '',tax_year INTEGER NOT NULL DEFAULT 0,period TEXT NOT NULL DEFAULT '',adjusted_due TEXT NOT NULL DEFAULT '',source_url TEXT NOT NULL DEFAULT '');");
      else if(version===4)this.db.exec("CREATE TABLE IF NOT EXISTS auth_sessions(token_hash TEXT PRIMARY KEY,username TEXT NOT NULL,scope TEXT NOT NULL CHECK(scope IN ('electron','browser')),expires_at INTEGER NOT NULL,last_seen INTEGER NOT NULL); CREATE INDEX IF NOT EXISTS idx_auth_sessions_expiry ON auth_sessions(expires_at);");
      else if(version===5)this.db.exec("CREATE TABLE IF NOT EXISTS audit_log(id INTEGER PRIMARY KEY AUTOINCREMENT,occurred_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,username TEXT NOT NULL,role TEXT NOT NULL,action TEXT NOT NULL,entity_type TEXT NOT NULL,entity_id TEXT NOT NULL DEFAULT '',summary_json TEXT NOT NULL DEFAULT '{}'); CREATE INDEX IF NOT EXISTS idx_audit_log_time ON audit_log(occurred_at DESC); CREATE INDEX IF NOT EXISTS idx_audit_log_user ON audit_log(username); CREATE INDEX IF NOT EXISTS idx_audit_log_action ON audit_log(action);");
      else if(version===6)this.db.exec("CREATE TABLE IF NOT EXISTS task_assignments(obligation_key TEXT PRIMARY KEY,client_id INTEGER NOT NULL REFERENCES clients(id) ON DELETE CASCADE,tax_year INTEGER NOT NULL,form_code TEXT NOT NULL,period TEXT NOT NULL,assigned_user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE RESTRICT,priority TEXT NOT NULL DEFAULT 'Normal' CHECK(priority IN ('Low','Normal','High','Urgent')),internal_due_date TEXT NOT NULL DEFAULT '',notes TEXT NOT NULL DEFAULT '',assigned_by TEXT NOT NULL,assigned_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP); CREATE INDEX IF NOT EXISTS idx_task_assignments_user ON task_assignments(assigned_user_id); CREATE INDEX IF NOT EXISTS idx_task_assignments_year ON task_assignments(tax_year);");
      else if(version===7)this.db.exec("CREATE TABLE IF NOT EXISTS email_settings(id INTEGER PRIMARY KEY CHECK(id=1),enabled INTEGER NOT NULL DEFAULT 0 CHECK(enabled IN (0,1)),smtp_host TEXT NOT NULL DEFAULT '',smtp_port INTEGER NOT NULL DEFAULT 587,security TEXT NOT NULL DEFAULT 'starttls' CHECK(security IN ('starttls','tls','none')),smtp_user TEXT NOT NULL DEFAULT '',password_cipher TEXT NOT NULL DEFAULT '',sender_name TEXT NOT NULL DEFAULT '',sender_email TEXT NOT NULL DEFAULT '',recipients TEXT NOT NULL DEFAULT '',thresholds_json TEXT NOT NULL DEFAULT '[7,3,0,-1]',subject_template TEXT NOT NULL DEFAULT 'TaxGuard reminder: {form_code} for {client_name} is due {due_date}',body_template TEXT NOT NULL DEFAULT 'Client: {client_name}\\nForm: {form_code}\\nPeriod: {period}\\nDue date: {due_date}\\nAssigned to: {assigned_employee}\\nPriority: {priority}\\n\\nPlease review this filing in TaxGuard.',updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP); INSERT OR IGNORE INTO email_settings(id) VALUES(1); CREATE TABLE IF NOT EXISTS email_reminder_log(id INTEGER PRIMARY KEY AUTOINCREMENT,obligation_key TEXT NOT NULL,threshold TEXT NOT NULL,recipient TEXT NOT NULL,status TEXT NOT NULL CHECK(status IN ('sent','failed','skipped')),subject TEXT NOT NULL DEFAULT '',error TEXT NOT NULL DEFAULT '',attempted_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,UNIQUE(obligation_key,threshold,recipient,status)); CREATE INDEX IF NOT EXISTS idx_email_reminder_log_time ON email_reminder_log(attempted_at DESC);");
      else if(version===8){
        if(!hasColumn('clients','email'))this.db.exec("ALTER TABLE clients ADD COLUMN email TEXT NOT NULL DEFAULT ''");
        if(!hasColumn('email_settings','recipient_mode'))this.db.exec("ALTER TABLE email_settings ADD COLUMN recipient_mode TEXT NOT NULL DEFAULT 'internal' CHECK(recipient_mode IN ('client','internal','both'))");
      }
      else if(version===9)this.db.exec("CREATE TABLE IF NOT EXISTS filing_reversals(id INTEGER PRIMARY KEY AUTOINCREMENT,obligation_key TEXT NOT NULL,client_id INTEGER NOT NULL REFERENCES clients(id) ON DELETE CASCADE,form_code TEXT NOT NULL,tax_year INTEGER NOT NULL,period TEXT NOT NULL,filing_date TEXT NOT NULL,reference_number TEXT NOT NULL DEFAULT '',remarks TEXT NOT NULL DEFAULT '',reason TEXT NOT NULL,reversed_by TEXT NOT NULL,reversed_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP); CREATE INDEX IF NOT EXISTS idx_filing_reversals_key ON filing_reversals(obligation_key,reversed_at DESC);");
      else if(version===10)this.db.exec("CREATE TABLE IF NOT EXISTS allocation_review_history(id INTEGER PRIMARY KEY AUTOINCREMENT,client_id INTEGER NOT NULL REFERENCES clients(id) ON DELETE CASCADE,tax_year INTEGER NOT NULL,status TEXT NOT NULL,reviewer TEXT NOT NULL,reviewed_at TEXT NOT NULL,registration_reference TEXT NOT NULL DEFAULT '',notes TEXT NOT NULL DEFAULT '',issues_json TEXT NOT NULL DEFAULT '[]',forms_json TEXT NOT NULL DEFAULT '[]',profile_json TEXT NOT NULL DEFAULT '{}',created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP); CREATE INDEX IF NOT EXISTS idx_allocation_review_client_year ON allocation_review_history(client_id,tax_year,id DESC);");
      else if(version===11)this.db.exec("CREATE TABLE IF NOT EXISTS regulatory_verifications(id INTEGER PRIMARY KEY AUTOINCREMENT,form_code TEXT NOT NULL,tax_year INTEGER NOT NULL,schedule_fingerprint TEXT NOT NULL,source_url TEXT NOT NULL,source_reference TEXT NOT NULL,notes TEXT NOT NULL DEFAULT '',verified_by TEXT NOT NULL,verified_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP); CREATE INDEX IF NOT EXISTS idx_regulatory_verification_form_year ON regulatory_verifications(form_code,tax_year,id DESC);");
      else if(version===12)this.db.exec("CREATE INDEX IF NOT EXISTS idx_client_documents_filing ON client_documents(filing_key);");
      else throw Error('Missing database migration '+version+'.');
      this.db.exec(`PRAGMA user_version=${version}; COMMIT`);
    }catch(error){try{this.db.exec('ROLLBACK')}catch{}throw Error(`Database migration ${version} failed: ${error.message}`);}
  }
  load() {
    const forms=this.db.prepare('SELECT * FROM forms ORDER BY id').all().map(f=>({...JSON.parse(f.schedule_json),id:f.code,name:f.name,frequency:f.frequency}));
    const clients=this.db.prepare('SELECT * FROM clients ORDER BY id').all().map(c=>{const history=JSON.parse(c.service_history_json||'[]');return {id:c.id,name:c.name,tin:c.tin,email:c.email||'',type:c.business_type,tax:c.tax_type,status:c.status,start:c.start_of_filing,pulledOutAt:c.pulled_out_at||undefined,serviceHistory:history.length?history:c.status==='Pulled out'&&c.pulled_out_at?[{end:c.pulled_out_at,restart:null}]:[],customFields:JSON.parse(c.custom_fields_json||'{}'),remarks:c.remarks,forms:this.db.prepare('SELECT f.code FROM client_forms cf JOIN forms f ON f.id=cf.form_id WHERE cf.client_id=?').all(c.id).map(f=>f.code)};});
    for(const c of clients){
      const profiles=this.db.prepare('SELECT tax_year,profile_json FROM client_year_profiles WHERE client_id=?').all(c.id);
      if(profiles.length)c.yearProfiles=Object.fromEntries(profiles.map(p=>[p.tax_year,JSON.parse(p.profile_json)]));
    }
    const filings={};
    for(const r of this.db.prepare('SELECT fi.*, f.code, d.tax_year, d.period FROM filings fi JOIN forms f ON f.id=fi.form_id JOIN deadlines d ON d.id=fi.deadline_id').all()) filings[`${r.client_id}:${r.tax_year}:${r.code}:${r.period}`]={date:r.filing_date,reference:r.reference_number,remarks:r.remarks};
    return {clients,filings,forms,assignments:this.getTaskAssignments(),taskUsers:this.getTaskUsers(),revision:this.revision()};
  }
  getTaskUsers(){return this.db.prepare("SELECT id,username,role FROM users WHERE is_active=1 ORDER BY username COLLATE NOCASE").all();}
  getTaskAssignments(){
    return this.db.prepare("SELECT ta.obligation_key AS obligationKey,ta.client_id AS clientId,ta.tax_year AS taxYear,ta.form_code AS formCode,ta.period,ta.assigned_user_id AS assignedUserId,u.username AS assignedUsername,u.role AS assignedRole,ta.priority,ta.internal_due_date AS internalDueDate,ta.notes,ta.assigned_by AS assignedBy,ta.assigned_at AS assignedAt,ta.updated_at AS updatedAt FROM task_assignments ta JOIN users u ON u.id=ta.assigned_user_id ORDER BY ta.tax_year,ta.obligation_key").all();
  }
  validateTaskAssignment(data){
    if(!data||typeof data!=='object')throw Error('Invalid task assignment.');
    const key=required(data.obligationKey,'Obligation'),parts=key.split(':');
    if(parts.length!==4)throw Error('Invalid obligation key.');
    const clientId=Number(parts[0]),taxYear=Number(parts[1]),formCode=parts[2],period=parts[3],assignedUserId=Number(data.assignedUserId);
    if(!Number.isSafeInteger(clientId)||!Number.isInteger(taxYear)||taxYear<1000||taxYear>9998||!formCode||!period)throw Error('Invalid obligation key.');
    if(!this.db.prepare('SELECT 1 FROM clients WHERE id=?').get(clientId))throw Error('Client no longer exists.');
    const form=this.db.prepare('SELECT id,schedule_json FROM forms WHERE code=?').get(formCode);
    if(!form)throw Error('Form no longer exists.');
    const schedule=JSON.parse(form.schedule_json||'{}');
    if(!Array.isArray(schedule.periods)||!schedule.periods.includes(period))throw Error('Covered period no longer exists.');
    const user=this.db.prepare('SELECT id FROM users WHERE id=? AND is_active=1').get(assignedUserId);
    if(!user)throw Error('Select an active employee.');
    const priority=String(data.priority||'Normal');
    if(!['Low','Normal','High','Urgent'].includes(priority))throw Error('Invalid task priority.');
    const internalDueDate=String(data.internalDueDate||'');
    if(internalDueDate&&!date(internalDueDate))throw Error('Invalid internal deadline.');
    if(internalDueDate&&internalDueDate>scheduleDate(schedule,period,taxYear))throw Error('Internal deadline cannot be after the statutory due date.');
    const notes=String(data.notes||'').trim();if(notes.length>1000)throw Error('Task remarks must be 1000 characters or fewer.');
    return {key,clientId,taxYear,formCode,period,assignedUserId,priority,internalDueDate,notes};
  }
  saveTaskAssignment(data,expected,assignedBy){
    if(!Number.isSafeInteger(expected))throw Error('Reload TaxGuard before saving.');
    const task=this.validateTaskAssignment(data),actor=required(assignedBy,'Assigned by');
    this.transaction(()=>{this.checkRevision(expected);this.db.prepare("INSERT INTO task_assignments(obligation_key,client_id,tax_year,form_code,period,assigned_user_id,priority,internal_due_date,notes,assigned_by) VALUES(?,?,?,?,?,?,?,?,?,?) ON CONFLICT(obligation_key) DO UPDATE SET assigned_user_id=excluded.assigned_user_id,priority=excluded.priority,internal_due_date=excluded.internal_due_date,notes=excluded.notes,assigned_by=excluded.assigned_by,updated_at=CURRENT_TIMESTAMP").run(task.key,task.clientId,task.taxYear,task.formCode,task.period,task.assignedUserId,task.priority,task.internalDueDate,task.notes,actor);this.bumpRevision();});
    return {assignments:this.getTaskAssignments(),revision:this.revision()};
  }
  deleteTaskAssignment(obligationKey,expected){
    if(!Number.isSafeInteger(expected))throw Error('Reload TaxGuard before saving.');
    const key=required(obligationKey,'Obligation');
    this.transaction(()=>{this.checkRevision(expected);this.db.prepare('DELETE FROM task_assignments WHERE obligation_key=?').run(key);this.bumpRevision();});
    return {assignments:this.getTaskAssignments(),revision:this.revision()};
  }
  parseObligationKey(obligationKey){
    const key=required(obligationKey,'Obligation'),parts=key.split(':');
    if(parts.length!==4)throw Error('Invalid obligation key.');
    const clientId=Number(parts[0]),taxYear=Number(parts[1]),formCode=parts[2],period=parts[3];
    if(!Number.isSafeInteger(clientId)||clientId<=0||!Number.isInteger(taxYear)||taxYear<1000||taxYear>9998||!/^[A-Za-z0-9() ._-]+$/.test(formCode)||!/^[A-Za-z0-9 _-]+$/.test(period))throw Error('Invalid obligation key.');
    return {key,clientId,taxYear,formCode,period};
  }
  getFilingReversals(obligationKey){
    const {key}=this.parseObligationKey(obligationKey);
    return this.db.prepare('SELECT id,obligation_key AS obligationKey,filing_date AS filingDate,reference_number AS referenceNumber,remarks,reason,reversed_by AS reversedBy,reversed_at AS reversedAt FROM filing_reversals WHERE obligation_key=? ORDER BY id DESC').all(key);
  }
  getAllocationReviewHistory(clientId,taxYear){
    const id=Number(clientId),year=Number(taxYear);
    if(!Number.isSafeInteger(id)||id<=0||!Number.isInteger(year)||year<1000||year>9998)throw Error('Invalid allocation review history request.');
    return this.db.prepare('SELECT id,client_id AS clientId,tax_year AS taxYear,status,reviewer,reviewed_at AS reviewedAt,registration_reference AS registrationReference,notes,issues_json AS issuesJson,forms_json AS formsJson,created_at AS createdAt FROM allocation_review_history WHERE client_id=? AND tax_year=? ORDER BY id DESC').all(id,year).map(row=>({...row,issues:JSON.parse(row.issuesJson),forms:JSON.parse(row.formsJson),issuesJson:undefined,formsJson:undefined}));
  }
  reopenFiling(data,expected,reversedBy){
    if(!Number.isSafeInteger(expected))throw Error('Reload TaxGuard before changing this filing.');
    const item=this.parseObligationKey(data?.obligationKey),reason=required(data?.reason,'Reason for marking this filing as unfiled'),actor=required(reversedBy,'Reversed by');
    if(reason.length<10)throw Error('Explain the reversal reason using at least 10 characters.');
    if(reason.length>1000)throw Error('Reversal reason must be 1000 characters or fewer.');
    this.transaction(()=>{
      this.checkRevision(expected);
      const filing=this.db.prepare('SELECT fi.id,fi.filing_date,fi.reference_number,fi.remarks FROM filings fi JOIN forms f ON f.id=fi.form_id JOIN deadlines d ON d.id=fi.deadline_id WHERE fi.client_id=? AND f.code=? AND d.tax_year=? AND d.period=?').get(item.clientId,item.formCode,item.taxYear,item.period);
      if(!filing)throw Error('This obligation is already unfiled. Reload TaxGuard and try again.');
      this.db.prepare('INSERT INTO filing_reversals(obligation_key,client_id,form_code,tax_year,period,filing_date,reference_number,remarks,reason,reversed_by) VALUES(?,?,?,?,?,?,?,?,?,?)').run(item.key,item.clientId,item.formCode,item.taxYear,item.period,filing.filing_date,filing.reference_number||'',filing.remarks||'',reason,actor);
      this.db.prepare('DELETE FROM filings WHERE id=?').run(filing.id);
      this.bumpRevision();
    });
    return {revision:this.revision(),filings:this.load().filings,history:this.getFilingReversals(item.key)};
  }
  getEmailSettings(){
    const row=this.db.prepare('SELECT * FROM email_settings WHERE id=1').get();
    return {enabled:!!row.enabled,smtpHost:row.smtp_host,smtpPort:row.smtp_port,security:row.security,smtpUser:row.smtp_user,passwordConfigured:!!row.password_cipher,senderName:row.sender_name||this.getCompanyName(),senderEmail:row.sender_email,recipientMode:row.recipient_mode||'internal',recipients:row.recipients,thresholds:JSON.parse(row.thresholds_json||'[7,3,0,-1]'),subjectTemplate:row.subject_template,bodyTemplate:row.body_template,updatedAt:row.updated_at};
  }
  getEmailPasswordCipher(){return this.db.prepare('SELECT password_cipher FROM email_settings WHERE id=1').get()?.password_cipher||'';}
  saveEmailSettings(settings,passwordCipher){
    if(!settings||typeof settings!=='object')throw Error('Invalid email settings.');
    const smtpHost=String(settings.smtpHost||'').trim(),smtpPort=Number(settings.smtpPort),security=String(settings.security||'starttls'),smtpUser=String(settings.smtpUser||'').trim(),senderName=String(settings.senderName||'').trim(),senderEmail=String(settings.senderEmail||'').trim().toLowerCase(),recipientMode=String(settings.recipientMode||'internal');
    if(smtpHost.length>255||smtpUser.length>255||senderName.length>120)throw Error('Email settings are too long.');
    if(!Number.isInteger(smtpPort)||smtpPort<1||smtpPort>65535)throw Error('SMTP port must be between 1 and 65535.');
    if(!['starttls','tls','none'].includes(security))throw Error('Invalid SMTP security option.');
    if(!['client','internal','both'].includes(recipientMode))throw Error('Invalid reminder recipient mode.');
    const email=value=>/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
    if(senderEmail&&!email(senderEmail))throw Error('Enter a valid sender email address.');
    const recipients=String(settings.recipients||'').split(/[;,\n]/).map(value=>value.trim().toLowerCase()).filter(Boolean);
    if(recipients.length>50||recipients.some(value=>!email(value)))throw Error('Enter valid recipient email addresses separated by commas.');
    const thresholds=[...new Set((Array.isArray(settings.thresholds)?settings.thresholds:[]).map(Number))].filter(value=>[7,3,0,-1].includes(value));
    if(!thresholds.length)throw Error('Select at least one reminder timing.');
    const subjectTemplate=required(settings.subjectTemplate,'Email subject'),bodyTemplate=required(settings.bodyTemplate,'Email message');
    if(subjectTemplate.length>500||bodyTemplate.length>4000)throw Error('Email template is too long.');
    const cipher=passwordCipher===undefined?this.getEmailPasswordCipher():String(passwordCipher||'');
    if(['internal','both'].includes(recipientMode)&&!recipients.length)throw Error('Add at least one internal reminder recipient.');
    this.db.prepare("UPDATE email_settings SET enabled=?,smtp_host=?,smtp_port=?,security=?,smtp_user=?,password_cipher=?,sender_name=?,sender_email=?,recipient_mode=?,recipients=?,thresholds_json=?,subject_template=?,body_template=?,updated_at=CURRENT_TIMESTAMP WHERE id=1").run(settings.enabled?1:0,smtpHost,smtpPort,security,smtpUser,cipher,senderName,senderEmail,recipientMode,[...new Set(recipients)].join(', '),JSON.stringify(thresholds),subjectTemplate,bodyTemplate);
    return this.getEmailSettings();
  }
  getEmailReminderLogs(limit=100){
    const safe=Math.min(500,Math.max(1,Number(limit)||100));
    return this.db.prepare('SELECT id,obligation_key AS obligationKey,threshold,recipient,status,subject,error,attempted_at AS attemptedAt FROM email_reminder_log ORDER BY id DESC LIMIT ?').all(safe);
  }
  getReminderCandidates(){
    const rules=this.getCalendarRules(),holidays=new Set(rules.filter(rule=>rule.rule_type==='holiday').map(rule=>rule.rule_date));
    return this.db.prepare("SELECT ta.obligation_key AS obligationKey,c.name AS clientName,c.email AS clientEmail,ta.form_code AS formCode,ta.tax_year AS taxYear,ta.period,ta.internal_due_date AS internalDueDate,d.due_date AS statutoryDue,u.username AS assignedEmployee,ta.priority FROM task_assignments ta JOIN clients c ON c.id=ta.client_id JOIN users u ON u.id=ta.assigned_user_id JOIN forms f ON f.code=ta.form_code JOIN deadlines d ON d.form_id=f.id AND d.tax_year=ta.tax_year AND d.period=ta.period LEFT JOIN filings fi ON fi.client_id=ta.client_id AND fi.deadline_id=d.id WHERE fi.id IS NULL AND c.status='Active' ORDER BY d.due_date").all().map(item=>{
      if(item.internalDueDate)return {...item,dueDate:item.internalDueDate};
      const extension=rules.filter(rule=>rule.rule_type==='extension'&&rule.form_code===item.formCode&&rule.tax_year===item.taxYear&&rule.period===item.period).at(-1);let dueDate=extension?.adjusted_due||item.statutoryDue;
      for(let attempt=0;attempt<14;attempt++){const value=new Date(dueDate+'T00:00:00Z'),day=value.getUTCDay();if(day!==0&&day!==6&&!holidays.has(dueDate))break;value.setUTCDate(value.getUTCDate()+1);dueDate=value.toISOString().slice(0,10);}
      return {...item,dueDate};
    });
  }
  emailReminderWasSent(obligationKey,threshold,recipient){return !!this.db.prepare("SELECT 1 FROM email_reminder_log WHERE obligation_key=? AND threshold=? AND recipient=? AND status='sent'").get(obligationKey,String(threshold),recipient);}
  recordEmailReminder(result){
    if(!result||!['sent','failed','skipped'].includes(result.status))throw Error('Invalid reminder result.');
    this.db.prepare("INSERT INTO email_reminder_log(obligation_key,threshold,recipient,status,subject,error) VALUES(?,?,?,?,?,?) ON CONFLICT(obligation_key,threshold,recipient,status) DO UPDATE SET subject=excluded.subject,error=excluded.error,attempted_at=CURRENT_TIMESTAMP").run(String(result.obligationKey||''),String(result.threshold||''),String(result.recipient||''),result.status,String(result.subject||'').slice(0,500),String(result.error||'').slice(0,1000));
  }
  revision(){return Number(this.db.prepare("SELECT value FROM workspace_meta WHERE key='revision'").get().value)}
  checkRevision(expected){if(expected!==undefined&&expected!==this.revision())throw Error('Records changed in another window. The latest records have been loaded; reopen and try your edit again.');}
  bumpRevision(){this.db.prepare("UPDATE workspace_meta SET value=CAST(value AS INTEGER)+1 WHERE key='revision'").run();}
  transaction(fn){this.db.exec('SAVEPOINT write_records');try{fn();this.db.exec('RELEASE write_records')}catch(e){this.db.exec('ROLLBACK TO write_records; RELEASE write_records');throw e}}
  saveForms(forms,expected) {
    if(!Array.isArray(forms)||forms.length>300) throw Error('Invalid form list.');
    this.transaction(()=>{
      this.checkRevision(expected);
      const seen=new Set();
      for(const f of forms){
        required(f.id,'Form code');required(f.name,'Description');
        if(!/^[A-Za-z0-9() ._-]+$/.test(f.id)||seen.has(f.id)) throw Error('Form codes must be unique and contain no special markup.');
        seen.add(f.id);
        if(!Array.isArray(f.periods)||!f.periods.length||f.periods.length>24||!Array.isArray(f.dates))throw Error('Provide covered periods and dates.');
        if(new Set(f.periods).size!==f.periods.length)throw Error('Period names must be unique.');
        for(const p of f.periods){required(p,'Period');if(!/^[A-Za-z0-9 _-]+$/.test(p))throw Error('Invalid period label.');}
        const frequency=f.frequency||(f.periods[0]==='Annual'?'Annual':f.id==='1601-C'?'Monthly':'Quarterly');
        this.db.prepare('INSERT INTO forms(code,name,frequency,schedule_json) VALUES(?,?,?,?) ON CONFLICT(code) DO UPDATE SET name=excluded.name,frequency=excluded.frequency,schedule_json=excluded.schedule_json').run(f.id,f.name,frequency,JSON.stringify(f));
        const fid=this.db.prepare('SELECT id FROM forms WHERE code=?').get(f.id).id;
        const currentYear=new Date().getFullYear();
        const years=new Set([currentYear-1,currentYear,currentYear+1,...this.db.prepare('SELECT DISTINCT tax_year FROM deadlines WHERE form_id=?').all(fid).map(d=>d.tax_year),...Object.keys(f.overrides||{}).map(Number)]);
        for(const y of years)for(const p of f.periods){const due=scheduleDate(f,p,y);if(!date(due))throw Error(`Invalid due date for ${f.id}, ${p}: ${due}`);this.db.prepare('INSERT INTO deadlines(form_id,tax_year,period,due_date) VALUES(?,?,?,?) ON CONFLICT(form_id,tax_year,period) DO UPDATE SET due_date=excluded.due_date').run(fid,y,p,due);}
      }
      this.bumpRevision();
    });
    return this.revision();
  }
  saveState(state,expected,actor='') {
    if(!state||!Array.isArray(state.clients)||typeof state.filings!=='object'||!state.filings)throw Error('Invalid workspace data.');
    this.transaction(()=>{
      this.checkRevision(expected);
      const ids=new Set(), tins=new Set();
      for(const c of state.clients){
        if(!Number.isSafeInteger(c.id)||c.id<=0||ids.has(c.id))throw Error('Invalid or duplicate client ID.');ids.add(c.id);
        required(c.name,'Client name');
        if(!/^\d{3}-\d{3}-\d{3}-\d{3}$/.test(c.tin)||tins.has(c.tin))throw Error('TIN must be unique and use 000-000-000-000.');tins.add(c.tin);
        const clientEmail=String(c.email||'').trim().toLowerCase();
        if(clientEmail.length>254||clientEmail&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clientEmail))throw Error('Enter a valid client email address.');
        if(!date(c.start))throw Error('Invalid filing start date.');
        if(!['Active','Inactive','Closed','For closure','Pulled out'].includes(c.status))throw Error('Invalid client status.');
        if(c.status==='Pulled out'&&(!date(c.pulledOutAt)||c.pulledOutAt<c.start))throw Error('Pullout date must be on or after the start of filing.');
        const serviceHistory=c.serviceHistory|| (c.status==='Pulled out'?[{end:c.pulledOutAt,restart:null}]:[]);
        if(!Array.isArray(serviceHistory)||serviceHistory.length>100)throw Error('Invalid service history.');
        for(let i=0;i<serviceHistory.length;i++){
          const interval=serviceHistory[i];
          if(!interval||!date(interval.end)||interval.end<c.start||interval.restart!==null&&(!date(interval.restart)||interval.restart<interval.end))throw Error('Invalid pullout or restart date.');
          if(i&&(!serviceHistory[i-1].restart||interval.end<serviceHistory[i-1].restart))throw Error('Service periods must be chronological.');
          if(i<serviceHistory.length-1&&!interval.restart)throw Error('Only the current pullout may remain open.');
        }
        if(c.status==='Pulled out'&&(!serviceHistory.length||serviceHistory.at(-1).end!==c.pulledOutAt||serviceHistory.at(-1).restart!==null))throw Error('Current pullout does not match service history.');
        if(c.status!=='Pulled out'&&serviceHistory.at(-1)?.restart===null)throw Error('Reactivate the client before clearing the pullout date.');
        if(c.customFields!==undefined&&(!c.customFields||typeof c.customFields!=='object'||Array.isArray(c.customFields)||Object.keys(c.customFields).length>30||Object.entries(c.customFields).some(([key,value])=>key.length>80||typeof value!=='string'||value.length>1000)))throw Error('Invalid custom client fields.');
        required(c.type,'Business type');
        this.db.prepare('INSERT INTO clients(id,name,tin,email,business_type,tax_type,status,start_of_filing,remarks,pulled_out_at,service_history_json,custom_fields_json) VALUES(?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET name=excluded.name,tin=excluded.tin,email=excluded.email,business_type=excluded.business_type,tax_type=excluded.tax_type,status=excluded.status,start_of_filing=excluded.start_of_filing,remarks=excluded.remarks,pulled_out_at=excluded.pulled_out_at,service_history_json=excluded.service_history_json,custom_fields_json=excluded.custom_fields_json').run(c.id,c.name.trim(),c.tin,clientEmail,c.type,c.tax,c.status,c.start,c.remarks||'',c.status==='Pulled out'?c.pulledOutAt:null,JSON.stringify(serviceHistory),JSON.stringify(c.customFields||{}));
        if(!Array.isArray(c.forms))throw Error('Invalid required forms.');
        this.db.prepare('DELETE FROM client_forms WHERE client_id=?').run(c.id);
        for(const code of new Set(c.forms)){const f=this.db.prepare('SELECT id FROM forms WHERE code=?').get(code);if(!f)throw Error(`Unknown required form: ${code}`);this.db.prepare('INSERT INTO client_forms VALUES(?,?)').run(c.id,f.id);}
        if(c.yearProfiles!==undefined&&(!c.yearProfiles||typeof c.yearProfiles!=='object'||Array.isArray(c.yearProfiles)))throw Error('Invalid yearly profiles.');
        for(const [y,profile] of Object.entries(c.yearProfiles||{})){
          if(!/^\d{4}$/.test(y)||Number(y)<1000||Number(y)>9998||!profile||!Array.isArray(profile.forms))throw Error('Invalid yearly requirements.');
          if(!['VAT','NVAT'].includes(profile.tax))throw Error('Invalid yearly tax type.');
          required(profile.type,'Yearly business type');
          const clean={type:profile.type,tax:profile.tax,forms:[...new Set(profile.forms)],periods:{}};
          const existingProfileRow=this.db.prepare('SELECT profile_json FROM client_year_profiles WHERE client_id=? AND tax_year=?').get(c.id,Number(y));
          const existingProfile=existingProfileRow?JSON.parse(existingProfileRow.profile_json):null;
          if(profile.inheritedFrom!==undefined){
            if(!Number.isInteger(profile.inheritedFrom)||profile.inheritedFrom>=Number(y)||profile.inheritedFrom<1000)throw Error('Invalid source year.');
            clean.inheritedFrom=profile.inheritedFrom;
          }
          if(profile.reviewReason){required(profile.reviewReason,'Review reason');clean.reviewReason=profile.reviewReason;}
          for(const code of clean.forms){
            const f=this.db.prepare('SELECT schedule_json FROM forms WHERE code=?').get(code);
            if(!f)throw Error(`Unknown required form: ${code}`);
            if(profile.periods?.[code]){
              const periods=profile.periods[code],schedule=JSON.parse(f.schedule_json);
              if(!Array.isArray(periods)||!periods.length||periods.some(p=>!schedule.periods.includes(p)))throw Error('Invalid yearly periods.');
              clean.periods[code]=[...new Set(periods)];
            }
          }
          for(const field of ['calendar','income','percentage','compensation','expanded']){
            if(profile[field]!==undefined){if(typeof profile[field]!=='string'||profile[field].length>100)throw Error('Invalid registration choice.');clean[field]=profile[field];}
          }
          const reviewStatus=profile.allocationReviewStatus||'needs-review';
          if(!['needs-review','reviewed'].includes(reviewStatus))throw Error('Invalid allocation review status.');
          clean.allocationReviewStatus=reviewStatus;
          if(reviewStatus==='reviewed'){
            const reviewer=required(profile.allocationReviewedBy,'Allocation reviewer'),reviewedAt=required(profile.allocationReviewedAt,'Allocation review date'),reference=required(profile.allocationRegistrationReference,'Registration or COR reference');
            if(reviewer.length>100||reviewedAt.length>40||Number.isNaN(Date.parse(reviewedAt)))throw Error('Invalid allocation review details.');
            if(reference.length>200)throw Error('Registration reference must be 200 characters or fewer.');
            const notes=String(profile.allocationReviewNotes||'').trim();if(notes.length>1000)throw Error('Allocation review notes must be 1000 characters or fewer.');
            const issues=profile.allocationReviewIssues||[];
            if(!Array.isArray(issues)||issues.length>20||issues.some(item=>!item||typeof item.code!=='string'||typeof item.message!=='string'||item.code.length>80||item.message.length>500||!['review','blocked'].includes(item.severity)))throw Error('Invalid allocation review issues.');
            if(issues.length&&notes.length<10)throw Error('Add review notes explaining how the special cases were verified.');
            const fingerprint=allocation.reviewFingerprint(clean);
            if(profile.allocationReviewFingerprint!==fingerprint)throw Error('Registration or assigned forms changed. Confirm the allocation review again.');
            const reviewChanged=!existingProfile||existingProfile.allocationReviewedAt!==reviewedAt||existingProfile.allocationReviewFingerprint!==fingerprint;
            if(reviewChanged&&actor){const account=this.db.prepare('SELECT username,role FROM users WHERE LOWER(username)=LOWER(?)').get(actor);if(account?.role!=='Admin')throw Error('Administrator access is required to confirm an allocation review.');if(reviewer.toLowerCase()!==account.username.toLowerCase())throw Error('The signed-in administrator must confirm this allocation review.');}
            Object.assign(clean,{allocationReviewedBy:reviewer,allocationReviewedAt:reviewedAt,allocationRegistrationReference:reference,allocationReviewNotes:notes,allocationReviewIssues:issues,allocationReviewFingerprint:fingerprint});
          }
          const recorded=this.db.prepare('SELECT f.code,d.period FROM filings fi JOIN forms f ON f.id=fi.form_id JOIN deadlines d ON d.id=fi.deadline_id WHERE fi.client_id=? AND d.tax_year=?').all(c.id,Number(y));
          for(const [key] of Object.entries(state.filings)){const [cid,fy,code,period]=key.split(':');if(Number(cid)===c.id&&fy===y)recorded.push({code,period});}
          for(const record of recorded){
            if(!clean.forms.includes(record.code))throw Error(`Keep ${record.code} in ${y}: it has recorded filings.`);
            if(clean.periods[record.code]&&!clean.periods[record.code].includes(record.period))throw Error(`Keep filed period ${record.period} for ${record.code} in ${y}.`);
          }
          this.db.prepare('INSERT INTO client_year_profiles VALUES(?,?,?) ON CONFLICT(client_id,tax_year) DO UPDATE SET profile_json=excluded.profile_json').run(c.id,Number(y),JSON.stringify(clean));
          if(clean.allocationReviewStatus==='reviewed'&&(!existingProfile||existingProfile.allocationReviewedAt!==clean.allocationReviewedAt||existingProfile.allocationReviewFingerprint!==clean.allocationReviewFingerprint)){
            this.db.prepare('INSERT INTO allocation_review_history(client_id,tax_year,status,reviewer,reviewed_at,registration_reference,notes,issues_json,forms_json,profile_json) VALUES(?,?,?,?,?,?,?,?,?,?)').run(c.id,Number(y),'reviewed',clean.allocationReviewedBy,clean.allocationReviewedAt,clean.allocationRegistrationReference,clean.allocationReviewNotes,JSON.stringify(clean.allocationReviewIssues),JSON.stringify(clean.forms),JSON.stringify(clean));
            if(actor){const role=this.db.prepare('SELECT role FROM users WHERE LOWER(username)=LOWER(?)').get(actor)?.role||'Staff';this.db.prepare("INSERT INTO audit_log(username,role,action,entity_type,entity_id,summary_json) VALUES(?,?,'allocation:review','allocation',?,?)").run(actor,role,`${c.id}:${y}`,JSON.stringify({clientId:c.id,taxYear:Number(y),forms:clean.forms,registrationReference:clean.allocationRegistrationReference,issueCodes:clean.allocationReviewIssues.map(item=>item.code)}));}
          }
        }
      }
      for(const [key,v] of Object.entries(state.filings)){
        const parts=key.split(':');if(parts.length!==4)throw Error('Invalid filing key.');
        const [cid,y,code,p]=parts;
        const filingYear=Number(y);
        if(!Number.isInteger(filingYear)||filingYear<1000||filingYear>9998)throw Error('Invalid tax year.');
        let d=this.db.prepare('SELECT d.id,d.form_id FROM deadlines d JOIN forms f ON f.id=d.form_id WHERE f.code=? AND d.tax_year=? AND d.period=?').get(code,filingYear,p);
        if(!d){
          const form=this.db.prepare('SELECT id,schedule_json FROM forms WHERE code=?').get(code);
          const schedule=form&&JSON.parse(form.schedule_json);
          if(!schedule?.periods.includes(p))throw Error(`Invalid filing record: ${key}`);
          const due=scheduleDate(schedule,p,filingYear);
          if(!date(due))throw Error('Invalid deadline date.');
          const inserted=this.db.prepare('INSERT INTO deadlines(form_id,tax_year,period,due_date) VALUES(?,?,?,?)').run(form.id,filingYear,p,due);
          d={id:inserted.lastInsertRowid,form_id:form.id};
        }
        if(!d||!ids.has(Number(cid))||!date(v.date))throw Error(`Invalid filing record: ${key}`);
        this.db.prepare("INSERT INTO filings(client_id,form_id,deadline_id,filing_date,reference_number,remarks,status) VALUES(?,?,?,?,?,?,'Complete') ON CONFLICT(client_id,deadline_id) DO UPDATE SET filing_date=excluded.filing_date,reference_number=excluded.reference_number,remarks=excluded.remarks,status='Complete'").run(Number(cid),d.form_id,d.id,v.date,v.reference||'',v.remarks||'');
      }
      this.bumpRevision();
    });
    return this.revision();
  }
  getUsers(){
    return this.db.prepare('SELECT id, username, company_name, role, is_active, profile_photo, created_at, updated_at FROM users ORDER BY id ASC').all();
  }
  getCompanyName(){
    return this.getCompanyProfile().name;
  }
  getCompanyProfile(){
    const name=this.db.prepare("SELECT value FROM workspace_meta WHERE key='company_name'").get()?.value
      ||this.db.prepare('SELECT company_name FROM users ORDER BY id LIMIT 1').get()?.company_name
      ||'TaxGuard';
    const logo=this.db.prepare("SELECT value FROM workspace_meta WHERE key='company_logo'").get()?.value||'';
    const description=this.db.prepare("SELECT value FROM workspace_meta WHERE key='company_description'").get()?.value||'';
    return {name,logo,description};
  }
  authStatus(){
    const users=this.db.prepare('SELECT COUNT(*) n FROM users').get()?.n||0;
    const legacy=this.db.prepare('SELECT COUNT(*) n FROM company_login').get()?.n||0;
    return {needsSetup:users===0&&legacy===0,company:this.getCompanyName()};
  }
  createSession(username,scope){
    if(!['electron','browser'].includes(scope))throw Error('Invalid session scope.');
    const user=this.db.prepare('SELECT username,is_active FROM users WHERE LOWER(username)=LOWER(?)').get(String(username||''))
      ||this.db.prepare('SELECT username,is_active FROM company_login WHERE LOWER(username)=LOWER(?)').get(String(username||''));
    if(!user||user.is_active!==1)throw Error('Cannot create a session for this account.');
    const token=crypto.randomBytes(32).toString('base64url'),now=Date.now(),tokenHash=crypto.createHash('sha256').update(token).digest('hex');
    this.db.prepare('DELETE FROM auth_sessions WHERE expires_at<=?').run(now);
    this.db.prepare('INSERT INTO auth_sessions(token_hash,username,scope,expires_at,last_seen) VALUES(?,?,?,?,?)').run(tokenHash,user.username,scope,now+SESSION_IDLE_MS,now);
    return token;
  }
  requireSession(token,scope,now=Date.now()){
    if(typeof token!=='string'||!/^[A-Za-z0-9_-]{43}$/.test(token)||!['electron','browser'].includes(scope))throw Error('Authentication required.');
    const tokenHash=crypto.createHash('sha256').update(token).digest('hex'),session=this.db.prepare('SELECT * FROM auth_sessions WHERE token_hash=? AND scope=?').get(tokenHash,scope);
    if(!session||session.expires_at<=now){if(session)this.db.prepare('DELETE FROM auth_sessions WHERE token_hash=?').run(tokenHash);throw Error('Session expired. Sign in again.');}
    const active=this.db.prepare('SELECT is_active,role FROM users WHERE LOWER(username)=LOWER(?)').get(session.username)
      ||(()=>{const legacy=this.db.prepare('SELECT is_active FROM company_login WHERE LOWER(username)=LOWER(?)').get(session.username);return legacy?{...legacy,role:'Admin'}:null})();
    if(!active||active.is_active!==1){this.db.prepare('DELETE FROM auth_sessions WHERE token_hash=?').run(tokenHash);throw Error('Authentication required.');}
    this.db.prepare('UPDATE auth_sessions SET last_seen=?,expires_at=? WHERE token_hash=?').run(now,now+SESSION_IDLE_MS,tokenHash);
    return {username:session.username,scope:session.scope,role:active.role||'Staff'};
  }
  authorizeSession(token,scope,action,now=Date.now()){
    const session=this.requireSession(token,scope,now);
    if(ADMIN_ACTIONS.has(action)&&session.role!=='Admin')throw Error('Administrator access is required for this action.');
    return session;
  }
  auditSnapshot(action){return action==='save'?this.load():action==='forms'?this.load().forms:null;}
  isAuditedAction(action){return AUDITED_ACTIONS.has(action);}
  recordAudit(session,action,data,before=null){
    if(!AUDITED_ACTIONS.has(action)||!session?.username)return false;
    let entityType=action.split(':')[0],entityId='',summary={};
    if(action==='save'){
      const previousClients=new Map((before?.clients||[]).map(c=>[c.id,JSON.stringify(c)])),nextClients=new Map((data?.clients||[]).map(c=>[c.id,JSON.stringify(c)]));
      const previousFilings=before?.filings||{},nextFilings=data?.filings||{};
      summary={clientsAdded:[...nextClients].filter(([id])=>!previousClients.has(id)).map(([id])=>id),clientsChanged:[...nextClients].filter(([id,value])=>previousClients.has(id)&&previousClients.get(id)!==value).map(([id])=>id),clientsRemoved:[...previousClients].filter(([id])=>!nextClients.has(id)).map(([id])=>id),filingsChanged:[...new Set([...Object.keys(previousFilings),...Object.keys(nextFilings)])].filter(key=>JSON.stringify(previousFilings[key])!==JSON.stringify(nextFilings[key]))};
      entityType='workspace';
    }else if(action==='forms'){summary={formCodes:(data||[]).map(form=>form.id)};entityType='form';}
    else if(action.startsWith('users:')){entityType='user';entityId=String(data?.id||data?.username||'');summary={username:data?.username,role:data?.role,is_active:data?.is_active};}
    else if(action.startsWith('documents:')){entityType='document';entityId=String(data?.id||data?.clientId||'');summary={clientId:data?.clientId,filename:data?.filename,filingKey:data?.filingKey||''};}
    else if(action.startsWith('tasks:')){entityType='task';entityId=String(data?.obligationKey||'');summary={assignedUserId:data?.assignedUserId,priority:data?.priority,internalDueDate:data?.internalDueDate};}
    else if(action==='filings:reopen'){entityType='filing';entityId=String(data?.obligationKey||'');summary={reason:String(data?.reason||'').slice(0,1000)};}
    else if(action==='regulatory:verify'){entityType='regulatory-verification';entityId=`${data?.formCode||''}:${data?.taxYear||''}`;summary={formCode:data?.formCode,taxYear:data?.taxYear,sourceReference:data?.sourceReference,sourceUrl:data?.sourceUrl};}
    else if(action.startsWith('email:')){entityType='email';summary={enabled:data?.enabled,recipientsChanged:data?.recipients!==undefined,templateChanged:data?.subjectTemplate!==undefined||data?.bodyTemplate!==undefined};}
    else if(action.startsWith('company:')){entityType='company';summary={name:data?.name,descriptionChanged:data?.description!==undefined,logoChanged:data?.logo!==undefined};}
    else if(action.startsWith('calendar:')){entityType='calendar';entityId=String(data?.id||'');summary={type:data?.rule_type,date:data?.rule_date,form:data?.form_code,period:data?.period};}
    else if(action.startsWith('clients:fields')){entityType='client-field';summary={fields:data?.fields,oldName:data?.oldName,newName:data?.newName};}
    else if(action.includes('import')){entityType='import';summary={sections:data?.sections||[],source:action};}
    this.db.prepare('INSERT INTO audit_log(username,role,action,entity_type,entity_id,summary_json) VALUES(?,?,?,?,?,?)').run(session.username,session.role||'Staff',action,entityType,entityId,JSON.stringify(summary));
    return true;
  }
  getAuditLogs(filters={}){
    const clauses=[],params=[];
    if(filters.username){clauses.push('LOWER(username) LIKE LOWER(?)');params.push(`%${String(filters.username).slice(0,100)}%`);}
    if(filters.action){clauses.push('action=?');params.push(String(filters.action).slice(0,100));}
    if(filters.from){clauses.push('occurred_at>=?');params.push(String(filters.from).slice(0,10)+' 00:00:00');}
    if(filters.to){clauses.push('occurred_at<=?');params.push(String(filters.to).slice(0,10)+' 23:59:59');}
    const rows=this.db.prepare(`SELECT id,occurred_at,username,role,action,entity_type,entity_id,summary_json FROM audit_log ${clauses.length?'WHERE '+clauses.join(' AND '):''} ORDER BY id DESC LIMIT 500`).all(...params);
    return rows.map(row=>({...row,summary:JSON.parse(row.summary_json),summary_json:undefined}));
  }
  revokeSession(token,scope){
    if(typeof token!=='string')return false;
    const tokenHash=crypto.createHash('sha256').update(token).digest('hex');
    return !!this.db.prepare('DELETE FROM auth_sessions WHERE token_hash=? AND scope=?').run(tokenHash,scope).changes;
  }
  revokeSessions(scope){
    if(!['electron','browser'].includes(scope))throw Error('Invalid session scope.');
    return this.db.prepare('DELETE FROM auth_sessions WHERE scope=?').run(scope).changes;
  }
  setupAdministrator(data){
    if(!this.authStatus().needsSetup)throw Error('Administrator setup has already been completed.');
    if(!data||typeof data!=='object')throw Error('Invalid administrator setup.');
    const company=required(data.company_name,'Company name'),username=required(data.username,'Username');
    required(data.password,'Password');const password=String(data.password);
    if(company.length>120)throw Error('Company name must be 120 characters or fewer.');
    if(username.length>100||!/^[a-zA-Z0-9._ -]+$/.test(username))throw Error('Username must be 100 characters or fewer and contain only letters, numbers, spaces, dots, dashes, or underscores.');
    if(password.length<8)throw Error('Password must be at least 8 characters.');
    this.transaction(()=>{
      if(!this.authStatus().needsSetup)throw Error('Administrator setup has already been completed.');
      const hash=hashPassword(password);
      this.db.prepare('INSERT INTO company_login(id,company_name,username,password_hash,is_active) VALUES(1,?,?,?,1)').run(company,username,hash);
      this.db.prepare("INSERT INTO users(username,company_name,role,password_hash,is_active) VALUES(?,?,\'Admin\',?,1)").run(username,company,hash);
      this.db.prepare("INSERT INTO workspace_meta(key,value) VALUES('company_name',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").run(company);
    });
    return {created:true,username,company};
  }
  getClientFields(){
    return JSON.parse(this.db.prepare("SELECT value FROM workspace_meta WHERE key='client_fields'").get()?.value||'[]');
  }
  saveClientFields(fields){
    if(!Array.isArray(fields)||fields.length>10||fields.some(field=>typeof field!=='string'||!field.trim()||field.trim().length>50))throw Error('Use up to 10 client fields with names under 50 characters.');
    const clean=fields.map(field=>field.trim());
    if(new Set(clean.map(field=>field.toLowerCase())).size!==clean.length)throw Error('Client field names must be unique.');
    this.db.prepare("INSERT INTO workspace_meta(key,value) VALUES('client_fields',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").run(JSON.stringify(clean));
    return clean;
  }
  renameClientField(oldName,newName,expectedRevision){
    const next=String(newName||'').trim();
    if(!next||next.length>50)throw Error('Field name must be 1 to 50 characters.');
    this.transaction(()=>{
      this.checkRevision(expectedRevision);
      const fields=this.getClientFields();
      const index=fields.indexOf(oldName);
      if(index<0)throw Error('Client field no longer exists.');
      if(fields.some((field,i)=>i!==index&&field.toLowerCase()===next.toLowerCase()))throw Error('Client field names must be unique.');
      for(const row of this.db.prepare('SELECT id,custom_fields_json FROM clients').all()){
        const values=JSON.parse(row.custom_fields_json||'{}');
        if(!Object.hasOwn(values,oldName))continue;
        if(next!==oldName&&Object.hasOwn(values,next)&&values[next])throw Error(`Client ${row.id} already has a value under the new field name.`);
        values[next]=values[oldName];
        if(next!==oldName)delete values[oldName];
        this.db.prepare('UPDATE clients SET custom_fields_json=? WHERE id=?').run(JSON.stringify(values),row.id);
      }
      fields[index]=next;
      this.saveClientFields(fields);
      this.bumpRevision();
    });
    return {fields:this.getClientFields(),revision:this.revision()};
  }
  saveCompanyName(value){
    return this.saveCompanyProfile({...this.getCompanyProfile(),name:value}).name;
  }
  saveCompanyProfile(profile){
    if(!profile||typeof profile!=='object')throw Error('Invalid company profile.');
    const company=required(profile.name,'Company name');
    if(company.length>120)throw Error('Company name must be 120 characters or fewer.');
    const logo=validatedDataImage(profile.logo||'', ['image/png','image/jpeg','image/webp','image/gif','image/bmp','image/x-icon','image/vnd.microsoft.icon'],'Company logo',5*1024*1024);
    if(profile.description!==undefined&&typeof profile.description!=='string')throw Error('Company description must be text.');
    const description=profile.description===undefined?this.getCompanyProfile().description:profile.description.trim();
    if(description.length>500)throw Error('Company description must be 500 characters or fewer.');
    this.transaction(()=>{
      this.db.prepare("INSERT INTO workspace_meta(key,value) VALUES('company_name',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").run(company);
      this.db.prepare("INSERT INTO workspace_meta(key,value) VALUES('company_logo',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").run(logo);
      this.db.prepare("INSERT INTO workspace_meta(key,value) VALUES('company_description',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").run(description);
      this.db.prepare('UPDATE users SET company_name=?, updated_at=CURRENT_TIMESTAMP').run(company);
      this.db.prepare('UPDATE company_login SET company_name=?, updated_at=CURRENT_TIMESTAMP WHERE id=1').run(company);
    });
    return {name:company,logo,description};
  }
  saveUser(user){
    if(!user||typeof user!=='object')throw Error('Invalid user payload.');
    required(user.username,'Username');
    const u=user.username.trim();
    if(!/^[a-zA-Z0-9._ -]+$/.test(u))throw Error('Username must contain only letters, numbers, spaces, dots, dashes, or underscores.');
    const company=(user.company_name||'TaxGuard').trim();
    const validRoles=['Admin','Staff','Tax Associate','Auditor'];
    if(user.role!==undefined&&!validRoles.includes(user.role))throw Error('Invalid user role.');
    const role=user.role||'Staff';
    const active=user.is_active!==undefined?(user.is_active?1:0):1;
    const photo=user.profile_photo;
    const validatedPhoto=photo===undefined?undefined:validatedDataImage(photo,['image/png','image/jpeg','image/webp'],'Profile picture',2*1024*1024);

    if(user.id){
      const id=Number(user.id);
      if(!Number.isSafeInteger(id)||id<=0)throw Error('Invalid user ID.');
      const existing=this.db.prepare('SELECT * FROM users WHERE id=?').get(id);
      if(!existing)throw Error('User account not found.');
      if(existing.role==='Admin'&&existing.is_active===1&&(role!=='Admin'||active===0)){
        const otherAdmins=this.db.prepare("SELECT COUNT(*) n FROM users WHERE role='Admin' AND is_active=1 AND id!=?").get(id)?.n;
        if(!otherAdmins)throw Error('Cannot remove or deactivate the only active administrator.');
      }
      if(active===0){
        const otherActive=this.db.prepare('SELECT COUNT(*) n FROM users WHERE is_active=1 AND id!=?').get(id)?.n;
        if(!otherActive)throw Error('Cannot deactivate the only active user account.');
      }
      if(user.password&&user.password.trim()){
        if(user.password.trim().length<8)throw Error('Password must be at least 8 characters.');
        this.db.prepare("UPDATE users SET company_name=?, role=?, is_active=?, password_hash=?, updated_at=CURRENT_TIMESTAMP WHERE id=?")
          .run(company,role,active,hashPassword(user.password.trim()),id);
      }else{
        this.db.prepare("UPDATE users SET company_name=?, role=?, is_active=?, updated_at=CURRENT_TIMESTAMP WHERE id=?")
          .run(company,role,active,id);
      }
      if(validatedPhoto!==undefined)this.db.prepare('UPDATE users SET profile_photo=? WHERE id=?').run(validatedPhoto,id);
      try{
        if(existing.username.toLowerCase()==='admin'||id===1){
          const sql="UPDATE company_login SET company_name=?, is_active=?"+(user.password?.trim()?", password_hash=?":"")+" WHERE id=1";
          const args=user.password?.trim()?[company,active,hashPassword(user.password.trim())]:[company,active];
          this.db.prepare(sql).run(...args);
        }
      }catch(e){}
    }else{
      const duplicate=this.db.prepare('SELECT id FROM users WHERE LOWER(username)=LOWER(?)').get(u);
      if(duplicate)throw Error('Username already exists.');
      required(user.password,'Password');
      if(user.password.trim().length<8)throw Error('Password must be at least 8 characters.');
      this.db.prepare("INSERT INTO users(username,company_name,role,password_hash,is_active,profile_photo) VALUES(?,?,?,?,?,?)")
        .run(u,company,role,hashPassword(user.password.trim()),active,validatedPhoto||'');
    }
    return this.getUsers();
  }
  deleteUser(id){
    const numId=Number(id);
    if(!Number.isSafeInteger(numId)||numId<=0)throw Error('Invalid user ID.');
    const target=this.db.prepare('SELECT id,username,role,is_active FROM users WHERE id=?').get(numId);
    if(!target)throw Error('User account not found.');
    if(target.role==='Admin'&&target.is_active===1){
      const otherAdmins=this.db.prepare("SELECT COUNT(*) n FROM users WHERE role='Admin' AND is_active=1 AND id!=?").get(numId)?.n;
      if(!otherAdmins)throw Error('Cannot delete the only active administrator.');
    }
    const totalActive=this.db.prepare('SELECT COUNT(*) n FROM users WHERE is_active=1').get()?.n;
    if(target.is_active===1&&totalActive<=1)throw Error('Cannot delete the only active user account.');
    this.transaction(()=>{
      this.db.prepare('DELETE FROM users WHERE id=?').run(numId);
      const legacy=this.db.prepare('SELECT id,username FROM company_login WHERE LOWER(username)=LOWER(?)').get(target.username);
      if(legacy)this.db.prepare('UPDATE company_login SET is_active=0,updated_at=CURRENT_TIMESTAMP WHERE id=?').run(legacy.id);
    });
    return this.getUsers();
  }
  login(username,password){
    required(username,'Username');
    required(password,'Password');
    const u=username.trim();
    let source='users',user=this.db.prepare('SELECT id,company_name,username,role,password_hash,is_active,profile_photo FROM users WHERE LOWER(username)=LOWER(?)').get(u);
    if(!user){
      const old=this.db.prepare('SELECT id,company_name,username,password_hash,is_active FROM company_login WHERE LOWER(username)=LOWER(?)').get(u);
      if(old){source='company_login';user={...old,role:'Admin'};}
    }
    if(!user||user.is_active!==1)throw Error('Invalid username or password.');
    const verified=verifyPassword(password,user.password_hash);
    if(!verified.valid)throw Error('Invalid username or password.');
    if(verified.needsUpgrade){
      const upgraded=hashPassword(password);
      this.transaction(()=>{
        if(source==='users')this.db.prepare('UPDATE users SET password_hash=?,updated_at=CURRENT_TIMESTAMP WHERE id=? AND password_hash=?').run(upgraded,user.id,user.password_hash);
        else this.db.prepare('UPDATE company_login SET password_hash=?,updated_at=CURRENT_TIMESTAMP WHERE id=? AND password_hash=?').run(upgraded,user.id,user.password_hash);
        this.db.prepare('UPDATE company_login SET password_hash=?,updated_at=CURRENT_TIMESTAMP WHERE LOWER(username)=LOWER(?) AND password_hash=?').run(upgraded,user.username,user.password_hash);
      });
    }
    return {authenticated:true,company:this.getCompanyName(),username:user.username,role:user.role||'Admin',profile_photo:user.profile_photo||''};
  }
  importWorkspace(data){
    if(this.db.prepare('SELECT COUNT(*) n FROM clients').get().n)throw Error('Import is available only before client records have been added.');
    if(data?.format!=='taxguard-export-v1')throw Error('Choose a TaxGuard browser export file.');
    // A failed import must not leave partially imported schedules or clients.
    this.db.exec('SAVEPOINT import_workspace');
    try{this.saveForms(data.forms);this.saveState(data.state);this.db.exec('RELEASE import_workspace');}catch(e){this.db.exec('ROLLBACK TO import_workspace; RELEASE import_workspace');throw e;}
    return this.load();
  }
  importClientsCsv(text){
    return this.importClientsRows(parseCsv(text));
  }
  importClientsRows(rows){
    if(!Array.isArray(rows)||rows.length>50000)throw Error('Invalid client import rows.');
    const snapshot=this.load();
    const knownTins=new Set(snapshot.clients.map(client=>client.tin));
    const formCodes=new Set(snapshot.forms.map(form=>form.id));
    let nextId=Math.max(0,...snapshot.clients.map(client=>client.id))+1,skipped=0;
    const additions=[];
    for(const [index,row] of rows.entries()){
      const tin=row.tin;
      if(knownTins.has(tin)){skipped++;continue;}
      knownTins.add(tin);
      const forms=(row.required_forms||row.forms||'').split(/[;|]/).map(value=>value.trim()).filter(Boolean);
      if(forms.some(code=>!formCodes.has(code)))throw Error(`CSV row ${index+2} contains an unknown form.`);
      additions.push({id:nextId++,name:row.name,tin,email:row.email||'',type:row.business_type||row.type||'',tax:row.tax_type||row.tax||'',status:row.status||'Active',start:row.start_of_filing||row.start||'',remarks:row.remarks||'',forms});
    }
    if(additions.length)this.saveState({clients:[...snapshot.clients,...additions],filings:snapshot.filings},snapshot.revision);
    return {imported:additions.length,skipped,revision:this.revision()};
  }
  getCalendarRules(){
    return this.db.prepare('SELECT id,rule_type,rule_date,label,form_code,tax_year,period,adjusted_due,source_url FROM calendar_rules ORDER BY rule_date,id').all();
  }
  regulatoryScheduleSnapshot(formCode,taxYear){
    const code=required(formCode,'Form code'),year=Number(taxYear);
    if(!Number.isInteger(year)||year<1000||year>9998)throw Error('Choose a valid tax year.');
    const row=this.db.prepare('SELECT code,name,frequency,schedule_json FROM forms WHERE code=?').get(code);
    if(!row)throw Error('Form no longer exists.');
    const form={...JSON.parse(row.schedule_json||'{}'),id:row.code,name:row.name,frequency:row.frequency};
    const rules=this.getCalendarRules(),holidays=new Set(rules.filter(rule=>rule.rule_type==='holiday').map(rule=>rule.rule_date));
    const schedule=form.periods.map(period=>{
      const extension=rules.filter(rule=>rule.rule_type==='extension'&&rule.form_code===code&&rule.tax_year===year&&rule.period===period).at(-1);
      let dueDate=extension?.adjusted_due||scheduleDate(form,period,year);
      if(!form.overrides?.[year]?.[period])for(let attempt=0;attempt<14;attempt++){
        const value=new Date(dueDate+'T00:00:00Z'),day=value.getUTCDay();
        if(day!==0&&day!==6&&!holidays.has(dueDate))break;
        value.setUTCDate(value.getUTCDate()+1);dueDate=value.toISOString().slice(0,10);
      }
      return {period,dueDate};
    });
    const fingerprint=crypto.createHash('sha256').update(JSON.stringify({formCode:code,taxYear:year,schedule})).digest('hex');
    return {formCode:code,formName:row.name,taxYear:year,schedule,fingerprint};
  }
  getRegulatoryVerifications(taxYear){
    const year=Number(taxYear);
    if(!Number.isInteger(year)||year<1000||year>9998)throw Error('Choose a valid tax year.');
    const forms=this.db.prepare('SELECT code FROM forms ORDER BY code').all();
    return forms.map(({code})=>{
      const snapshot=this.regulatoryScheduleSnapshot(code,year);
      const latest=this.db.prepare('SELECT id,form_code AS formCode,tax_year AS taxYear,schedule_fingerprint AS scheduleFingerprint,source_url AS sourceUrl,source_reference AS sourceReference,notes,verified_by AS verifiedBy,verified_at AS verifiedAt FROM regulatory_verifications WHERE form_code=? AND tax_year=? ORDER BY id DESC LIMIT 1').get(code,year);
      return {...snapshot,status:latest?(latest.scheduleFingerprint===snapshot.fingerprint?'verified':'stale'):'unverified',verification:latest||null};
    });
  }
  getRegulatoryVerificationHistory(formCode,taxYear){
    const code=required(formCode,'Form code'),year=Number(taxYear);
    if(!Number.isInteger(year)||year<1000||year>9998)throw Error('Choose a valid tax year.');
    return this.db.prepare('SELECT id,form_code AS formCode,tax_year AS taxYear,schedule_fingerprint AS scheduleFingerprint,source_url AS sourceUrl,source_reference AS sourceReference,notes,verified_by AS verifiedBy,verified_at AS verifiedAt FROM regulatory_verifications WHERE form_code=? AND tax_year=? ORDER BY id DESC').all(code,year);
  }
  verifyRegulatorySchedule(data,expected,actor){
    if(!data||typeof data!=='object')throw Error('Invalid verification record.');
    const snapshot=this.regulatoryScheduleSnapshot(data.formCode,data.taxYear),sourceReference=required(data.sourceReference,'Official reference'),notes=String(data.notes||'').trim();
    if(sourceReference.length>300||notes.length>1000)throw Error('Verification details are too long.');
    let source;
    try{source=new URL(String(data.sourceUrl||'').trim());}catch{throw Error('Enter the official BIR HTTPS source link.');}
    if(source.protocol!=='https:'||!(source.hostname==='bir.gov.ph'||source.hostname.endsWith('.bir.gov.ph')))throw Error('Verification requires an official bir.gov.ph HTTPS source link.');
    const reviewer=required(actor,'Reviewer');
    this.transaction(()=>{
      this.checkRevision(expected);
      this.db.prepare('INSERT INTO regulatory_verifications(form_code,tax_year,schedule_fingerprint,source_url,source_reference,notes,verified_by) VALUES(?,?,?,?,?,?,?)').run(snapshot.formCode,snapshot.taxYear,snapshot.fingerprint,source.href,sourceReference,notes,reviewer);
      this.bumpRevision();
    });
    return {revision:this.revision(),status:this.getRegulatoryVerifications(snapshot.taxYear).find(item=>item.formCode===snapshot.formCode),history:this.getRegulatoryVerificationHistory(snapshot.formCode,snapshot.taxYear)};
  }
  saveCalendarRule(rule){
    if(!rule||!['holiday','extension'].includes(rule.rule_type))throw Error('Choose a calendar rule type.');
    const ruleDate=required(rule.rule_date,'Rule date');
    if(!date(ruleDate))throw Error('Invalid calendar date.');
    const label=String(rule.label||'').trim(),source=String(rule.source_url||'').trim();
    if(label.length>200||source.length>500||(source&&!/^https:\/\//i.test(source)))throw Error('Use a short label and an HTTPS source link.');
    const code=String(rule.form_code||'').trim(),period=String(rule.period||'').trim(),taxYear=Number(rule.tax_year||0),adjusted=String(rule.adjusted_due||'');
    if(rule.rule_type==='extension'){
      const form=this.db.prepare('SELECT schedule_json FROM forms WHERE code=?').get(code);
      if(!form||!JSON.parse(form.schedule_json).periods.includes(period)||!Number.isInteger(taxYear)||taxYear<1000||taxYear>9998||!date(adjusted)||adjusted<ruleDate)throw Error('Choose a valid form, period, year, and extended due date.');
      if(!source)throw Error('A circular or announcement source link is required for an extension.');
    }
    this.db.prepare('INSERT INTO calendar_rules(rule_type,rule_date,label,form_code,tax_year,period,adjusted_due,source_url) VALUES(?,?,?,?,?,?,?,?)').run(rule.rule_type,ruleDate,label,rule.rule_type==='extension'?code:'',rule.rule_type==='extension'?taxYear:0,rule.rule_type==='extension'?period:'',rule.rule_type==='extension'?adjusted:'',source);
    return this.getCalendarRules();
  }
  deleteCalendarRule(id){
    const num=Number(id);if(!Number.isSafeInteger(num)||num<=0)throw Error('Invalid calendar rule ID.');
    this.db.prepare('DELETE FROM calendar_rules WHERE id=?').run(num);
    return this.getCalendarRules();
  }
  backupTo(target){
    if(typeof target!=='string'||!target)throw Error('Choose a backup file.');
    const temporary=target+'.partial-'+process.pid;
    try{
      this.db.exec("VACUUM INTO '"+temporary.replace(/'/g,"''")+"'");
      fs.copyFileSync(temporary,target);
      return target;
    }finally{try{fs.unlinkSync(temporary)}catch{}}
  }
  static validateBackup(filename,options={}){
    let candidate;
    try{
      candidate=new DatabaseSync(filename,{readOnly:true});
      if(candidate.prepare('PRAGMA integrity_check').get().integrity_check!=='ok')throw Error('Backup failed SQLite integrity check.');
      const version=Number(candidate.prepare('PRAGMA user_version').get().user_version||0);
      if(version>CURRENT_SCHEMA_VERSION)throw Error(`Backup uses unsupported schema version ${version}. This release supports up to version ${CURRENT_SCHEMA_VERSION}.`);
      if(!options.allowUnversioned)for(const name of ['clients','forms','filings','users','workspace_meta']){
        if(!candidate.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name=?").get(name))throw Error('Backup is missing '+name+'.');
      }
    }catch(error){throw Error(error.message.startsWith('Backup')?error.message:`Backup could not be opened safely: ${error.message}`);}
    finally{try{candidate?.close()}catch{}}
    return true;
  }
  listClientDocuments(clientId){
    const id=Number(clientId);
    if(!Number.isSafeInteger(id)||id<=0)throw Error('Invalid client ID.');
    return this.db.prepare('SELECT id,client_id,filing_key,filename,mime_type,created_at FROM client_documents WHERE client_id=? ORDER BY created_at DESC,id DESC').all(id);
  }
  listArchiveDocuments(){
    return this.db.prepare('SELECT d.id,d.client_id,d.filing_key,d.filename,d.mime_type,d.created_at,c.name AS client_name,c.tin AS client_tin FROM client_documents d JOIN clients c ON c.id=d.client_id ORDER BY d.created_at DESC,d.id DESC').all();
  }
  saveClientDocument(data){
    const clientId=Number(data?.clientId),filename=required(data?.filename,'Document filename');
    if(!Number.isSafeInteger(clientId)||clientId<=0||!this.db.prepare('SELECT id FROM clients WHERE id=?').get(clientId))throw Error('Client not found.');
    if(filename.length>200||/[\\/\x00-\x1f]/.test(filename))throw Error('Invalid document filename.');
    const mime=String(data?.mime||'');
    if(!['application/pdf','image/png','image/jpeg','image/webp'].includes(mime))throw Error('Choose a PDF, PNG, JPEG, or WebP file.');
    const content=String(data?.base64||''),contentBuffer=Buffer.from(content,'base64');
    if(!/^[A-Za-z0-9+/]+={0,2}$/.test(content)||content.length>7*1024*1024||contentBuffer.length>5*1024*1024)throw Error('Document must be 5 MB or less.');
    if(!fileSignatureMatches(contentBuffer,mime))throw Error('Document content does not match the selected file type.');
    const filingKey=String(data?.filingKey||'');
    if(filingKey&&(!filingKey.startsWith(clientId+':')||!/^\d+:\d{4}:[A-Za-z0-9() ._-]+:[A-Za-z0-9 _-]+$/.test(filingKey)))throw Error('Invalid filing association.');
    this.db.prepare('INSERT INTO client_documents(client_id,filing_key,filename,mime_type,content_base64) VALUES(?,?,?,?,?)').run(clientId,filingKey,filename,mime,content);
    return this.listClientDocuments(clientId);
  }
  getClientDocument(id){
    const value=this.db.prepare('SELECT id,client_id,filing_key,filename,mime_type,content_base64,created_at FROM client_documents WHERE id=?').get(Number(id));
    if(!value)throw Error('Document not found.');
    return value;
  }
  deleteClientDocument(id){
    const value=this.getClientDocument(id);
    this.db.prepare('DELETE FROM client_documents WHERE id=?').run(value.id);
    return this.listClientDocuments(value.client_id);
  }
  close(){this.db.close()}
}
module.exports={Store,scheduleDate,CURRENT_SCHEMA_VERSION,safeErrorMessage,fileSignatureMatches};
