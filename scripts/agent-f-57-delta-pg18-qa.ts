// Independent additive QA only, F-owned synthetic 56-prefix DB.
import assert from 'node:assert/strict';
import pg from 'pg';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
if(process.env.NODE_ENV==='production'||['DATABASE_URL','DATABASE_OWNER_URL','G16_DATABASE_URL','PGHOST','PGPORT','PGDATABASE','CI','CODESPACES','GITHUB_ACTIONS'].some(k=>process.env[k])||process.env.G16_QA_PORT!=='55948')throw Error('F_OWNED_QA_ONLY');
const root=new URL('../',import.meta.url);
const m=JSON.parse(await readFile(new URL('docs/coordination/tasks/A00-G16-COMBINED-SCHEMA-MANIFEST-20261120.json',root),'utf8'));
assert.equal(m.candidates.length,57);
for(const c of m.candidates){assert.equal(createHash('sha256').update(await readFile(new URL(c.path,root))).digest('hex'),c.sha256,c.path);}
const db=new pg.Client({connectionString:'postgres://postgres@127.0.0.1:55948/g16qa'});
try{await db.connect();
const p=(await db.query("SELECT current_database() db,current_setting('server_version_num')::int v,(SELECT count(*)::int FROM schema_migrations) ledger,to_regprocedure('public.g16_pack_release_proven(uuid,uuid,uuid,uuid,uuid,uuid,uuid)') IS NOT NULL installed")).rows[0];
assert.equal(p.db,'g16qa');assert.equal(Math.floor(p.v/10000),18);assert.equal(p.ledger,87);
if(!p.installed){await db.query('BEGIN');try{await db.query(await readFile(new URL(m.candidates[56].path,root),'utf8'));await db.query('COMMIT');}catch(e){await db.query('ROLLBACK');throw e;}}
assert.equal((await db.query('SELECT count(*)::int n FROM schema_migrations')).rows[0].n,87);
console.log('57/57 hashes; delta installed; 87 original ledger retained');
}finally{await db.end();}
