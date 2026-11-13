import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DB_TRANSACTION_LIMITS,isBrokenDatabaseConnection,
  isConfirmedCommitRejection,uncertainCommitError} from '../src/db-transaction-policy.js';

test('F6: finite runtime pool, lock, statement and transaction-idle budgets',()=>{
  const b=DB_TRANSACTION_LIMITS;
  for(const [name,value] of Object.entries(b)){
    assert.ok(Number.isSafeInteger(value)&&value>0&&value<=60_000,name);
  }
  assert.ok(b.lockMs<=b.writeStatementMs);
  assert.ok(b.writeStatementMs<=b.reportStatementMs);
  assert.ok(b.reportStatementMs<=b.idleInTransactionMs);
  assert.equal(Object.isFrozen(b),true);
});

test('F6: definite PostgreSQL COMMIT errors are not called ambiguous success',()=>{
  for(const code of ['40001','40P01','23505','23514','57014','55P03']){
    assert.equal(isConfirmedCommitRejection({code}),true,code);
    assert.equal(isBrokenDatabaseConnection({code}),false,code);
  }
});

test('F6: transport failures and shutdown must never be treated as committed or rolled back',()=>{
  for(const code of ['08006','08001','57P01','57P02','57P03',
    'ECONNRESET','ETIMEDOUT','EPIPE','EBADF','EPERM','ERR_STREAM_DESTROYED']){
    assert.equal(isConfirmedCommitRejection({code}),false,code);
    assert.equal(isBrokenDatabaseConnection({code}),true,code);
  }
  for(const unknown of [null,undefined,new Error('socket closed'),{code:123}]){
    assert.equal(isConfirmedCommitRejection(unknown),false);
  }
});

test('F6: unknown COMMIT outcome is explicit, retains cause, and is not a success result',()=>{
  const transport=Object.assign(new Error('connection unexpectedly closed'),{code:'ECONNRESET'});
  const result=uncertainCommitError(transport);
  assert.equal(result.code,'DB_COMMIT_OUTCOME_UNKNOWN');
  assert.equal(result.cause,transport);
  assert.match(result.message,/idempotency/i);
  assert.doesNotMatch(result.message,/committed successfully|rolled back successfully/i);
});
