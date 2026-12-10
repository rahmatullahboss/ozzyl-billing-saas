# GL-05BJ — SQL300 Supplier AP Source-Linked Reconciliation Production Release

**Date:** 2026-12-10 (Asia/Dhaka). **Status:** Read-only Owner reconciliation LIVE; **financial posting NO_GO**.

## Source identity and live deployment

- Source Main at release: [`906580045377994eae7c42210ee896861b014d76`](https://github.com/rahmatullahboss/ozzyl-billing-saas/commit/906580045377994eae7c42210ee896861b014d76). Matching source tree SHA: `d5c1bfbfe27d0cacc148efe121f3f034f667a16e`.
- The local compiled release checkout commit `a2f48cac3b1fe65f79274576f229c03f98d0d8ae` has **exactly the same Git tree SHA** as that published Main commit. Remote Git fetch timed out while refreshing the commit metadata. This equality was checked independently (GitHub commit tree and local `git rev-parse HEAD^{tree}`), not inferred. Production image revision label is the local equivalent commit, not incorrectly claimed as the remote commit SHA.
- Image: `ozzyl-billing:gl05bj-supplier-ap-reconcile-20261210` from the exact parent `ozzyl-billing:gl05bi-private-ap-engines-20261210`. New SQL file: `sql/300_gl_supplier_ap_source_to_journal_reconcile_readonly.sql`, source/image SHA256 `d6e04d33328363aec9b50ccba454a0491fc5c3f946ca647f1d2bb0a92e88a768`.

## Executed local QA

- Isolated PostgreSQL18 fresh canonical migration + no-op checksum replay **286/286 PASS** in both Return Loss and Return Gain scenarios; Owner HTTP 200/401/403, posted/unposted Cash/Return/Refund and GL gap positive/negative checks PASS. Recorded-only manual bank is never verified.
- Readback projection unit tests **3/3 PASS**; targeted 390px Chromium **1/1 PASS**; TypeScript + Web/API builds PASS.
- Wider fiscal browser suite **7/9 PASS**; two older inventory-asset and return-COGS mock fixtures reject source proof. These **are not certified PASS** and are outside the GL05BJ readback changes.

## Guarded Production verification

1. Preflight **PASS**: SQL299 schema 285 parent checksum, 90 exact historical Compose overlays, source-pinned image-only diff, parent app/PG healthy, paired encrypted database and private-media isolated restore marker fresh (8.89h old), no journal writer grant. No production mutation in preflight.
2. SQL300 schema migrated **285→286**, one canonical receipt applied, image SQL/source hash verified; shop finance source/mapping/drawer/journal/audit table counts unchanged. Existing private source journal writers and generic journal DML remain denied. No posting calls.
3. First app cutover **HOLD** due to guarded script expecting schema 285 instead of 286 after migration. Rollback to original GL05BI image **Healthy** and schema 286 safely retained; no finance writes. Error corrected in source Main `906580045377994eae7c42210ee896861b014d76`.
4. Second app cutover **PASS**: target image **Healthy**, `/api/ready` HTTP 200, all **90** overlays/previous environment preserved, PostgreSQL container unchanged, new Owner API anonymous denied HTTP 401, generic journal writer denied, public Dealer application OFF; rollback not needed. Explicit production journal posting calls: **0**.
5. After cutover bounded live GL05AW read-only audit: migration **286**, `status=NO_GO` expected (exit 2). Receipts **0**, payables **0**, payments **0**, returns **0**, all journals **0**, Supplier AP mapping revisions **0**; AP-named functions **11**. `NO_RECORDED_AP_SOURCE_FOR_REAL_RECONCILIATION` and `AP_JOURNAL_RECEIPT_AND_BANK_PAYOUT_NOT_INDEPENDENTLY_ATTESTED`. Live scan changed no rows.

## Available functionality and remaining gate

For an authenticated Shop **Owner**, the Accounting UI has **Supplier AP ↔ GL Reconciliation (Read-only)** accepting a real Purchase Receipt ID. The API compares immutable source-linked recorded Cash/Return/Refund journals, original AP, recorded due, and outstanding supplier refund claims, showing missing journals and operational–GL gaps. It never executes a posting function.

**GL-05 full financial posting cannot be certified or activated solely from this deployment.** Real merchant AP source, account mapping, verified banking evidence, accounting variance policy and independently signed reconciliation are not in the live database. New functions are verification infrastructure, not external bank payment attestation.
