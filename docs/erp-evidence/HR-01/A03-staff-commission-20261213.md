# Staff commission — SQL327 production evidence

2026-12-13, pcare local server. Source `84a22244dbc62205cc7524fb8793b75eb5989faf`; image `ozzyl-billing:hr-staff-commission-327-20261213` healthy. SQL326 restaurant migration preserved; candidate SQL327 allocated after concurrent REST04 release.

Owner-reviewed employee/month target and rate: attributed fully recorded-paid immediate sales only, excluded tracked orders, voids, returns/refunds and payment corrections. Invoice total basis (not tax-exclusive sales); owner confirms user attribution and other earnings. No automatic payment or statutory rule. Commission evidence is immutable per revision and revalidated on approval. Stale previews rejected and exact replay does not duplicate earnings.

PG18 313/313 canonical migrations applied, zero-apply replay, real HTTP commission and payroll register PASS. Earlier combined bulk/GL/correction regression PASS on 312-entry candidate before REST04 merge; Chromium register 2/2 (mocked HTTP), typecheck and build PASS. Final exact image preflight PASS, non-force Main push, live release exit 0: HR327_SCHEMA_VERIFIED, HR327_LIVE_VERIFIED, schema 313, unchanged PostgreSQL container, exact environment, anonymous month/commission 401, unchanged financial counts, automatic posting false, rollback not required. Independent image inspection healthy. No synthetic merchant commission posted.

Remaining scope: effective-dated salary, statutory withholding/remittance and advance recovery, financial reversal/correction of linked or paid payroll. No claim of complete statutory payroll or broad commission attribution.
