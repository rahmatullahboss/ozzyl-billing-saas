#!/usr/bin/env bash
# Real live 72 -> proposed 232, but only on a RAM-backed isolated clone.
# No production DDL, no customer rows or archive on host disk.
set -euo pipefail
[[ "$A00_REAL_PRODCOPY_QA" == YES && "$NODE_ENV" == test ]]
for k in DATABASE_URL DATABASE_OWNER_URL PGHOST PGPORT PGDATABASE; do
  [[ -z "$(printenv "$k" 2>/dev/null || true)" ]] || { echo External_DB_env_forbidden; exit 2; }
done
live=ozzyl-billing-postgres-1
clone=ozzyl-a00-prodclone-20261129-$(node -p "require('crypto').randomBytes(6).toString('hex')")
started=NO
stage="$(mktemp -d /tmp/ozzyl-agent6-prodclone-XXXXXX)"
chmod 700 "$stage"
cleanup(){
  if [[ "$started" == YES ]] && [[ "$(docker inspect --format '{{index .Config.Labels "ozzyl.qa"}}' "$clone" 2>/dev/null || true)" == a00-prodclone-only ]]; then
    docker stop --time 1 "$clone" >/dev/null 2>&1 || true
  fi
  if [[ "$stage" =~ ^/tmp/ozzyl-agent6-prodclone-[A-Za-z0-9]{6}$ ]] && [[ -d "$stage" ]]; then
    rm -rf -- "$stage"
  else
    echo A00_PRODCOPY_TEMP_PATH_GUARD_FAILED >&2
  fi
  echo A00_PRODCOPY_CLONE_CLEANED
}
trap cleanup EXIT
[[ "$(docker inspect --format '{{index .Config.Labels "com.docker.compose.project"}}' "$live")" == ozzyl-billing ]]
[[ "$(docker inspect --format '{{.State.Health.Status}}' "$live")" == healthy ]]
[[ "$(docker inspect --format '{{.Config.Image}}' "$live")" == postgres:18 ]]
[[ "$(docker inspect --format '{{.State.Health.Status}}' ozzyl-billing-app-1)" == healthy ]]
[[ "$(docker exec "$live" psql -U ozzyl_owner -d ozzyl_billing -X -qAt -c 'BEGIN READ ONLY; SELECT count(*) FROM schema_migrations; COMMIT;' | grep -E '^[0-9]+$')" == 72 ]]
preledger="$(docker exec "$live" psql -U ozzyl_owner -d ozzyl_billing -X -qAt -c 'BEGIN READ ONLY; SELECT filename||chr(9)||checksum FROM schema_migrations ORDER BY filename; COMMIT;' | sha256sum | cut -d' ' -f1)"
pinned="$(docker exec "$live" psql -U ozzyl_owner -d ozzyl_billing -X -qAt -c "BEGIN READ ONLY; SELECT filename||':'||checksum FROM schema_migrations ORDER BY filename; COMMIT;" | node -e "let text='';process.stdin.on('data',s=>text+=s);process.stdin.on('end',()=>process.stdout.write(require('crypto').createHash('sha256').update(text.trimEnd()).digest('hex')));")"
[[ "$pinned" == 926eb3ad6275f77aeb298df2f3e6bdd543aef68ad46eb55361f9860096515ca7 ]] || { echo REAL_CANONICAL_LEDGER_PIN_MISMATCH; exit 2; }
[[ -z "$(docker inspect --format '{{.Id}}' "$clone" 2>/dev/null || true)" ]]
docker run -d --rm --name "$clone" --label ozzyl.qa=a00-prodclone-only \
 --network none --security-opt no-new-privileges \
 --tmpfs /var/lib/postgresql:rw,size=512m \
 -e POSTGRES_DB=ozzyl_billing -e POSTGRES_HOST_AUTH_METHOD=trust postgres:18 >/dev/null
