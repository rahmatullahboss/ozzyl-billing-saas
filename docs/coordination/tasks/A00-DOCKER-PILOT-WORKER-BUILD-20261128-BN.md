# A00 — Production Docker candidate build: missing G16 expiry worker entrypoint fixed

Date: 2026-11-28; source base `714c4644a98e0d5ae6e208dd23ef795101ac339c`.

## Authentic release packaging failure

Actual `docker build --file Dockerfile.pilot --tag ozzyl-billing:candidate-714c4644 .` exited **1** during `RUN npm run build` because `package.json`'s `build:api` compiles `scripts/g16-authorized-expiry-worker.ts`, but `Dockerfile.pilot` only copied `src`, `sql`, `shared`, and `web` into the builder. Error: `The entry point "scripts/g16-authorized-expiry-worker.ts" cannot be marked as external`. The ordinary host `npm run build` had passed because the worker existed on the host; therefore host build had masked an actual production image defect.

## Smallest safe source fix

`Dockerfile.pilot` now copies only `scripts/g16-authorized-expiry-worker.ts` into the builder, **not** all QA and operational scripts. The worker remains an explicit-opt-in, separately credentialed one-shot G16 job: no scheduler, dedicated DB credential, unsafe feature flag or production money/stock capability was added. Neither historical SQL nor active manifest changed.

## TDD and real candidate evidence

- New `tests/a00-docker-build-entrypoints.test.mjs` first failed with `Missing source-owned API bundle entrypoint from Docker builder: scripts/g16-authorized-expiry-worker.ts` (**1 fail / 1 pass**).
- After correction, test **2/2 PASS**; `npm run typecheck` PASS; `git diff --check` PASS.
- Real `docker build --file Dockerfile.pilot --tag ozzyl-billing:candidate-714c4644-buildfix .` **exit 0**. Produced `dist/server/server.js`, `dist/server/migrate.js` and `dist/server/g16-authorized-expiry-worker.js` (plus the Vite Web assets).
- Isolated `docker run --rm --network none --entrypoint node ... -e <asset-check>` printed **`CANDIDATE_RUNTIME_ASSETS_PASS`**. OCI image ID `sha256:c6f6e4d47355a249e62dae2e2a477985583536a8b184b667fc28305e0d07860a`. OCI image configured `USER node` and `CMD ["node","dist/server/server.js"]`.
- This test did not connect to production or execute a migration/financial operation. The existing live image remained `ozzyl-billing:candidate-31d8e757`; live `/api/health` returned HTTP 200 and anonymous `/api/me` returned 401.
- Other current main source-level validations: `npm run test:ops` **18/18 PASS**; `npm run test:e2e:warranty-exchange` PASS; main 231 manifest admission unit tests **18/18 PASS**; local storage `HEALTHY`, **232.86 GiB free / 16.44%**.

## Do not conflate image readiness with release readiness

As of this test, `npm run release:v1:admission:check` remains **exit 2**, `INSTALLATION_CENSUS_NOT_ATTESTED` and `NOT_ALL_INSTALLATIONS_INSPECTED`. Canonical DB only has 72 verified historical installed rows out of 87 registered, while 144 proposals remain **NOT_ADMITTED**; not all off-host/offline installations can be attested from Docker. Full independently signed V1 acceptance and actual merchant Android10 scanner/receipt-printer hardware are still missing; `adb devices -l` returned no devices. The existing automatic joined DB+media backup evidence is fresh. **Production deployment stays HOLD**; this new image must not be used to bypass admission.

This fixes a real source packaging failure, not a production deployment. Only a future approved release plan may create/rename a final build image at the integrated SHA, run authorized forward SQL, then replace the `app` container and execute live smoke checks.
