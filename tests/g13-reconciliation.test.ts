import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {g13Import,g13Match,g13Reversal,evaluateG13Match,statementDigest} from '../src/retail/g13-reconciliation-contract.js';

const bankLine={reference:' BANK-R-123 ',direction:'IN' as const,entryKind:'POSTED' as const,
  reversesReference:null,amountMinor:'10001',settledOn:'2026-11-11'};
const invoice={kind:'INVOICE_PAYMENT' as const,id:randomUUID(),method:'MANUAL_BANK' as const,
  reference:'bank-r-123',amountMinor:'10001',eventOn:'2026-11-10'};
test('G13: exact poisha, bank/manual labels and cross-date evidence without verified provider claim',()=>{
  const r=evaluateG13Match(bankLine,'BANK',invoice);
  assert.equal(r.eligible,true);
  assert.equal(r.reason,'MATCH');
  assert.equal(r.crossDate,true);
  assert.equal(r.providerVerified,false);
  assert.equal(evaluateG13Match({...bankLine,amountMinor:'10002'},'BANK',invoice).reason,'AMOUNT_MISMATCH');
  assert.equal(evaluateG13Match(bankLine,'BANK',{...invoice,amountMinor:'10.5'}).reason,'AMOUNT_MISMATCH');
  assert.equal(evaluateG13Match(bankLine,'BANK',{...invoice,amountMinor:'9007199254740992'}).reason,'AMOUNT_MISMATCH');
  assert.equal(evaluateG13Match({...bankLine,amountMinor:'0'},'BANK',invoice).reason,'AMOUNT_MISMATCH');
  assert.equal(evaluateG13Match(bankLine,'MOBILE',invoice).reason,'RAIL_MISMATCH');
  assert.equal(evaluateG13Match(bankLine,'BANK',{...invoice,method:'CASH'}).reason,'RAIL_MISMATCH');
  assert.equal(evaluateG13Match(bankLine,'BANK',{...invoice,reference:null}).reason,'REFERENCE_MISSING');
  assert.equal(evaluateG13Match(bankLine,'BANK',{...invoice,reference:'another'}).reason,'REFERENCE_MISMATCH');
  assert.equal(evaluateG13Match(bankLine,'BANK',invoice,true).reason,'DUPLICATE_REFERENCE');
  assert.equal(evaluateG13Match({...bankLine,entryKind:'REVERSAL',reversesReference:'BANK-R-123'},
    'BANK',invoice).reason,'REVERSAL');
});
test('G13: outflows, refunds, supplier AP and supplier refund are not bank cash balance',()=>{
  const refund={...invoice,kind:'REFUND_RECORD' as const,eventOn:'2026-11-01'};
  const outbound={...bankLine,direction:'OUT' as const};
  assert.equal(evaluateG13Match(outbound,'BANK',refund).eligible,true);
  assert.equal(evaluateG13Match(bankLine,'BANK',refund).reason,'DIRECTION_MISMATCH');
  assert.equal(evaluateG13Match(outbound,'BANK',{...refund,kind:'EXPENSE_PAYMENT'}).eligible,true);
  assert.equal(evaluateG13Match(outbound,'BANK',{...refund,kind:'SUPPLIER_PAYMENT'}).eligible,true);
  assert.equal(evaluateG13Match(bankLine,'BANK',{...invoice,kind:'SUPPLIER_REFUND_RECEIPT'}).eligible,true);
  assert.equal(evaluateG13Match(bankLine,'BANK',{...invoice,eventOn:null}).crossDate,false);
});
test('G13: bounded import schema, strict fields and unverified statement digest',()=>{
  const imported={
    providerCode:'BKASH',rail:'MOBILE' as const,accountLabel:'Manual Store 1',
    periodStart:'2026-11-01',periodEnd:'2026-11-30',
    lines:[{...bankLine,amountMinor:'9007199254740991'}]
  };
  const parsed=g13Import.parse(imported);
  assert.equal(statementDigest(parsed),statementDigest(g13Import.parse(imported)));
  assert.match(statementDigest(parsed),/^[a-f0-9]{64}$/);
  assert.equal(g13Import.safeParse({...imported,currency:'BDT',providerVerified:true}).success,false);
  assert.equal(g13Import.safeParse({...imported,lines:[{...bankLine,amountMinor:'9007199254740992'}]}).success,false);
  assert.equal(g13Import.safeParse({...imported,lines:[{...bankLine,amountMinor:'1.01'}]}).success,false);
  assert.equal(g13Import.safeParse({...imported,periodStart:'2026-11-31'}).success,false);
  assert.equal(g13Import.safeParse({...imported,periodEnd:'2026-11-08'}).success,false);
  assert.equal(g13Import.safeParse({...imported,lines:[{...bankLine,entryKind:'REVERSAL',reversesReference:null}]}).success,false);
  assert.equal(g13Import.safeParse({...imported,lines:[{...bankLine,settledOn:'2026-12-01'}]}).success,false);
  assert.equal(g13Import.safeParse({...imported,lines:[]}).success,false);
});
test('G13: forged webhook flags and empty review reasons rejected by strict contract',()=>{
  const body={
    statementLineId:randomUUID(),sourceKind:'INVOICE_PAYMENT',sourceId:randomUUID(),
    amountMinor:'10001',reviewReason:'Matched manually with statement reference'
  };
  assert.equal(g13Match.safeParse(body).success,true);
  assert.equal(g13Match.safeParse({...body,providerVerified:true}).success,false);
  assert.equal(g13Match.safeParse({...body,webhookSignature:'forged'}).success,false);
  assert.equal(g13Match.safeParse({...body,amountMinor:'0'}).success,false);
  assert.equal(g13Match.safeParse({...body,reviewReason:'ok'}).success,false);
  assert.equal(g13Reversal.safeParse({reviewReason:'Operator source review failed'}).success,true);
  assert.equal(g13Reversal.safeParse({reviewReason:'x',providerSettled:true}).success,false);
});
