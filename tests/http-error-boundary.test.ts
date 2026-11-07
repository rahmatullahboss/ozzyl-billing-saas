import {test} from 'node:test';
import assert from 'node:assert/strict';
import {HttpError} from '../src/http-error.js';
import {HttpError as AppHttpError} from '../src/app.js';
import {orderFail} from '../src/order-delivery-repository.js';
import {expenseFail} from '../src/expense-repository.js';

test('F9 domain modules share framework-independent error identity with API',()=>{
  assert.equal(HttpError,AppHttpError);
  for(const issue of [
    ()=>orderFail('ORDER_TEST','Order test',409),
    ()=>expenseFail('EXPENSE_TEST','Expense test',422)
  ]){
    assert.throws(issue,(error:unknown)=>{
      assert.ok(error instanceof HttpError);
      assert.ok(error instanceof AppHttpError);
      assert.match(error.message,/test/i);
      assert.ok([409,422].includes(error.statusCode));
      return true;
    });
  }
});
