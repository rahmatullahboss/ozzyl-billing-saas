# GL-05BE — Canonical Supplier Return and Cash QA
Date: 2026-12-10. Scope GL-05; finance QA contributor; isolated task branch task/gl05be-canonical-supplier-return-cash-qa-20261209. Base 51e50adad6875f0eff51c766c43684d6ab3c5045; tested script 1a9544456b781c199163078a696daa93f11ef1b5 integrated with Main 8bf615a4fa380c982a0d7b87b9bc7e2084d4fa1c. Owned files: standalone QA script and evidence/tracker. No runtime source or migration change.

## Actual local acceptance
On pcare, clean detached QA worktree, existing dependency cache reused, uniquely named disposable PostgreSQL18 with random credentials/loopback port and canonical migrator. Command:
`OZZYL_LOCAL_CI=1 OZZYL_LOCAL_CI_HOST=pcare NODE_ENV=test node --import tsx scripts/gl05be-canonical-supplier-return-cash-pg18-qa.mjs`
Exit 0; 283 migration receipts fresh, 283 checksum-identical replay; real authenticated Fastify original G16 receipt, approved synthetic opening, concurrent return replay, manual bank recording (bankPosted=false), concurrent cash payment, partial return, cash refund, immutable drawer links and Owner GL05BC/BD readback PASS.
All money in minor units: original 500, recorded payments 300 (100 manual bank, 200 drawer cash), return credit 300, AP offset 200, refund receivable 100, recorded cash receipt 60, recorded AP due 0, remaining refund 40; verified carrying cost 360 and variance +60. Drawer 250 - 200 + 60 = 110. Journal and audit 0, generic app original journal EXECUTE denied. These are synthetic business inputs through actual application routes, not live merchant/bank verification. Earlier 282/282 also passed before SQL297 integration. Earlier runner invocation without tsx or explicit local CI configuration failed before acceptance; corrected command above passed.

## Boundary and next
Test-only source change. No schema/app deploy or Production mutation is appropriate. Existing SQL295 runtime remains unchanged; COM01 SQL297 release retained. GL-05 remains PARTIAL; bank evidence, separate restricted payment/return/refund journals, AP-to-GL reconciliation and genuine merchant acceptance remain unverified. No journal grants or gate relaxation.
