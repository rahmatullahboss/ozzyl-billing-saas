# Ozzyl Billing POS — PaddleOCR Scan & Autofill (Stage 1)

## Scope and host

The existing PaddleOCR-VL 1.6 service is installed on the same VPS as HMS and
POS. This change **does not create a second OCR model** and does not touch
PostgreSQL, shop ledgers or finance writers.

- OCR engine: private loopback `127.0.0.1:8798`, CPU-only, 56 logical CPUs
  available, no hard CPU quota, 16 GiB memory safety cap.
- HMS accesses through its Cloudflare private VPC service.
- POS Fastify accesses only an explicitly approved **private** origin. Valid
  configuration values are `http://127.0.0.1:8798` for same-network
  development or `http://10.253.191.1:8799` for the existing POS Docker
  bridge. The second address currently **fails the live Docker-to-host
  connectivity check**; leave POS OCR disabled until the network authority
  verifies a permitted private transport. Never replace it with a public URL.
- POS uses its own OCR credential, distinct from HMS. It must be supplied as
  `POS_DOCUMENT_AI_TOKEN` in POS server runtime secrets. Do not commit this
  credential or pass it to browser code. No default token is bundled.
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
- POS focused synthetic API/auth/tenant/mapping tests: PASS.
- Vite web bundle and Fastify server build: PASS.
- Actual local PaddleOCR synthetic document inference on the host: PASS
  (one sample, not a guarantee for real handwriting).
- Live POS Docker access to the proposed private bridge: **BLOCKED**;
  connectivity timed out. The candidate relay service was deliberately stopped
  and disabled to preserve existing network restrictions.
- Live authenticated POS browser acceptance and production deployment:
  NOT PERFORMED.

After an approved private-network fix, provision the POS credential through
protected Docker secrets, execute original authenticated shop/role browser
workflow for tenant isolation and negative permissions, verify 202→200 OCR
polling, and run reviewed release checks. Never bypass the existing Ozzyl V1
global release HOLD or A00 ownership.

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
