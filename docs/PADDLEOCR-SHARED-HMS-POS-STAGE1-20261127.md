# Ozzyl Billing POS — PaddleOCR Scan & Autofill (Stage 1)

## Scope and host

The existing PaddleOCR-VL 1.6 service is installed on the same VPS as HMS and
POS. This change **does not create a second OCR model** and does not touch
PostgreSQL, shop ledgers or finance writers.

- OCR engine: private loopback `127.0.0.1:8798`, CPU-only, 56 logical CPUs
  available, no hard CPU quota, 16 GiB memory safety cap.
- HMS accesses through its Cloudflare private VPC service.
- POS Fastify accepts only a reviewed **private** origin: `http://127.0.0.1:8798`
  for local development or `http://10.253.191.5:8799` for the same-VPS POS
  private Docker network. The latter is a restricted sidecar (no published
  ports), connected to a host Unix socket in a scratch/runtime directory;
  the host bridge then forwards exclusively to OCR at `127.0.0.1:8798`.
  Live POS container to isolated relay readiness returned 200 OK. No host
  firewall change, protected media bind mount, public OCR endpoint or second
  model is required. Source manifests and service units are in HMS PR #449.
- POS uses its own OCR credential, distinct from HMS. Prefer Docker's read-only
  secret mount at `/run/secrets/ozzyl_document_ai_pos` with
  `POS_DOCUMENT_AI_TOKEN_FILE` pointing there; an explicit, server-only
  `POS_DOCUMENT_AI_TOKEN` is supported as a fallback. Do not commit the token,
  print it, pass it to browser code or use an arbitrary local secret path.
- POS private browser route: `POST /api/shops/:shopId/document-ai/jobs`, then
  `GET /api/shops/:shopId/document-ai/jobs/:jobId`. Authenticated through
  existing session/shop membership/subscription; browser sends only `x-ozzyl-client`.
- Raw WebP image is capped, validated and forwarded only by the Fastify
  backend. OCR jobs are in temporary memory and scoped by shop and actor.

## Form placements

The shared `DocumentScanAssist` is a collapsible, opt-in control beside
editable forms. This release contains:

1. Billing Workspace: product name, quantity, unit price for an existing
   empty line. No bill issuance on scan.
2. Product Catalog: product name, SKU, sale and purchase price.
3. Supplier Registration and Purchase Draft: supplier identity, reference and
   first product line (existing product match required).
4. Expense Creation and Payment: title, payee, amount, reference and date.
5. Customer Management: name, phone and address.

Users take or select a photo, explicitly press Read, review suggested field
values and extracted text, then click Apply. Only existing form state changes.
The original Save/Submit business command and validations remain authoritative.

Unlabelled or ambiguous amounts are left empty. Bengali digits are normalized
for numeric fields. The OCR engine is not guaranteed to understand every
Bangladesh bank handwriting style; operators must check the original paper.

## Safety

- Same shop membership and active subscription checks on each start/poll.
- A result belonging to another shop/actor is rejected by the OCR server.
- No cross-tenant result cache, auto-approval, bank API, automatic payment,
  discount adjustment, financial posting, stock mutation or customer creation.
- POS and HMS credentials are separate and remain private.
- No PostgreSQL migration and no persistent copy of OCR photos.
- Fail-closed when the server, private origin, model or credentials are absent.
- Do not enable a public OCR endpoint to work around network restrictions.
- Source changes belong to the POS task branch; A00 owns integration with
  Main and release after independently reviewed source and network QA.

## Validation

- TypeScript typecheck: PASS in a clean isolated POS task checkout.
- POS focused synthetic API/auth/tenant/mapping tests: **9/9 PASS**.
- Vite web bundle and Fastify server build: PASS.
- Actual local PaddleOCR synthetic document inference on the host: PASS
  (one sample, not a guarantee for real handwriting).
- **Actual POS Docker-private end-to-end** with an isolated source address,
  separate POS credential and synthetic bank-deposit photo: **PASS**. Unauthenticated
  upload 401, async job 202, wrong shop 404, wrong actor 404, final recognition
  200, draft-only result, expected labelled text and amount: PASS. Whole job
  measured **174.85 seconds** under the current 56-thread configuration.
  Disposable container had no host-port publication, database or write credentials.
- POS client-origin network check from the existing running app container:
  OCR `/readyz` 200 over the private sidecar.
- Old host-gateway TCP relay was blocked by UFW; it remains disabled.
  The replacement private sidecar / Unix-socket path was proven reachable from
  the existing POS Docker container (HTTP 200) without changing firewall.
  A disposable private QA container also verified authorization, job creation
  and cross-shop/actor access rejection. The relay is **QA-only**, with no
  permanent POS release until A00 independent acceptance.
