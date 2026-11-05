# 13 — Research sources / evidence labels
Snapshot: 2026-11-05. Sources are authoritative guidelines, not a claim that greenfield code already follows them. Read pages at implementation time and pin current stable versions.

## Official citations and design consequences
1. OWASP Authorization Cheat Sheet https://cheatsheetseries.owasp.org/cheatsheets/Authorization_Cheat_Sheet.html
   - Least privilege, deny-by-default and check every request. Consequence: cashier cannot access owner totals via guessed URLs/API; owner permission tested server-side.
2. OWASP Logging Cheat Sheet https://cheatsheetseries.owasp.org/cheatsheets/Logging_Cheat_Sheet.html
   - Structured security logs for authentication/authorization errors, admin changes, suspicious business events. No passwords or raw secrets; log accesses controlled.
3. OWASP ASVS https://asvs.owasp.org/
   - Choose a small ASVS baseline relevant to login/authz/session/validation; use as local test checklist.
4. PostgreSQL row-level security https://www.postgresql.org/docs/current/ddl-rowsecurity.html
   - Owner roles may bypass RLS; use non-owner app role + FORCE RLS and transaction-local tenant context. RLS is defense in depth, not substitute for app checks.
5. PostgreSQL transaction isolation https://www.postgresql.org/docs/current/transaction-iso.html and transaction command https://www.postgresql.org/docs/current/sql-start-transaction.html
   - Atomic invoice+items+payment+audit+idem, sensible retry of whole aborted transaction, no external network inside DB transaction.
6. Node.js official release schedule https://github.com/nodejs/Release
   - As of Nov 5 2026 Node 26.x is Active LTS and Node 24.x is Maintenance LTS. Pin exact version verified on local deployment image.
7. Fastify official TypeScript docs https://fastify.dev/docs/latest/Reference/TypeScript/
   - API type contracts and schema validation.
8. Browser printing MDN https://developer.mozilla.org/en-US/docs/Web/API/Window/print and CSS https://developer.mozilla.org/en-US/docs/Web/CSS/Guides/Media_queries/Printing
   - Thermal-style layouts possible, silent print not guaranteed.
9. GitHub CLI gh repo create https://cli.github.com/manual/gh_repo_create
   - Can create private repo from existing local source with --source=. --push; this is a code mirror, not CI.
10. NBR VAT general orders https://nbr.gov.bd/regulations/gos/vat-gos
   - Check current requirements for regulated VAT-registered merchant categories. Plain receipt not certified Smart Challan or approved fiscal device.
11. OWASP authentication https://cheatsheetseries.owasp.org/cheatsheets/Authentication_Cheat_Sheet.html
   - Password/session rules, secure reset and rate-limiting.

## Engineering decisions, not externally proven facts
- Building billing-only first is likely less work than integrating NexoPOS SaaS, but actual engineering hours and QA are not yet measured.
- React/Vite + Fastify + PostgreSQL modular monolith suits minimal scope and one local team.
- Cashier's own-today only default is a deliberately conservative policy chosen for confidentiality.
- No inventory in first version is explicit OWNER instruction, not generic industry best practice.
- '2–4 weeks' previously suggested was not a confirmed estimate; actual target is timeboxed end-to-end slice with measured progress, not a deadline promise.

## Not yet verified
Commercial domain, host price, email service, source licensing choices, merchant legal status/VAT requirement, physical printer, currency payment provider, actual shop operational acceptance and any production RTO/RPO. Collect separately when needed; do not block local synthetic demo.

## Regulatory note
For any merchant whose required VAT invoice must be issued through NBR-approved EFD/SDC/PKI POS solution, generic invoice output alone is insufficient. Review latest NBR notices/approved vendors and obtain professional confirmation before live issuance. Do not claim NBR certification or compliance from this document pack.
