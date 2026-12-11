import {test} from 'node:test';
import assert from 'node:assert/strict';
import {
  authorizeBankTransferExecution,
  planBankTransferLegs,
  validateBankTransferProposal
} from '../src/treasury/bank-transfer-contract.ts';

const base = {
  fromAccountId: 'cash-acct-1',
  toAccountId: 'bank-acct-2',
  amountMinor: 12500,
  currency: 'BDT' as const,
  shopId: 'shop-1',
  requestedBy: 'user-req-1'
};

test('validateBankTransferProposal normalizes a proposed transfer', () => {
  const out = validateBankTransferProposal({
    ...base,
    fromAccountId: ' cash-acct-1 ',
    toAccountId: ' bank-acct-2 ',
    shopId: ' shop-1 ',
    requestedBy: ' user-req-1 '
  });
  assert.deepEqual(out, {
    fromAccountId: 'cash-acct-1',
    toAccountId: 'bank-acct-2',
    amountMinor: 12500,
    currency: 'BDT',
    shopId: 'shop-1',
    requestedBy: 'user-req-1',
    approvedBy: null,
    status: 'PROPOSED'
  });
});

test('validateBankTransferProposal marks approved when approvedBy is present', () => {
  const out = validateBankTransferProposal({...base, approvedBy: 'user-approver-2'});
  assert.equal(out.status, 'APPROVED');
  assert.equal(out.approvedBy, 'user-approver-2');
});

test('planBankTransferLegs returns two linked balanced legs (pure, no posting)', () => {
  const proposal = validateBankTransferProposal({...base, approvedBy: 'user-approver-2'});
  const legs = planBankTransferLegs(proposal);
  assert.deepEqual(legs, [
    {shopId: 'shop-1', accountId: 'cash-acct-1', direction: 'DEBIT', amountMinor: 12500, currency: 'BDT'},
    {shopId: 'shop-1', accountId: 'bank-acct-2', direction: 'CREDIT', amountMinor: 12500, currency: 'BDT'}
  ]);
  assert.equal(legs[0].amountMinor, legs[1].amountMinor);
});

test('authorizeBankTransferExecution returns execution intent only for approved proposal', () => {
  const intent = authorizeBankTransferExecution({...base, approvedBy: 'user-approver-2'});
  assert.equal(intent.kind, 'INTERNAL_BANK_TRANSFER');
  assert.equal(intent.approvedBy, 'user-approver-2');
  assert.equal(intent.legs.length, 2);
});

test('fails closed on unapproved execution', () => {
  assert.throws(() => authorizeBankTransferExecution(base), /BANK_TRANSFER_UNAPPROVED_EXECUTION/);
  assert.throws(() => authorizeBankTransferExecution({...base, approvedBy: null}), /BANK_TRANSFER_UNAPPROVED_EXECUTION/);
  assert.throws(() => authorizeBankTransferExecution({...base, approvedBy: '   '}), /BANK_TRANSFER_INVALID_APPROVED_BY/);
});

test('fails closed on same account', () => {
  assert.throws(() => validateBankTransferProposal({...base, toAccountId: 'cash-acct-1'}), /BANK_TRANSFER_SAME_ACCOUNT/);
  assert.throws(() => validateBankTransferProposal({...base, fromAccountId: ' same ', toAccountId: 'same'}), /BANK_TRANSFER_SAME_ACCOUNT/);
});

test('fails closed on missing shop', () => {
  assert.throws(() => validateBankTransferProposal({...base, shopId: ''}), /BANK_TRANSFER_INVALID_SHOP_ID/);
  assert.throws(() => validateBankTransferProposal({...base, shopId: '   '}), /BANK_TRANSFER_INVALID_SHOP_ID/);
  assert.throws(() => validateBankTransferProposal({...base, shopId: undefined as unknown as string}), /BANK_TRANSFER_INVALID_SHOP_ID/);
});

test('fails closed on non-integer or non-positive amount', () => {
  assert.throws(() => validateBankTransferProposal({...base, amountMinor: 0}), /BANK_TRANSFER_INVALID_AMOUNT_MINOR/);
  assert.throws(() => validateBankTransferProposal({...base, amountMinor: -1}), /BANK_TRANSFER_INVALID_AMOUNT_MINOR/);
  assert.throws(() => validateBankTransferProposal({...base, amountMinor: 10.5}), /BANK_TRANSFER_INVALID_AMOUNT_MINOR/);
  assert.throws(() => validateBankTransferProposal({...base, amountMinor: Number.NaN}), /BANK_TRANSFER_INVALID_AMOUNT_MINOR/);
  assert.throws(() => validateBankTransferProposal({...base, amountMinor: Number.POSITIVE_INFINITY}), /BANK_TRANSFER_INVALID_AMOUNT_MINOR/);
});

test('fails closed on invalid currency or missing actors/accounts', () => {
  assert.throws(() => validateBankTransferProposal({...base, currency: 'USD' as unknown as 'BDT'}), /BANK_TRANSFER_INVALID_CURRENCY/);
  assert.throws(() => validateBankTransferProposal({...base, fromAccountId: ''}), /BANK_TRANSFER_INVALID_FROM_ACCOUNT_ID/);
  assert.throws(() => validateBankTransferProposal({...base, toAccountId: ''}), /BANK_TRANSFER_INVALID_TO_ACCOUNT_ID/);
  assert.throws(() => validateBankTransferProposal({...base, requestedBy: ''}), /BANK_TRANSFER_INVALID_REQUESTED_BY/);
});

test('fails closed on self-approval', () => {
  assert.throws(() => authorizeBankTransferExecution({...base, requestedBy: 'user-1', approvedBy: 'user-1'}), /BANK_TRANSFER_SELF_APPROVAL_FORBIDDEN/);
});
