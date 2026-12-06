# GL-05AC — Tracked Order Original COGS / Handover Source Preflight

**তারিখ:** ২০২৬-১২-০৬, ঢাকা সময়। **অবস্থা:** `LIVE_VERIFIED / OWNER_READ_ONLY`। **Production source SHA:** `2ddc8481b0f7a0c58fdfb4c3d04f2e40f47d91e6`। **Image:** `ozzyl-billing:gl05ac-tracked-origin-2ddc8481-20261206`।

## কেন এই কাজ

GL262 `g17_post_immediate_invoice_engine` এবং GL269 `g17_post_verified_cogs_engine` বর্তমানে `tracked_order=true` প্রত্যাখ্যান করে। সরাসরি Partial Return COGS journal শুরু করলে **কোনো booked original COGS না থাকতেই Inventory Asset debit** হয়ে যেতে পারে। GL-05AB-তে Return-এর প্রত্যেক physical line-এর source যাচাই হয়েছে; GL-05AC original Tracked Order-এর *pre-return* physical accounting source পৃথকভাবে যাচাই করে। এটি নতুন journal writer বা posted accounting নয়।

## Actual implementation

- নতুন `src/retail/gl-tracked-original-source.ts`-এ shop/invoice bounded `loadTrackedOriginalSourceTx` এবং pure `assessTrackedOriginalSource`। একই Owner authenticated, existing repeatable-read transaction এবং existing `GLReturnCogsSourceReview` ব্যবহার করে; **নতুন API route, database migration বা generic table grant নেই**।
- `tracked_order=true`, POSTED/not voided, invoice amount/paid বনাম original payment rows, correction/Return presence এবং bounded **১–১০০ line**। Full delivered, simple PCS, stock-tracked, `reserved_pieces=0`, source location জানা; MUS, bundles, serial/pharmacy ও nonstock excluded। Split/delayed/partial, unverified scope fail-closed।
- প্রতিটি invoice line-এর expected delivered quantity = immutable `invoice_handover_lines` summed quantity = authenticated `stock_movements` SALE quantity। Handover parent actor, source branch বনাম location branch, exactly one movement এবং exactly one `location_stock_events` source/physical/reservation event matching। Missing, duplicate ও extra-sale events invalid।
- Actual historical COGS stock event's source proof reuses `originalCogsSourceProofSql` (approved opening/verified PO-GRN provenance); inventory before-after, unknown quantity=0, cost positive, UTC timestamp, duplicate event/stock UUID, original SALE quantity সব পরীক্ষা হয়। Current mutable catalog WAC ব্যবহার করা হয়নি।
- `PHYSICAL_SOURCE_CANDIDATE_UNCERTIFIED` মানে কেবল handover + cost source evidence consistent; **Original Invoice Journal available=false, Tracked Original COGS Writer available=false এবং canPostJournal=false**। Missing/invalid হলে `historicalCostMinor=null` এবং reason codes। Existing Return source preflight-এর সঙ্গে এই *pre-return* check স্বাধীন—Return হওয়ার পরে tracked original preflight অকারণে historical reversal eligibility বদলায় না।
- Owner-এর `Return / Partial Return — Original COGS Source`-এ tracked handover count, physical SALE, original COGS candidate, blockers এবং writer-disabled boundary দেখায়।
- Existing GL05Z immutable readback, GL05AA cumulative rounding, GL05AB partial physical document checks এবং G07/G08 global switches অপরিবর্তিত।

## Local acceptance

| যাচাই | ফল |
|---|---|
| GL05AC + GL05Q–Z/AA/AB focused tests | **46/46 PASS** |
| Native isolated PostgreSQL 18 GL05L original-cost + tracked source | **1/1 PASS**; actual linked invoice, handover line, stock SALE, G16 location event ও original cost; forged location cost/quantity fail; app-authenticated Owner read; tracked GL269 function still rejects |
| Native isolated PG18 GL05Y full reversal negative/role regression | **1/1 PASS** |
| Native isolated PG18 GL chart + Owner API | **1/1 PASS** |
| TypeScript, Vite/Web, API build | **PASS** |
| Exact-source Docker image build | **PASS**, label `2ddc8481b0f7a0c58fdfb4c3d04f2e40f47d91e6` |

টেস্টের সব invoice, user, movement ও journal **disposable isolated PostgreSQL 18** database-এ; Production merchant money বা stock row পরিবর্তন হয়নি।

## Production release evidence

- Guard `scripts/gl05ac-tracked-origin-image-only-release.mjs`, canonical overlay `ops/releases/gl05ac-tracked-origin-2ddc8481.image.yml`; source pinned ও prior GL05AB image rollback retained।
- `GL05AC_TRACKED_ORIGIN_IMAGE_DRY_RUN_PASS` → `GL05AC_TRACKED_ORIGIN_IMAGE_RELEASE_PASS` → subsequent `alreadyLive=true`। Latest readback: **262/262 migration ledger**, SQL276 most recent, no new SQL; **62 existing Compose overlays preserved, now 63**, including OPS01 Commerce restricted writer credential-only overlay। App healthy, Postgres container unchanged, Storefront smoke PASS, anonymous Owner endpoint **401**, G07/G08 global routes still OFF **404**।
- Live read-only census: **16 invoices, 1 SALE movement, 0 Return movements, 0 original COGS journals, 0 GL journal/audit, 0 Refund / payout**। Normal app role still lacks original COGS EXECUTE and GL journal INSERT; **no merchant financial posting or synthetic merchant rows**।
- Shop-specific G07/G08 pilot activation belongs to OPS01 and is not part of this release.

## Remaining GL-05 work

**GL-05 = PARTIAL**। Next accounting source path: (1) source-authenticated Tracked Original Invoice Journal and physical handover-time COGS writer with immutable source digest, GL fiscal period + mappings, exact once and tenant isolation; (2) document-scoped Partial Return adjustment journal with cumulative original cost ceiling and independently posted original journal; (3) source-verified refunds/external settlement and Inventory Asset reconciliation; (4) genuine merchant E2E. None of these journal posting privileges are enabled by GL-05AC.

**Design restriction:** original COGS must be booked only for actual physical handover, not upon reservation, not merely on `invoice_lines.delivered_quantity` and not from a current WAC estimate.