started=YES
ready=NO
for i in $(seq 1 100); do
 if docker exec "$clone" pg_isready -U postgres -d ozzyl_billing >/dev/null 2>&1; then ready=YES; break; fi
 sleep .25
done
[[ "$ready" == YES ]]
# pg_isready may succeed during PostgreSQL image's temporary init server.
# Wait for init shutdown and final post-init server before any role restore.
final=NO
for i in $(seq 1 120); do
 logs="$(docker logs "$clone" 2>&1 || true)"
 if [[ "$logs" == *'PostgreSQL init process complete; ready for start up.'* ]] &&
  [[ "$(grep -c 'database system is ready to accept connections' <<< "$logs")" -ge 2 ]] &&
  docker exec "$clone" psql -U postgres -d ozzyl_billing -X -qAt -c 'SELECT 1' >/dev/null 2>&1; then
   final=YES; break
 fi
 sleep .25
done
[[ "$final" == YES ]] || { echo Final_Postgres_startup_not_verified; exit 2; }
[[ "$(docker inspect --format '{{.HostConfig.NetworkMode}}' "$clone")" == none ]]
tmpfs_options="$(docker inspect --format '{{json .HostConfig.Tmpfs}}' "$clone" | node -e "let x='';process.stdin.on('data',s=>x+=s);process.stdin.on('end',()=>{const t=JSON.parse(x);process.stdout.write(t['/var/lib/postgresql']||'');});")"
[[ "$tmpfs_options" == 'rw,size=512m' ]] || { echo A00_CLONE_TMPFS_EXACT_MOUNT_REQUIRED; exit 2; }
[[ "$(docker inspect --format '{{json .Mounts}}' "$clone")" == '[]' ]] || { echo A00_CLONE_UNEXPECTED_DISK_MOUNT; exit 2; }
docker exec "$live" psql -U ozzyl_owner -d ozzyl_billing -X -qAt -c "
 BEGIN READ ONLY;
 SELECT format('CREATE ROLE %I %s %s %s NOCREATEROLE NOCREATEDB NOREPLICATION;',rolname,
 CASE WHEN rolcanlogin THEN 'LOGIN' ELSE 'NOLOGIN' END,
 CASE WHEN rolsuper THEN 'SUPERUSER' ELSE 'NOSUPERUSER' END,
 CASE WHEN rolbypassrls THEN 'BYPASSRLS' ELSE 'NOBYPASSRLS' END)
 FROM pg_roles WHERE rolname LIKE 'ozzyl_%' ORDER BY rolname;
 COMMIT;" | docker exec -i "$clone" psql -X -q -v ON_ERROR_STOP=1 -U postgres -d ozzyl_billing
docker exec "$live" psql -U ozzyl_owner -d ozzyl_billing -X -qAt -c "
 BEGIN READ ONLY;
 SELECT format('GRANT %I TO %I WITH INHERIT %s, SET %s, ADMIN %s;',r.rolname,m.rolname,
 CASE WHEN a.inherit_option THEN 'TRUE' ELSE 'FALSE' END,
 CASE WHEN a.set_option THEN 'TRUE' ELSE 'FALSE' END,
 CASE WHEN a.admin_option THEN 'TRUE' ELSE 'FALSE' END)
 FROM pg_auth_members a JOIN pg_roles r ON r.oid=a.roleid
 JOIN pg_roles m ON m.oid=a.member
 WHERE r.rolname LIKE 'ozzyl_%' OR m.rolname LIKE 'ozzyl_%';
 COMMIT;" | docker exec -i "$clone" psql -X -q -v ON_ERROR_STOP=1 -U postgres -d ozzyl_billing
docker exec "$live" pg_dump -U ozzyl_owner -d ozzyl_billing -Fc --no-password |
 docker exec -i "$clone" pg_restore -U postgres -d ozzyl_billing --exit-on-error --single-transaction
