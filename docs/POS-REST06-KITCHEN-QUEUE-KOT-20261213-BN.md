# REST-06 — Restaurant Kitchen Queue and thermal KOT (2026-12-13)

Owner A00; branch task/rest06-kitchen-queue-kot-20261213; Main baseline f16b066999ea7ad7734f1ad8f19139df9992d7ed.

## Architecture and bounded capabilities
- Reuses SQL301 Owner activation and SQL326 in-transaction permission, original REST01 Floor/Table/Ticket, SQL329 canonical Bill, shared Web/Android printing. No second checkout or standalone kitchen service.
- SQL330 adds one immutable queue snapshot per (shop,ticket), with composite shop FK, exact ticket revision, request key, SHA256, original item/name/quantity/note, submitter and timestamp. FORCE RLS, ozzyl_app SELECT/INSERT only; no UPDATE/DELETE. No separate stock, invoice or payment writer.
- Independent server OZZYL_RESTAURANT_KITCHEN_ENABLED defaults OFF. Exact Owner shop opt-in is also needed; existing server Restaurant activation remains. Setting property kitchenRoutingEnabled remains false: persisting a queue record is NOT evidence a physical printer received KOT.
- POST /restaurant/tickets/:ticketId/kitchen-dispatch accepts expectedVersion and requestKey; read-only GET for ticket dispatch and GET /restaurant/kitchen-queue. Authentication, membership/subscription/tenant and SQL326 per-shop setting lock enforced. Ticket FOR UPDATE, no-items/stale/foreign/disabled rejected. In one transaction move Ticket and active items OPEN -> SENT_TO_KITCHEN, save immutable KOT snapshot and audit. Same request key returns original; competing key gets conflict. Unlinked/free-text items are permitted as notes, with no financial/stock effect.
- When Kitchen feature active, direct status shortcuts are denied: only persisted KOT allows READY -> SERVED -> BILL_REQUESTED; OPEN may be CANCELLED. Once KOT queued, item add/edit/void are blocked to preserve the original kitchen snapshot. Multi-round amendment/cancellation requires separate reviewed process.
- Existing Restaurant UI shows Kitchen Queue and saved KOT through page reload. It requires explicit user action to queue and to print; print is never automatic. KOT browser print/PDF uses saved immutable record. Existing canvas ESC/POS transport reused: Web BLE (20-byte packets), Android Bluetooth Classic/USB via NativeClassicPrinterControls with persistent in-session printIdentity reprint warning. Receipt data transfer acknowledgement is NOT proof physical paper output. No silent retry after uncertain print.
- No recipe inventory depletion, payment, checkout, SMS, or delivery happens on Kitchen Queue POST. SQL329 original fully-paid Billing remains independent and unchanged.

## Verified isolated QA
- Real disposable PostgreSQL 18: canonical 316/316 apply and identical no-op replay; REST01/REST04/REST05 Ticket/Floor/Invoice/Payment/RLS/auth regression PASS.
- Kitchen negative authorization tests: unauthorized, foreign tenant, Owner OFF, no items, stale version, direct fake status, retry. Two distinct-key concurrent POSTs leave exactly one KOT; identical-key replay returns identical ID and SHA. Subsequent Item POST/PATCH/void refused. READY, SERVED, BILL_REQUESTED sequence allowed only after queue record.
- PostgreSQL trigger injected error after status updates but before KOT insert: entire Ticket, item and Kitchen record rollback verified. No invoice or cash flow records added.
- Owner/Cashier browser: Kitchen Queue, persistent snapshot, receipt print preview, reload recovery, no duplicate send. All six business-focused Chromium tests PASS. TypeScript and production Web/API build PASS.

## Remaining
- Physical KOT printer acceptance (real BLE 58/80 mm and Android Classic/USB), paper output and device pairing/reconnect checks. Native APK distribution has NOT been performed by this Web deployment.
- Multi-round KOT amendments and audited cancel/reprint evidence, staff kitchen-specific access, recipe-to-ingredient stock, and restaurant reversal/return workflow are separately outstanding. Do not silently subtract ingredients on queue submission.
- No merchant shop auto activation and no synthetic Production customer Ticket or KOT writes.

## Verified Production release — 2026-12-13
- Preflight REST06_KITCHEN_PREFLIGHT_PASS: source ad63c229e0d2532aff0421e185b27443a73438ec; REST05 live image 4d9e54286f24dda09975a4472e58b12cdb85de86; all 315 original migration checksums, paired backup evidence and Compose security unchanged.
- Deploy REST06_KITCHEN_LIVE_VERIFIED: forward SQL330 applied, schema 316, image rest06-kitchen-queue-20261213 healthy, /api/ready {ok:true}; original PostgreSQL container, Finance/HR/Pharmacy settings, financial and medicine data protected.
- Runtime OZZYL_RESTAURANT_KITCHEN_ENABLED=true. Exact owner shop opt-in remains mandatory: 0 enabled shops, 0 Kitchen KOT, 0 queued Tickets in Production. Original BDMedData records 32777, app role SELECT/INSERT but not UPDATE/DELETE.
- Anonymous Restaurant, Kitchen, canonical Bill and Pharmacy endpoints HTTP401. No synthetic merchant KOT, bill or stock mutation. No rollback required.
- Physical Bluetooth/USB printer acceptance and Android native APK update not part of this Web/API deploy.