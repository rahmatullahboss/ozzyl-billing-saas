# A00 — Local Docker installation discovery (read-only, NOT the owner census)

**Date:** 2026-11-27. **Base source SHA:** `4bb610b9b1aeaa0016bce7733e06cd798b20aa57`.

To help release admission without guessing at unknown old installations, added source `scripts/a00-v1-estate-discovery-readonly.mjs` and command:

```sh
npm run release:v1:estate:discover
```

The command uses **only** `docker ps -a --format` to inspect explicitly allowlisted container name, Compose project/service, state and image class. It **does not** print or read Docker environment variables, mounted file paths, database credentials, customer records, source dumps, volumes, R2, or backups; never connects to SQL and never modifies containers.

## Verified current-host candidates

| Compose project | Locally observed services | Classification |
| --- | --- | --- |
| `ozzyl-billing` | app, postgres, tunnel — running | Known canonical PostgreSQL18 candidate; raw installed 72 of original 87 migration SHA rows already verified separately |
| `ozzyl-billing-local` | postgres, mailpit — not running | An offline local Compose artifact requiring operator classification; **not asserted to be a production installation** |
| `nexopos-demo` | app, web, scheduler, worker, db, redis — running; database image class MariaDB | A different/legacy demonstration stack requiring classification; **not treated as one of the 231 PostgreSQL migrations** |

The command deliberately excludes disposable QA/agent containers from these candidate groups. Unit tests `tests/a00-v1-estate-discovery-readonly.test.mjs` **2/2 PASS**, including malformed inputs and hard fail-closed `allInstallationsAttested:false`, `productionSqlAuthorized:false`.

**Important:** This inventory is limited to **this Docker host** and available Compose labels. It does not discover separate physical machines, archived VMs, private/remote instances, off-host databases, standalone host processes, or historical POSNEXT/Dealer/Electronics deployments. Neither `docker ps` nor a stopped local container proves whether that installation holds business data. The operator/owner must classify each candidate and attest the full estate before any forward SQL release. Do **not** edit the existing roster flags to true merely because the local list contains three projects.

The actual full 231 installed ledger gate `npm run release:v1:admission:check` still **exit 2**: one canonical observed snapshot is verified, but owner complete estate census, every-installation inspection and offline/remote history remain unproven. The separately verified fresh encrypted DB+media backup marker does not change that.

**No Main merge, production SQL, deployment, customer-data read, SMS/provider activation or protected backup action.**