[[ "$(docker exec "$clone" psql -U postgres -d ozzyl_billing -X -qAt -c 'SELECT count(*) FROM schema_migrations')" == 72 ]]
docker exec -i "$clone" psql -U postgres -d ozzyl_billing -X -q -v ON_ERROR_STOP=1 <<'SQL'
CREATE SCHEMA a00_qa;
CREATE TABLE a00_qa.baseline(table_name text PRIMARY KEY,columns_sql text NOT NULL,rows bigint NOT NULL,rowhash text NOT NULL);
DO $outer$
DECLARE r record; cols text; n bigint; h text;
BEGIN
 FOR r IN SELECT c.relname FROM pg_class c JOIN pg_namespace ns ON ns.oid=c.relnamespace
 WHERE ns.nspname='public' AND c.relkind='r' ORDER BY c.relname LOOP
  SELECT string_agg(format('%I',attname),',' ORDER BY attnum) INTO cols
   FROM pg_attribute WHERE attrelid=to_regclass(format('public.%I',r.relname)) AND attnum>0 AND NOT attisdropped;
  EXECUTE format($inner$
    SELECT count(*)::bigint,md5(coalesce(string_agg(md5(row_to_json(x)::text),'|' ORDER BY md5(row_to_json(x)::text)),''))
    FROM (SELECT %s FROM public.%I) x
   $inner$,cols,r.relname) INTO n,h;
  INSERT INTO a00_qa.baseline VALUES(r.relname,cols,n,h);
 END LOOP;