- Live authenticated POS browser acceptance and production deployment:
  NOT PERFORMED.

For the reviewed release, provision the POS credential through protected
Docker secrets, enable the host Unix service and private-only Docker sidecar,
and set `POS_DOCUMENT_AI_URL=http://10.253.191.5:8799` plus
`POS_DOCUMENT_AI_TOKEN_FILE=/run/secrets/ozzyl_document_ai_pos`. Execute actual
authenticated shop/role browser workflow for tenant isolation and negative
permissions, verify OCR job 202→200, and run applicable release gates. Do not
bypass the existing Ozzyl V1 global release HOLD or A00 ownership.

## Performance

Full-quality VL on this Xeon is CPU-intensive. Synthetic inference measured
about 139 seconds with 8 threads and 169 seconds with 56 threads. Removing
a CPU quota does **not** guarantee faster throughput: CPU memory bandwidth and
thread scheduling can reduce efficiency. Keep asynchronous polling; tune thread
count only with measured benchmarks while preserving no hard CPU quota if the
owner wants unrestricted scheduler access.

## Rollback

Leave POS OCR origin/token unconfigured, or remove the component and private
routes in a reviewed rollout. Existing manual data entry and money/stock
transactions remain unchanged.


## Focused browser acceptance — 2026-11-27

On the isolated exact POS branch, new **Chromium Playwright 3/3 PASS**
`npx playwright test --config browser-tests/document-ai.playwright.config.ts`:

- Selecting a synthetic image creates **zero** upload/processing requests;
  only explicitly pressing Read submits a private OCR job.
- A synthetic 202→200 OCR response populates editable candidates but leaves
  the surrounding business form unchanged until an explicit **Apply**.
- An untrusted result marked `authoritative:true` is rejected, with no
  Apply button and zero business form submissions.
- The opt-in control remains accessible at 390px in billing, catalog,
  supplier, expense and customer *component fixture* variations.

The isolated component harness does **not** replace original authenticated
POS browser acceptance or a release gate for real shop operator workflows.

The same-model Python server now enforces credential audiences: POS token
cannot access numeric HMS tenants and HMS token cannot access UUID POS shops.
Read-only live negative tests returned 403 in both directions; no token
returned 401. The Python regression suite is **17/17 PASS**.


## Post-review security + original authenticated POS acceptance — 2026-11-27

**Source-only follow-up:** The opt-in `DocumentScanAssist` is now bound to
its original shop ID. Changing shop clears the photo, recognized text and
editable draft, closes the scanner, aborts an in-flight network job and
rejects any late previous-shop result. This prevents one shop's sensitive
document being carried into another shop's form without a component remount.

**Focused fresh checks on the POS task branch:**

| Check | Actual result |
|---|---|
| Scoped Node/OCR API contract + field validation | **9/9 PASS** |
| Isolated Chromium scanner UX including old-job abort and old-draft clearing | **5/5 PASS** |
| Original authenticated Chromium POS, real Fastify + disposable PostgreSQL 18 sessions | **3/3 PASS** |
| TypeScript and production Web/API bundle | **PASS** |
| Separate disposable POS-network real PaddleOCR-VL 1.6 synthetic image | **202→200 PASS** (earlier source evidence; unchanged engine) |

The original authenticated browser test uses the actual POS application
routes and its real `shopActor` + session verification on a disposable
PostgreSQL18 database populated with synthetic users/shops.
The OCR *inference* response for this test is simulated **server-side**;
the real model inference is evidenced by the separate Docker-private model
test. Original-browser checks cover:

1. Billing photo OCR suggestions remain unsubmitted until explicit Apply,
   after which only the original unsaved bill row is edited.
2. No Invoice or Expense is created by OCR.
3. Missing session 401; different authenticated shop 403; different
   authenticated actor polling an original-shop OCR job 404.
4. Original authenticated Catalog, Supplier Purchase/Supplier registration,
   Expense and Customer screens expose the opt-in scanner in their actual
   form contexts without any business save.

The dedicated disposable PostgreSQL18 container runs on loopback `55492`;
no production POS app, database, secrets, web server or local backup volumes
were modified. Exact test commands:

```sh
node --import tsx --test tests/document-ai.test.ts
npx playwright test --config browser-tests/document-ai.playwright.config.ts
OZZYL_OCR_AUTH_QA=isolated-pg18 npx playwright test --config browser-tests/document-ai-authenticated.playwright.config.ts
npm run typecheck
npm run build
```

**A00 release condition remains unchanged:** independently reconcile this
exact task SHA into the current integrated POS main; retain V1 global HOLD
until existing V1 production gates and separate runtime private Docker token,
sidecar, and backup/recovery receipts are cleared. No OCR production activation,
bank or stock commands, or deployment was performed here.
