PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS company_login (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  company_name TEXT NOT NULL,
  username TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0,1)),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT NOT NULL UNIQUE COLLATE NOCASE,
  company_name TEXT NOT NULL DEFAULT 'EOO Tax & Accounting',
  role TEXT NOT NULL DEFAULT 'Staff' CHECK (role IN ('Admin','Staff','Tax Associate','Auditor')),
  password_hash TEXT NOT NULL,
  is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0,1)),
  profile_photo TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS clients (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  tin TEXT NOT NULL UNIQUE,
  email TEXT NOT NULL DEFAULT '',
  business_type TEXT NOT NULL,
  tax_type TEXT NOT NULL CHECK (tax_type IN ('VAT','NVAT')),
  status TEXT NOT NULL DEFAULT 'Active',
  pulled_out_at TEXT,
  service_history_json TEXT NOT NULL DEFAULT '[]',
  custom_fields_json TEXT NOT NULL DEFAULT '{}',
  start_of_filing TEXT NOT NULL,
  remarks TEXT DEFAULT '',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS forms (
  id INTEGER PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  description TEXT DEFAULT '',
  frequency TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS client_forms (
  client_id INTEGER NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
  form_id INTEGER NOT NULL REFERENCES forms(id) ON DELETE RESTRICT,
  PRIMARY KEY (client_id, form_id)
);

CREATE TABLE IF NOT EXISTS deadlines (
  id INTEGER PRIMARY KEY,
  form_id INTEGER NOT NULL REFERENCES forms(id) ON DELETE CASCADE,
  tax_year INTEGER NOT NULL,
  period TEXT NOT NULL,
  due_date TEXT NOT NULL,
  UNIQUE (form_id, tax_year, period)
);

CREATE TABLE IF NOT EXISTS filings (
  id INTEGER PRIMARY KEY,
  client_id INTEGER NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
  form_id INTEGER NOT NULL REFERENCES forms(id) ON DELETE RESTRICT,
  deadline_id INTEGER REFERENCES deadlines(id) ON DELETE SET NULL,
  filing_date TEXT,
  reference_number TEXT DEFAULT '',
  remarks TEXT DEFAULT '',
  status TEXT NOT NULL DEFAULT 'Pending',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS client_documents (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  client_id INTEGER NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
  filing_key TEXT NOT NULL DEFAULT '',
  filename TEXT NOT NULL,
  mime_type TEXT NOT NULL,
  content_base64 TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_client_documents_client ON client_documents(client_id);

CREATE TABLE IF NOT EXISTS calendar_rules (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  rule_type TEXT NOT NULL CHECK(rule_type IN ('holiday','extension')),
  rule_date TEXT NOT NULL,
  label TEXT NOT NULL DEFAULT '',
  form_code TEXT NOT NULL DEFAULT '',
  tax_year INTEGER NOT NULL DEFAULT 0,
  period TEXT NOT NULL DEFAULT '',
  adjusted_due TEXT NOT NULL DEFAULT '',
  source_url TEXT NOT NULL DEFAULT ''
);

CREATE INDEX IF NOT EXISTS idx_deadlines_year ON deadlines(tax_year);
CREATE INDEX IF NOT EXISTS idx_filings_client ON filings(client_id);
CREATE INDEX IF NOT EXISTS idx_filings_status ON filings(status);

CREATE TABLE IF NOT EXISTS filing_reversals (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  obligation_key TEXT NOT NULL,
  client_id INTEGER NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
  form_code TEXT NOT NULL,
  tax_year INTEGER NOT NULL,
  period TEXT NOT NULL,
  filing_date TEXT NOT NULL,
  reference_number TEXT NOT NULL DEFAULT '',
  remarks TEXT NOT NULL DEFAULT '',
  reason TEXT NOT NULL,
  reversed_by TEXT NOT NULL,
  reversed_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_filing_reversals_key ON filing_reversals(obligation_key, reversed_at DESC);

CREATE TABLE IF NOT EXISTS allocation_review_history (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  client_id INTEGER NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
  tax_year INTEGER NOT NULL,
  status TEXT NOT NULL,
  reviewer TEXT NOT NULL,
  reviewed_at TEXT NOT NULL,
  registration_reference TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  issues_json TEXT NOT NULL DEFAULT '[]',
  forms_json TEXT NOT NULL DEFAULT '[]',
  profile_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_allocation_review_client_year ON allocation_review_history(client_id, tax_year, id DESC);

CREATE TABLE IF NOT EXISTS auth_sessions (
  token_hash TEXT PRIMARY KEY,
  username TEXT NOT NULL,
  scope TEXT NOT NULL CHECK(scope IN ('electron','browser')),
  expires_at INTEGER NOT NULL,
  last_seen INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_auth_sessions_expiry ON auth_sessions(expires_at);

CREATE TABLE IF NOT EXISTS audit_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  occurred_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  username TEXT NOT NULL,
  role TEXT NOT NULL,
  action TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id TEXT NOT NULL DEFAULT '',
  summary_json TEXT NOT NULL DEFAULT '{}'
);
CREATE INDEX IF NOT EXISTS idx_audit_log_time ON audit_log(occurred_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_log_user ON audit_log(username);
CREATE INDEX IF NOT EXISTS idx_audit_log_action ON audit_log(action);

CREATE TABLE IF NOT EXISTS task_assignments (
  obligation_key TEXT PRIMARY KEY,
  client_id INTEGER NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
  tax_year INTEGER NOT NULL,
  form_code TEXT NOT NULL,
  period TEXT NOT NULL,
  assigned_user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  priority TEXT NOT NULL DEFAULT 'Normal' CHECK(priority IN ('Low','Normal','High','Urgent')),
  internal_due_date TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  assigned_by TEXT NOT NULL,
  assigned_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_task_assignments_user ON task_assignments(assigned_user_id);
CREATE INDEX IF NOT EXISTS idx_task_assignments_year ON task_assignments(tax_year);

CREATE TABLE IF NOT EXISTS email_settings (
  id INTEGER PRIMARY KEY CHECK(id=1),
  enabled INTEGER NOT NULL DEFAULT 0 CHECK(enabled IN (0,1)),
  smtp_host TEXT NOT NULL DEFAULT '',
  smtp_port INTEGER NOT NULL DEFAULT 587,
  security TEXT NOT NULL DEFAULT 'starttls' CHECK(security IN ('starttls','tls','none')),
  smtp_user TEXT NOT NULL DEFAULT '',
  password_cipher TEXT NOT NULL DEFAULT '',
  sender_name TEXT NOT NULL DEFAULT '',
  sender_email TEXT NOT NULL DEFAULT '',
  recipient_mode TEXT NOT NULL DEFAULT 'internal' CHECK(recipient_mode IN ('client','internal','both')),
  recipients TEXT NOT NULL DEFAULT '',
  thresholds_json TEXT NOT NULL DEFAULT '[7,3,0,-1]',
  subject_template TEXT NOT NULL DEFAULT 'TaxGuard reminder: {form_code} for {client_name} is due {due_date}',
  body_template TEXT NOT NULL DEFAULT 'Client: {client_name}\nForm: {form_code}\nPeriod: {period}\nDue date: {due_date}\nAssigned to: {assigned_employee}\nPriority: {priority}\n\nPlease review this filing in TaxGuard.',
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
INSERT OR IGNORE INTO email_settings(id) VALUES(1);

CREATE TABLE IF NOT EXISTS email_reminder_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  obligation_key TEXT NOT NULL,
  threshold TEXT NOT NULL,
  recipient TEXT NOT NULL,
  status TEXT NOT NULL CHECK(status IN ('sent','failed','skipped')),
  subject TEXT NOT NULL DEFAULT '',
  error TEXT NOT NULL DEFAULT '',
  attempted_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(obligation_key,threshold,recipient,status)
);
CREATE INDEX IF NOT EXISTS idx_email_reminder_log_time ON email_reminder_log(attempted_at DESC);
