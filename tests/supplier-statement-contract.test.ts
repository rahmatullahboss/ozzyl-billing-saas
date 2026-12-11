import {test} from 'node:test';
import assert from 'node:assert/strict';
import {buildSupplierStatement} from '../src/retail/supplier-statement-contract.ts';

test('buildSupplierStatement builds chronological AP lines with running due', () => {
  const statement = buildSupplierStatement({
    supplierId: 'sup-1',
    asOfDate: '2026-12-11',
    payables: [
      {payableId: 'pb-1', orderId: 'po-1', receiptId: 'rc-1', eventDate: '2026-12-01', originalMinor: 10000},
      {payableId: 'pb-2', orderId: 'po-2', receiptId: 'rc-2', eventDate: '2026-12-05', originalMinor: 5000},
    ],
    payments: [
      {paymentId: 'pay-1', payableId: 'pb-1', eventDate: '2026-12-03', amountMinor: 3000, method: 'CASH', reference: 'C-1'},
    ],
    allocations: [
      {allocationId: 'alloc-1', payableId: 'pb-1', eventDate: '2026-12-04', apOffsetMinor: 1000, returnId: 'ret-1'},
    ],
  });

  assert.equal(statement.supplierId, 'sup-1');
  assert.equal(statement.asOfDate, '2026-12-11');
  assert.equal(statement.openingDueMinor, 0);
  assert.equal(statement.totalChargeMinor, 15000);
  assert.equal(statement.totalPaymentMinor, 3000);
  assert.equal(statement.totalApOffsetMinor, 1000);
  assert.equal(statement.closingDueMinor, 11000);
  assert.equal(statement.lineCount, 4);
  assert.deepEqual(statement.lines.map(l => ({seq:l.seq, kind:l.kind, sourceId:l.sourceId, debit:l.debitMinor, credit:l.creditMinor, running:l.runningDueMinor})), [
    {seq:1, kind:'PAYABLE_CHARGE', sourceId:'pb-1',   debit:10000, credit:0,    running:10000},
    {seq:2, kind:'SUPPLIER_PAYMENT', sourceId:'pay-1', debit:0,     credit:3000, running:7000},
    {seq:3, kind:'AP_OFFSET', sourceId:'alloc-1',     debit:0,     credit:1000, running:6000},
    {seq:4, kind:'PAYABLE_CHARGE', sourceId:'pb-2',   debit:5000,  credit:0,    running:11000},
  ]);
  assert.equal(statement.lines[1].method, 'CASH');
  assert.equal(statement.lines[1].reference, 'C-1');
  assert.equal(statement.lines[2].returnId, 'ret-1');
});

test('buildSupplierStatement orders same-day rows as charge then offset then payment', () => {
  const statement = buildSupplierStatement({
    supplierId: 'sup-1',
    payables: [{payableId: 'pb-1', eventDate: '2026-12-10', originalMinor: 5000}],
    payments: [{paymentId: 'pay-1', payableId: 'pb-1', eventDate: '2026-12-10', amountMinor: 2000}],
    allocations: [{allocationId: 'alloc-1', payableId: 'pb-1', eventDate: '2026-12-10', apOffsetMinor: 1000}],
  });
  assert.deepEqual(statement.lines.map(l => l.kind), ['PAYABLE_CHARGE','AP_OFFSET','SUPPLIER_PAYMENT']);
  assert.deepEqual(statement.lines.map(l => l.runningDueMinor), [5000, 4000, 2000]);
});

test('buildSupplierStatement supports opening balance and closes to zero', () => {
  const statement = buildSupplierStatement({
    supplierId: 'sup-1',
    openingDueMinor: 4000,
    payments: [{paymentId: 'pay-1', payableId: 'pb-old', eventDate: '2026-12-02', amountMinor: 4000}],
  });
  assert.equal(statement.openingDueMinor, 4000);
  assert.equal(statement.closingDueMinor, 0);
  assert.equal(statement.lines[0].runningDueMinor, 0);
});

test('buildSupplierStatement rejects rows after asOfDate', () => {
  assert.throws(() => buildSupplierStatement({
    supplierId: 'sup-1',
    asOfDate: '2026-12-01',
    payables: [{payableId: 'pb-1', eventDate: '2026-12-02', originalMinor: 100}],
  }), /SUPPLIER_STATEMENT_DATE_AFTER_AS_OF/);
});

test('buildSupplierStatement rejects unknown payable refs when payables are provided', () => {
  assert.throws(() => buildSupplierStatement({
    supplierId: 'sup-1',
    payables: [{payableId: 'pb-1', eventDate: '2026-12-01', originalMinor: 1000}],
    payments: [{paymentId: 'pay-1', payableId: 'pb-missing', eventDate: '2026-12-02', amountMinor: 100}],
  }), /SUPPLIER_STATEMENT_UNKNOWN_PAYABLE/);
});

test('buildSupplierStatement rejects negative running balance (over-settlement)', () => {
  assert.throws(() => buildSupplierStatement({
    supplierId: 'sup-1',
    payables: [{payableId: 'pb-1', eventDate: '2026-12-01', originalMinor: 1000}],
    payments: [{paymentId: 'pay-1', payableId: 'pb-1', eventDate: '2026-12-02', amountMinor: 1200}],
  }), /SUPPLIER_STATEMENT_INVALID_RUNNING_BALANCE/);
});

test('buildSupplierStatement rejects duplicate source rows and invalid inputs', () => {
  assert.throws(() => buildSupplierStatement({
    supplierId: 'sup-1',
    payables: [{payableId: 'pb-1', eventDate: '2026-12-01', originalMinor: 1000}],
    payments: [
      {paymentId: 'pay-1', payableId: 'pb-1', eventDate: '2026-12-02', amountMinor: 100},
      {paymentId: 'pay-1', payableId: 'pb-1', eventDate: '2026-12-03', amountMinor: 100},
    ],
  }), /SUPPLIER_STATEMENT_DUPLICATE_SOURCE/);

  assert.throws(() => buildSupplierStatement({
    supplierId: 'sup-1',
    payables: [{payableId: 'pb-1', eventDate: '2026-12-01', originalMinor: 1000}],
    allocations: [{allocationId: 'a1', payableId: 'pb-1', eventDate: '2026-12-02', apOffsetMinor: 0}],
  }), /SUPPLIER_STATEMENT_NON_POSITIVE_MINOR/);

  assert.throws(() => buildSupplierStatement({
    supplierId: '',
    payables: [],
  }), /SUPPLIER_STATEMENT_MISSING_ID:supplierId/);

  assert.throws(() => buildSupplierStatement({
    supplierId: 'sup-1',
    payables: [{payableId: 'pb-1', eventDate: '2026-2-01', originalMinor: 1000}],
  }), /SUPPLIER_STATEMENT_INVALID_DATE/);
});
