import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import type {PoolClient} from 'pg';
import {pool,scopedTx} from '../src/db.js';

type QueryRecord={sql:string;parameters?:unknown[]};

function withMockClient(
  failAt:'COMMIT'|'HANDLER'|null,
  error?:Error & {code:string}
){
  const queries:QueryRecord[]=[];
  let releasedWith:Error|undefined;
  const client={
    async query(sql:string,parameters?:unknown[]){
      queries.push({sql,parameters});
      if((failAt==='COMMIT'&&sql==='COMMIT') ||
        (failAt==='HANDLER'&&sql==='SELECT synthetic_handler'))throw error;
      return {rows:[{alive:true}],rowCount:1};
    },
    release(reason?:Error){releasedWith=reason;}
  } as unknown as PoolClient;
  return {client,queries,getReleased:()=>releasedWith};
}

async function intercept<T>(client:PoolClient,handler:()=>Promise<T>):Promise<T>{
  // This isolated unit test NEVER obtains a real DB connection. Replace only
  // the lazy pool.connect() accessor and restore it in finally.
  const mutable=pool as unknown as {connect:()=>Promise<PoolClient>};
  const original=mutable.connect;
  mutable.connect=async()=>client;
  try{return await handler();}
  finally{mutable.connect=original;}
}

test('F6: lost COMMIT acknowledgement returns UNKNOWN, discards client, never replays',async()=>{
  const transport=Object.assign(new Error('socket closed'),{code:'EPIPE'});
  const mock=withMockClient('COMMIT',transport);
  let posted=0;
  await intercept(mock.client,async()=>{
    await assert.rejects(
      scopedTx(randomUUID(),async()=>{posted++;return {ok:true};}),
      (e:unknown)=>(e as {code?:string}).code==='DB_COMMIT_OUTCOME_UNKNOWN'
    );
  });
  assert.equal(posted,1,'a financial handler must never be re-executed automatically');
  assert.equal(mock.queries.filter(x=>x.sql==='COMMIT').length,1);
  assert.equal(mock.queries.filter(x=>x.sql==='ROLLBACK').length,0,
    'broken COMMIT transport must not hang on an unreliable ROLLBACK');
  assert.ok(mock.getReleased() instanceof Error,'ambiguous connection must be discarded');
});

test('F6: definite COMMIT serialization abort retains 40001 and does not retry',async()=>{
  const serialization=Object.assign(new Error('serialization failure'),{code:'40001'});
  const mock=withMockClient('COMMIT',serialization);
  let handlerCount=0;
  await intercept(mock.client,async()=>{
    await assert.rejects(scopedTx(randomUUID(),async()=>{handlerCount++;return true;}),
      (e:unknown)=>(e as {code?:string}).code==='40001');
  });
  assert.equal(handlerCount,1);
  assert.equal(mock.queries.filter(x=>x.sql==='COMMIT').length,1);
  assert.equal(mock.getReleased(),undefined,'confirmed SQLSTATE rejection can release normal client');
});

test('F6: failed handler rolls back once and never retries 40P01 without idempotency',async()=>{
  const deadlock=Object.assign(new Error('deadlock detected'),{code:'40P01'});
  const mock=withMockClient('HANDLER',deadlock);
  await intercept(mock.client,async()=>{
    await assert.rejects(scopedTx(randomUUID(),tx=>tx.query('SELECT synthetic_handler')),
      (e:unknown)=>(e as {code?:string}).code==='40P01');
  });
  assert.equal(mock.queries.filter(x=>x.sql==='SELECT synthetic_handler').length,1);
  assert.equal(mock.queries.filter(x=>x.sql==='COMMIT').length,0);
  assert.equal(mock.queries.filter(x=>x.sql==='ROLLBACK').length,1);
});

test('F6: read-only reports use transaction-local budgets; write path remains writable',async()=>{
  const report=withMockClient(null);
  const shop=randomUUID();
  await intercept(report.client,()=>scopedTx(shop,tx=>tx.query('SELECT 1'),{
    isolation:'REPEATABLE READ',readOnly:true
  }));
  assert.equal(report.queries[0].sql,'BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
  const config=report.queries.find(x=>x.sql.startsWith('SELECT set_config'));
  assert.deepEqual(config?.parameters,['45000ms','5000ms','60000ms']);
  const tenant=report.queries.find(x=>x.sql.startsWith("SELECT set_config('app.shop_id'"));
  assert.deepEqual(tenant?.parameters,[shop]);
  assert.equal(report.queries.at(-1)?.sql,'COMMIT');
  assert.equal(report.getReleased(),undefined);

  const write=withMockClient(null);
  await intercept(write.client,()=>scopedTx(shop,tx=>tx.query('SELECT 2')));
  assert.equal(write.queries[0].sql,'BEGIN');
  assert.deepEqual(write.queries[1].parameters,['30000ms','5000ms','60000ms']);
});

test('F6: exhausted pool acquire never invokes a business/financial handler',async()=>{
  const mutable=pool as unknown as {connect:()=>Promise<PoolClient>};
  const original=mutable.connect;
  const acquireFailure=Object.assign(new Error('synthetic pool acquire timeout'),{code:'ETIMEDOUT'});
  let handlerInvocations=0;
  mutable.connect=async()=>{throw acquireFailure;};
  try{
    await assert.rejects(
      scopedTx(randomUUID(),async()=>{handlerInvocations++;return 'posted';}),
      error=>error===acquireFailure
    );
  }finally{mutable.connect=original;}
  assert.equal(handlerInvocations,0,'failed acquisition cannot have posted an invoice');
});

test('F6: broken connection during handler is discarded without uncertain COMMIT classification',async()=>{
  const interrupted=Object.assign(new Error('transport closed before COMMIT'),{code:'ECONNRESET'});
  const mock=withMockClient('HANDLER',interrupted);
  await intercept(mock.client,async()=>{
    await assert.rejects(
      scopedTx(randomUUID(),tx=>tx.query('SELECT synthetic_handler')),
      error=>error===interrupted
    );
  });
  assert.equal(mock.queries.filter(x=>x.sql==='COMMIT').length,0);
  assert.equal(mock.queries.filter(x=>x.sql==='ROLLBACK').length,0,
    'SQL cannot run on an irrecoverable transport');
  assert.ok(mock.getReleased() instanceof Error,'broken physical client must be discarded');
});
