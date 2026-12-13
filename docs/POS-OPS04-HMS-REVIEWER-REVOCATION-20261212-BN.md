# OPS04 Phase 13 — Reviewer revocation and pinned root trust (2026-12-12)

**Scope:** offline HMS medicine-master import and read-only reference-price staging only. No live source, licence, Pharmacy activation, new SQL, or Docker app deployment.

## Gap closed

The earlier signed rights-review and per-row lineage gates trusted a single reviewer key from environment configuration. An old signature might still be accepted after its owner was revoked, while an older correctly signed registry could be replayed to undo revocation.

**New control:** both `scripts/import-hms-medicines.mjs` and `scripts/stage-hms-medicine-refresh.mjs` require a root-signed Ed25519 reviewer trust registry, with an **independently pinned exact SHA-256**. Unknown, revoked, expired, not-yet-valid, or mismatched reviewers fail before any connection to PostgreSQL. The original source-rights and per-row lineage signatures must both verify with the same currently active reviewer's key.

- CLI flag: `--signed-reviewer-registry=/private/current-reviewers.json`. The prior signed rights-review and signed per-row provenance files remain mandatory for apply and staging.
- Private operator env: `OZZYL_HMS_REVIEWER_TRUST_ROOT_SPKI_B64` (root Ed25519 public key, DER/SPKI base64) and `OZZYL_HMS_REVIEWER_TRUST_SHA256` (exact SHA-256 of the currently approved registry bytes). **The import process cannot derive the pin from its own registry file.** The old `OZZYL_HMS_RIGHTS_REVIEW_PUBLIC_KEY_SPKI_B64` alone is no longer accepted.
- Registry exact fields: `schemaVersion=1`, `dataset=HMS_MASTER_DRUGS`, `usageScope=OZZYL_POS_COMMERCIAL_MEDICINE_REFERENCE`, positive `revision`, `issuedOn`, `expiresOn`, sorted `reviewers` and `signature`. Each reviewer has exactly `reviewerId`, `keySpkiBase64`, `status` (`ACTIVE` or `REVOKED`), `validFrom`, `validUntil`. Every key must be a distinct valid Ed25519 SPKI; IDs must be unique; UTC dates must be valid.
- Signing message: ASCII domain `OZZYL_HMS_REVIEWER_TRUST_REGISTRY_V1\n` followed by JSON.stringify of seven top-level fields in the order above, with each reviewer serialized in the five-field order above. `signature` is base64 Ed25519. The root private key is managed by an independent authority outside Git/POS.
- A registry must be currently in date and be signed by the configured root; each reviewer must be **ACTIVE now and on their review approval date**. An old review that still has time remaining is denied when its reviewer entry is `REVOKED` or missing.
- Registry files must be stable, ordinary non-symlink, ≤64 KiB. Import dry-run and reference refresh output report the verified registry digest/revision; no private keys or medicine data are printed. A signed record is an attestation, **not independently verified commercial licence rights or DGDA authority**.

## Revocation and rotation procedure

1. Independent root authority sets the former reviewer's registry status to `REVOKED` or omits it; increments revision, signs the new exact registry and calculates its SHA-256.
2. Independently authorized operator atomically coordinates updating the private registry file and its **separately controlled** SHA pin; a prior registry hash must never remain trusted after revocation. The separate root SPKI changes only during separately approved root rotation.
3. New reviewer uses a fresh ID and key. Add a bounded `ACTIVE` entry to the root-signed current registry, update pinned hash and have the newly authorized reviewer sign new source-rights and row-ledger documents. Old signatures cannot be silently reused.
4. This implementation creates **no real production root or reviewer keys**, no scheduled update, and no legal grant. It cannot verify the truth of documentary rights claims; an actual legitimate dataset, legal review and independent controlled source export are prerequisites to any live import.

## Future dry-run syntax (only for a genuinely reviewed source)

~~~bash
node scripts/import-hms-medicines.mjs /private/hms-master.ndjson --dry-run \
  --expect-source-rows=N --approved-export-sha256=HEX64 \
  --signed-rights-manifest=/private/rights.json \
  --signed-row-provenance=/private/rows.json \
  --signed-reviewer-registry=/private/reviewers.json
~~~

`--apply` additionally requires the previously existing owner DB URL and explicit owner import approval. Read-only refresh staging uses the separate restricted `ozzyl_app` account. There is no automatic scraping, data export, price overwrite, stock activation or dispensing enabled by this source-only change.

## QA (disposable synthetic fixtures)

- Source/trust/lineage/import/refresh **39/39 PASS**. Tests include revoked-but-unexpired review refusal, key rotation, replay of stale signed registry, root signature tampering, invalid keys/dates, duplicate keys, symlinks and row provenance protections.
- Isolated PostgreSQL 18 canonical migration apply/replay **299/299 PASS**, complete real importer and staging, pre-DB revoked/rollback rejection, price HTTP/RLS/role and immutable history **11/11 PASS**.
- `npm run typecheck` PASS, `git diff --check` PASS after final cleanup.
- **No production source rights, trusted root key or reviewer registry exists yet. No real HMS data imported; Pharmacy dispensing remains OFF.**

**MERGED / OFFLINE REVIEWER REVOCATION VERIFIED_LOCAL.** Implementation SHA `8f4968c4`, non-force Main integration merge SHA `74d40ec5`; latest Main may advance with unrelated work. Cross-Main typecheck 39/39 source tests, isolated PG18 299/299 and price/import 11/11 all PASS. Live service not redeployed; do not mistake this code integration for a Production source authorization.


## Phase 14 — Canonical key identity and independent root (2026-12-12)

- Scope: OPS-04, offline shared trust validator and its existing tests; base `bd588c31`, task `task/ops04-reviewer-key-separation-20261212`, implementation `1a58e0be`, tested source `d69592bd`. Integration owner A00. No schema, application, Android or deployment changes.
- Local Node crypto reproduced that a DER SPKI with an appended byte can parse into the identical Ed25519 public key. Comparing raw base64 strings alone cannot establish distinct key identity.
- Require exact canonical DER/SPKI round-trip encoding for both root and reviewers before accepting a registry. Reject a root public key appearing in any reviewer entry, including revoked entries. This enforces cryptographic role separation, not proof of independent human control.
- Local pcare Node tests using exact GitHub source copied into an automatically cleaned disposable temporary directory and a minimal environment: **41/41 PASS** across six HMS source suites, including importer subprocess tests; reviewer trust tests **10/10 PASS** (included in 41). Synthetic keys and source rows only. No database connection or production credentials used.
- No new full TypeScript, PG18 migration replay, or authenticated HTTP run in this phase; existing Phase 13 results are historical evidence, not a new PASS. The changed module is the pre-DB offline trust validator; no SQL, HTTP or runtime application changes.
- **Production import and dispensing remain HOLD.** Independent rights documents, source export, independently controlled root/reviewer keys and authorized operator configuration still required.
