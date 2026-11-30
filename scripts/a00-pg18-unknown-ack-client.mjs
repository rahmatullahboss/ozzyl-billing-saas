/**
 * Local-only real pg.Client acknowledgment-loss window on a PostgreSQL 18
 * container network namespace. Never a Production business transaction.
 */
import assert from 'node:assert/strict';
import pg from 'pg';
assert.equal(process.env.NODE_ENV,'test');
assert.equal(process.env.A00_PG18_ACK_WORKER,'YES');
assert.ok(!process.env.CI&&!process.env.CODESPACES&&!process.env.GITHUB_ACTIONS);
assert.ok(!process.env.DATABASE_URL&&!process.env.DATABASE_OWNER_URL);
const client=new pg.Client({host:'127.0.0.1',port:55492,
 user:'postgres',database:'postgres',connectionTimeoutMillis:4000});
client.on('error',()=>undefined); // Intentional lost-ACK transport teardown
await client.connect();
await client.query('BEGIN');
await client.query("INSERT INTO public.a00_qa_wal_once(id,amount_minor) VALUES('unknown-ack',791) ON CONFLICT(id) DO NOTHING");
const pending=client.query('COMMIT').catch(()=>undefined);
// Destroy the SQL client while COMMIT is in flight. The result is genuinely
// unknown to the caller: the server may or may not have made it durable.
await new Promise(resolve=>setTimeout(resolve,1));
client.connection.stream.destroy();
await pending;
console.log('A00_PG18_CLIENT_COMMIT_ACK_INDETERMINATE');
