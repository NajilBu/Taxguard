# TaxGuard 0.9.7

TaxGuard 0.9.7 expands the client-feedback beta with client-addressed email reminders, branded delivery, safer manual sending, and clearer administrator review controls.

## Highlights

- Administrators can assign, reassign, prioritize, schedule, annotate, and unassign filing obligations for active employees.
- Employees can filter the Compliance Tracker to their own tasks, while assignment permissions remain administrator-only.
- The tracker shows assignees, priorities, and internal deadlines; the dashboard summarizes employee workloads and overdue tasks.
- Assignments remain attached to completed filings for operational history and every assignment change is recorded in the audit log.
- SQLite schema version 6 persists assignments and repairs missing runtime support tables safely during startup.
- Compliance report cards retain a fixed height and no longer move or resize on hover.
- Administrator email settings now support protected SMTP credentials, adjustable reminder timing, recipients, editable message templates, test delivery, duplicate prevention, and delivery history.
- Automatic email checks connect assigned unfiled tasks to adjusted statutory or internal deadlines while TaxGuard is running.
- Client profiles now store validated email addresses and preserve them through Excel import, export, backup, and restore workflows.
- Reminder delivery can target each active client, internal recipients, or both, with one private message per recipient.
- Company branding supplies the sender display name and an inline company-logo header in HTML emails while retaining a plain-text fallback.
- Manual reminder checks open a selectable recipient preview; missing addresses and previously sent reminders are identified before confirmation.
- Test and selected reminder sends display a blocking progress modal until delivery succeeds or fails.
- The administrator audit log displays five fixed-height rows per page with filter-aware pagination.

- First-run administrator setup replaces bundled default credentials.
- Salted scrypt password hashes, backend sessions, inactivity expiry, sign-out revocation, and role-based permissions protect workspace access.
- Client profiles support yearly form assignments, automatic recurring-year inheritance, pullout and pull-in service history, custom fields, and profile photos.
- Compliance tracking includes weekend-adjusted deadlines, holiday and extension rules, deadline risk groups, five-year history, filing documents, and scoped report previews.
- Excel import and export select clients and filing-year ranges; full SQLite backup and restore preserve the complete workspace.
- Database migrations create safety copies, verify integrity, and reject unsupported or damaged databases.
- Successful changes are recorded in an administrator audit log without copying passwords or uploaded file contents.

## Release hardening

- Every popup fades out consistently when closed by a button, outside click, Escape, confirmation action, or programmatic workflow.
- Stacked filing, report, account, client, and warning dialogs now finish cleanup before restoring or opening the next layer.
- Secondary user passwords require at least eight characters, and the workspace always retains an active administrator.
- Login, calendar, and storage descriptions now match the implemented behavior.
- The development SQLite database was rebuilt and verified without losing its client, filing, or user records.
- Uploaded PDF and image files are checked against their declared file type.
- Internal SQLite and filesystem details are removed from user-facing errors.
- The release package excludes development databases, sample records, tests, logs, migration backups, and build utilities.
- A packaged installation creates its database in the operating system's application-data directory.
- Hardware acceleration is disabled because TaxGuard does not depend on GPU rendering and must start reliably on office workstations.

## Operational notes

- TaxGuard records filing activity but does not prepare or transmit returns to BIR.
- Weekend deadlines move to the next working day. Holidays and official BIR extensions must be entered and sourced by an administrator.
- Confirm statutory schedules against current official BIR guidance before operational use.
- Keep exported workbooks, SQLite backups, and attached filing documents private because they can contain taxpayer information.

## Verification

- Automated unit and integration suite: 60 tests.
- Full desktop workflow smoke test passed, including filing confirmation, documents, reports, year history, pullout and pull-in, role permissions, logout reset, and popup dismissal.
- Localhost browser authentication and protected-data smoke test passed.
- SQLite integrity check passed after rebuilding and checkpointing the development database.
- Production dependency audit: no known vulnerabilities in the locally available audit data.
- Release package regression checks prevent live databases and development artifacts from being included.