END $outer$;
SQL
node scripts/a00-g11-owner-232-review-package.mjs --stage="$stage"
node --input-type=module - "$stage" <<'NODE'
import {readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
const stage=process.argv[2],p=JSON.parse(readFileSync(join(stage,'ordered-manifest.json'),'utf8'));
assert.equal(p.registered.length,87);assert.equal(p.forward.length,145);
assert.equal(p.productionSqlAuthorized,false);assert.equal(p.decision,'ADMISSION_HOLD');
const pending=[...p.registered.slice(72).map(x=>({filename:x.filename,sha256:x.sha256})),
 ...p.forward.map(x=>({filename:x.proposedFilename,sha256:x.sha256}))];
assert.equal(pending.length,160);
const registered=p.registered.map(x=>({filename:x.filename,sha256:x.sha256}));
const registry=readFileSync('src/migration-manifest.ts','utf8').match(/export const MIGRATION_FILES=\[([\s\S]*?)\] as const;/);
assert.ok(registry,'canonical registry missing');
const canonical=[...registry[1].matchAll(/'([0-9]{3}_[a-z0-9_]+\.sql)'/g)].map(m=>m[1]);
assert.deepEqual(registered.map(x=>x.filename),canonical,'registered order differs from canonical registry');
assert.ok(p.forward.every((x,i)=>x.proposedNumber===102+i&&x.forwardOrder===i+1&&x.order===88+i&&x.proposedFilename.startsWith(String(102+i)+'_')));

const all=[...registered.slice(0,72),...pending];
assert.equal(new Set(all.map(x=>x.filename)).size,232);
assert.equal(new Set(all.map(x=>x.sha256)).size,232);
assert.equal(new Set([...p.registered.map(x=>x.path),...p.forward.map(x=>x.sourcePath)]).size,232);
for(const x of all)assert.equal(createHash('sha256').update(readFileSync(join(stage,'sql',x.filename))).digest('hex'),x.sha256,x.filename);
for(const [name,entries] of [['expected72',registered.slice(0,72)],['expected232',all]]){
 const lines=entries.map(x=>x.filename+'\t'+x.sha256).sort().join('\n')+'\n';
 writeFileSync(join(stage,name),lines,{mode:0o600});
}
const sql=['SET client_min_messages TO warning;','SET ROLE ozzyl_owner;','SELECT pg_advisory_xact_lock(2026,1106);'];
for(const x of pending){
 assert.match(x.filename,/^[0-9]{3}_[a-zA-Z0-9_-]+\.sql$/);
 assert.match(x.sha256,/^[a-f0-9]{64}$/);
 sql.push(readFileSync(join(stage,'sql',x.filename),'utf8'));
 sql.push("INSERT INTO public.schema_migrations(filename,checksum) VALUES('"+x.filename+"','"+x.sha256+"');");
}
writeFileSync(join(stage,'upgrade.sql'),sql.join('\n'),{mode:0o600});
NODE
cloneledger(){ docker exec "$clone" psql -U postgres -d ozzyl_billing -X -qAt -v ON_ERROR_STOP=1 -c 'SELECT filename||chr(9)||checksum FROM schema_migrations ORDER BY filename'; }
schemafingerprint(){ docker exec "$clone" pg_dump -U postgres -d ozzyl_billing --schema-only --restrict-key=ozzylA1rollback232 | sha256sum | cut -d' ' -f1; }
verify_original_rows(){
docker exec -i "$clone" psql -U postgres -d ozzyl_billing -X -q -v ON_ERROR_STOP=1 <<'SQL'
DO $outer$
DECLARE r record; n bigint; h text;
BEGIN
 FOR r IN SELECT * FROM a00_qa.baseline WHERE table_name<>'schema_migrations' ORDER BY table_name LOOP
  EXECUTE format($inner$
   SELECT count(*)::bigint,md5(coalesce(string_agg(md5(row_to_json(x)::text),'|' ORDER BY md5(row_to_json(x)::text)),''))
   FROM (SELECT %s FROM public.%I) x
  $inner$,r.columns_sql,r.table_name) INTO n,h;
  IF (n,h) IS DISTINCT FROM (r.rows,r.rowhash) THEN
   RAISE EXCEPTION 'A00_REAL_PRODUCTION_COPY_ORIGINAL_DATA_DRIFT in %',r.table_name;
  END IF;
 END LOOP;
END $outer$;
SQL
}
cloneledger | cmp -s - "$stage/expected72"
pre_schema="$(schemafingerprint)"
# Inject a failure after all 160 pending migrations. Capture errors in memory only.
{ cat "$stage/upgrade.sql"; printf '%s\n' "DO \$\$ BEGIN RAISE EXCEPTION 'A1_REAL_COPY_INJECTED_ROLLBACK'; END \$\$;"; } > "$stage/rollback.sql"
if rollback_error="$(docker exec -i "$clone" psql -X -q --single-transaction -v ON_ERROR_STOP=1 -U postgres -d ozzyl_billing -f /dev/stdin < "$stage/rollback.sql" 2>&1 >/dev/null)"; then
 echo A1_REAL_COPY_ROLLBACK_UNEXPECTED_SUCCESS >&2; exit 2
fi
[[ "$rollback_error" == *A1_REAL_COPY_INJECTED_ROLLBACK* ]]
unset rollback_error
cloneledger | cmp -s - "$stage/expected72"
[[ "$(schemafingerprint)" == "$pre_schema" ]]
verify_original_rows
echo A1_REAL_COPY_160_ATOMIC_SCHEMA_LEDGER_AND_ROWS_ROLLBACK_PASS
docker exec -i "$clone" psql -X -q --single-transaction -v ON_ERROR_STOP=1 -U postgres -d ozzyl_billing -f /dev/stdin < "$stage/upgrade.sql"
cloneledger | cmp -s - "$stage/expected232"
echo A1_REAL_COPY_EXACT_232_LEDGER_HASHES_PASS
[[ "$(docker exec "$clone" psql -U postgres -d ozzyl_billing -X -qAt -c 'SELECT count(*) FROM schema_migrations')" == 232 ]]
verify_original_rows
# Replay eligibility: every installed entry must match exact staged bytes; no pending SQL.
# Canonical runner replay itself is tested independently by populated232 QA.
cloneledger | cmp -s - "$stage/expected232"
echo A1_REAL_COPY_REPLAY_ZERO_PENDING_PASS

# Read back effective restricted roles and functions on the real-data clone.
# This complements synthetic QA and cannot be satisfied by a staged SQL file alone.
security="$(docker exec "$clone" psql -U postgres -d ozzyl_billing -X -qAt -v ON_ERROR_STOP=1 -c "
SELECT
 (SELECT count(*) FROM schema_migrations)=232
 AND NOT (SELECT rolsuper OR rolbypassrls OR rolcreaterole FROM pg_roles WHERE rolname='ozzyl_app')
 AND NOT has_table_privilege('ozzyl_app','public.schema_migrations','SELECT')
 AND NOT has_table_privilege('ozzyl_marketing_writer','public.memberships','SELECT')
 AND NOT has_table_privilege('ozzyl_marketing_writer','public.shops','SELECT')
 AND has_table_privilege('ozzyl_marketing_writer','public.pos_sms_owner_membership','SELECT')
 AND (SELECT count(*)=15 AND bool_and(relrowsecurity AND relforcerowsecurity)
      FROM pg_class WHERE relnamespace='public'::regnamespace AND relname IN
      ('pos_sms_settings','pos_sms_suppressions','pos_sms_outbox','pos_sms_delivery_receipts',
       'pos_sms_attempts','customers','invoices','invoice_payments','invoice_order_returns',
       'invoice_order_partial_returns','refund_records','showroom_emi_plans',
       'showroom_emi_revisions','showroom_emi_installments','customer_invoice_shares'))
 AND position('g16_restore_original_mixed_full_return' in
   pg_get_functiondef('public.g16_restore_original_full_tracked_return(uuid,uuid,uuid,uuid,text,bigint,uuid,uuid,jsonb)'::regprocedure))>0
 AND position('G16_WARRANTY_REFUND_G10_ORIGINAL_PAIR_REQUIRED' in
   pg_get_functiondef('public.g16_tracked_refund_allocation_complete_guard()'::regprocedure))>0
;")"
[[ "$security" == t ]] || { echo A00_REAL_PRODCOPY_EFFECTIVE_SECURITY_HOLD; exit 2; }
# Reuse EXACT synthetic-test source SQL to scan actual Production-derived
# historical rows AFTER the isolated 72->232 upgrade. Never query live data
# with new-schema SELECT, and never print customer values or IDs.
node scripts/a00-production-copy-historical-sql.mjs --sql > "$stage/historical-preflight.sql"
historical_result="$(docker exec -i "$clone" psql -U postgres -d ozzyl_billing -X -qAt -v ON_ERROR_STOP=1 -f /dev/stdin < "$stage/historical-preflight.sql")"
node scripts/a00-production-copy-historical-sql.mjs --verify "$historical_result"
postledger="$(docker exec "$live" psql -U ozzyl_owner -d ozzyl_billing -X -qAt -c 'BEGIN READ ONLY; SELECT filename||chr(9)||checksum FROM schema_migrations ORDER BY filename; COMMIT;' | sha256sum | cut -d' ' -f1)"
[[ "$preledger" == "$postledger" ]]
[[ "$(docker exec "$live" psql -U ozzyl_owner -d ozzyl_billing -X -qAt -c 'BEGIN READ ONLY; SELECT count(*) FROM schema_migrations; COMMIT;' | grep -E '^[0-9]+$')" == 72 ]]
printf 'A00_REAL_PRODUCTION_COPY_72_TO_232_DATA_COMPAT_PASS originalDataTablesVerified=%s originalDataPreserved=true effectiveACL_RLS=true liveLedger=72 cloneLedger=232 productionSql=false\n' \
 "$(docker exec "$clone" psql -U postgres -d ozzyl_billing -X -qAt -c "SELECT count(*) FROM a00_qa.baseline WHERE table_name<>'schema_migrations'")"
