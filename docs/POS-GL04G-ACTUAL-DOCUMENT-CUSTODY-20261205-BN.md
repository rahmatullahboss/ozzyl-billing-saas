# GL-04G — Original Opening Document Custody

Baseline Main dab88035 (2026-12-05), task task/gl04g-secure-document-custody-20261205. The proposed GL04G schema number 264 conflicted with independent GL05I refund migration; renumbered forward-only to 265. No old SQL altered.

## Existing system and design
- Existing private product media backup scripts accept only root-level 64-hex WebP files. Storing PDF/CSV/XLSX in product-media would break that backup. GL265 stores original document bytes in a separate immutable PostgreSQL BYTEA table; normal full-database encrypted offsite backup includes table records. No independently proven restore of a production financial file yet; no dedicated application-level encryption at rest or virus scanning.
- GL259 Owner-attested hash reference is authoritative only for the expected hash, size, MIME and draft-line snapshot. A registered fingerprint can now be paired with exact raw original bytes. Server recomputes SHA-256 and compares immutable fingerprint; a GET rechecks bytes before serving a private no-store, nosniff, attachment-only download. Owner client verifies downloaded digest again.
- PostgreSQL SECURITY DEFINER commands require signed OWNER bearer proof in tenant transaction; forced RLS, no direct ozzyl_app SELECT/DML, append-only original with UPDATE/DELETE/TRUNCATE forbidden. Concurrent exact same-id replay returns original without mutation, changed bytes fail. Limit 10 MiB per original; 100 documents or 100 MiB per shop under advisory lock.
- Accept PDF/PNG/JPEG signature, UTF-8 CSV, XLSX ZIP envelope only. No PDF/XLSX content parsing, external authenticity, anti-malware scan or inline render. Raw POST/PUT body never stores original filename.
- No new activation/certification gate. Crucially, there is NO independent bank/supplier verification, source eligibility, opening posting or automatic journal writer. Server hash verification means only byte-for-byte match with Owner's own fingerprint.
- Shared Web/Android component versionCode 33 source only; previous debug v32, signed Android packaging is separate.

## Verification
- Disposable PostgreSQL 18 with exact source migration checks, shop/role/forged auth negatives, concurrent replay, MIME/bytes rejection, immutable table, client receipt, GET byte digest, 390px Chromium, TypeScript and scoped Docker build.
- Still to do: real owner document upload/UAT, production original-file recovery rehearsal, independent bank/counterparty evidence validation and source eligibility.
