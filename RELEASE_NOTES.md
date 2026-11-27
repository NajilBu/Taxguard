# TaxGuard 0.9.8 Beta

TaxGuard 0.9.8 completes the current client-feedback beta source candidate. It closes the remaining review controls around form allocation, filing corrections, and statutory deadline evidence while retaining the assignment, email, reporting, transfer, backup, and security work from 0.9.7.

## Beta completion changes

- Administrators must confirm a client's form allocation against registration evidence. The review stores the reviewer, time, source reference, notes, selected forms, rule explanations, and special-case decisions in immutable history.
- Changing a reviewed tax profile or selected forms invalidates that allocation review until an administrator confirms it again.
- Administrators can mark an incorrectly recorded filing as unfiled only after entering a reason. The former filing evidence, uploaded documents, assignment, and permanent reversal history remain available.
- Deadline Reference now shows Verified, Stale, or Unverified for every form and tax year.
- A deadline verification stores the official `bir.gov.ph` source URL, publication reference, reviewer, timestamp, notes, and the exact schedule fingerprint checked at that time.
- Editing a due date, applicable holiday, or extension changes the schedule fingerprint and automatically makes the previous verification stale.
- Filing dialogs warn staff when the applicable form/year deadline is unverified or stale.
- Account-creation confirmation closes only its top dialog layer, preserving the unsaved editor draft when returning to edit.
- SQLite schema version 11 adds immutable regulatory-verification history and safely repairs its runtime table if needed.

## Existing beta capabilities retained

- Per-employee filing assignments, priorities, internal deadlines, My Tasks filtering, workload summaries, and audit history.
- Client and internal email reminders with protected SMTP credentials, templates, official due/internal due timing, selectable manual runs, duplicate prevention, branded content, progress feedback, and delivery history.
- Year-specific client profiles, recurring-year inheritance, pullout/pull-in service periods, custom client fields, profile photos, filing documents, and five-year history.
- Weekend, holiday, extension, and manual deadline adjustments; deadline-risk groups; scoped compliance reports; PDF/Excel output; and client/year-scoped Excel transfer.
- Full SQLite backup/restore, numbered safety-copy migrations, integrity validation, role-enforced backend sessions, salted password hashes, and append-only audit records.

## Important limits

- TaxGuard records and manages compliance work; it does not prepare or transmit a tax return to BIR.
- TaxGuard does not automatically download regulatory calendars. An administrator must enter changes and record the official source review.
- A Verified label proves that a named administrator recorded a source against that exact stored schedule. It is not legal advice and does not guarantee that the source remains current.
- Email reminders run while TaxGuard is open. Delivery still depends on the configured provider and network.
- Selective Excel transfer covers client and filing information. Use full SQLite backup for accounts, configuration, audit data, source-review history, documents, and complete recovery.

## Verification status

- Automated unit and integration suite: 66 of 66 tests passed.
- Schema migration and regulatory source-history tests passed, including automatic stale detection after a deadline change.
- Standard and extended desktop workflow smoke tests passed, including allocation review, rollover, stacked dialogs, account draft restoration, documents, pullout/pull-in, role restrictions, and logout reset.
- Localhost browser authentication and protected-data smoke testing passed.
- Production dependency audit reports zero known vulnerabilities after updating Electron, Nodemailer, and pinned transitive packages.
- The packaged user manual was updated for 0.9.8 and visually checked across all four rendered pages.
- The EXE was not rebuilt, tagged, pushed, or published; those actions remain separate and require explicit approval.
