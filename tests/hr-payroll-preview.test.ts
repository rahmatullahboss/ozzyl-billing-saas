import {test} from 'node:test';
import assert from 'node:assert/strict';
import {buildClassifiedPayrollPreview,buildPayrollPreview,parsePayrollMinor,parsePayrollTaka,formatPayrollTaka,MAX_PAYROLL_COMPONENT_MINOR} from '../shared/hr-payroll-preview.ts';
const base={period:'2026-12',baseSalaryMinor:1000000,additionalEarningsMinor:150000,deductionsMinor:50000};
test('manual hypothetical payroll conserves gross and net, no posting',()=>{
  const p=buildPayrollPreview(base);
  assert.equal(p.grossMinor,1150000);
  assert.equal(p.estimatedNetMinor,1100000);
  assert.equal(p.postingAllowed,false);
  assert.equal(p.glCertified,false);
});
test('missing base salary is unknown, not zero',()=>{
  assert.throws(()=>buildPayrollPreview({...base,baseSalaryMinor:undefined}),/BASE_SALARY_NOT_CONFIGURED/);
});
test('explicit zero amounts are allowed',()=>{
  assert.equal(buildPayrollPreview({...base,baseSalaryMinor:0,additionalEarningsMinor:0,deductionsMinor:0}).estimatedNetMinor,0);
});
test('deductions may equal gross but not exceed it',()=>{
  assert.equal(buildPayrollPreview({...base,deductionsMinor:1150000}).estimatedNetMinor,0);
  assert.throws(()=>buildPayrollPreview({...base,deductionsMinor:1150001}),/DEDUCTIONS_EXCEED_GROSS/);
});
test('maximum bounded integer components remain exact',()=>{
  const p=buildPayrollPreview({...base,baseSalaryMinor:MAX_PAYROLL_COMPONENT_MINOR,additionalEarningsMinor:MAX_PAYROLL_COMPONENT_MINOR,deductionsMinor:1});
  assert.equal(p.estimatedNetMinor,1999999999999);
});
test('rejects fractional, negative, nonfinite and overbound inputs',()=>{
  for(const amount of [-1,1.5,Infinity,NaN,MAX_PAYROLL_COMPONENT_MINOR+1]) {
    for(const key of ['baseSalaryMinor','additionalEarningsMinor','deductionsMinor'] as const)
      assert.throws(()=>buildPayrollPreview({...base,[key]:amount}),/INVALID_PAYROLL_AMOUNT/);
  }
});
test('rejects invalid periods',()=>{
  for(const period of ['','2026-00','2026-13','2026-1','2026-12-01','1899-12'])
    assert.throws(()=>buildPayrollPreview({...base,period}),/INVALID_PAYROLL_PERIOD/);
});
test('manual minor-unit parsing rejects blanks, fractions, exponent and unsafe values',()=>{
  for(const value of ['',' ','-1','1.2','1e3','1000000000001','9007199254740992'])
    assert.throws(()=>parsePayrollMinor(value),/INVALID_PAYROLL_AMOUNT/);
  assert.equal(parsePayrollMinor('0'),0);
  assert.equal(parsePayrollMinor('1000000000000'),MAX_PAYROLL_COMPONENT_MINOR);
});
test('taka entry converts exactly to minor units without floating point rounding',()=>{
 assert.equal(parsePayrollTaka('1234.56'),123456);
 assert.equal(parsePayrollTaka('0.1'),10);
 assert.equal(parsePayrollTaka('0'),0);
 assert.equal(parsePayrollTaka('10000000000.00'),MAX_PAYROLL_COMPONENT_MINOR);
 assert.equal(formatPayrollTaka(123456),'1234.56');
 assert.equal(formatPayrollTaka(1),'0.01');
 for(const v of ['','-1','1.001','1e3','10000000000.01','1,000'])assert.throws(()=>parsePayrollTaka(v));
});

const classified={period:'2026-12',baseSalaryMinor:1000000,additionalEarningsMinor:150000,
 otherDeductionsMinor:10000,taxWithholdingMinor:20000,statutoryDeductionMinor:30000,advanceRecoveryMinor:40000};
test('manual classifications reconcile to the existing gross/net calculation exactly once',()=>{
 const p=buildClassifiedPayrollPreview(classified);
 assert.equal(p.deductionsMinor,100000);assert.equal(p.estimatedNetMinor,1050000);
 assert.equal(p.postingAllowed,false);assert.equal(p.glCertified,false);
 assert.equal(p.statutoryCertified,false);assert.equal(p.advanceBalanceVerified,false);
});
test('classification rejects missing, unsafe, fractional and negative components',()=>{
 for(const key of ['otherDeductionsMinor','taxWithholdingMinor','statutoryDeductionMinor','advanceRecoveryMinor'] as const)
  for(const amount of [undefined,-1,0.1,NaN,Infinity,MAX_PAYROLL_COMPONENT_MINOR+1])
   assert.throws(()=>buildClassifiedPayrollPreview({...classified,[key]:amount}),/INVALID_PAYROLL_AMOUNT/);
});
test('classified aggregate must fit existing deduction bound and gross',()=>{
 assert.throws(()=>buildClassifiedPayrollPreview({...classified,taxWithholdingMinor:MAX_PAYROLL_COMPONENT_MINOR}),/INVALID_PAYROLL_AMOUNT/);
 assert.throws(()=>buildClassifiedPayrollPreview({...classified,advanceRecoveryMinor:1150000}),/DEDUCTIONS_EXCEED_GROSS/);
 assert.equal(buildClassifiedPayrollPreview({...classified,advanceRecoveryMinor:1090000}).estimatedNetMinor,0);
});
test('explicit zero classified amounts do not invent a legal obligation or balance',()=>{
 const p=buildClassifiedPayrollPreview({...classified,otherDeductionsMinor:0,taxWithholdingMinor:0,statutoryDeductionMinor:0,advanceRecoveryMinor:0});
 assert.equal(p.estimatedNetMinor,1150000);assert.equal(p.statutoryCertified,false);
});

 test('employer contribution changes cost but never employee net',()=>{const input={period:'2026-12',baseSalaryMinor:100000,additionalEarningsMinor:0,otherDeductionsMinor:0,taxWithholdingMinor:0,statutoryDeductionMinor:8000,advanceRecoveryMinor:0,employerContributionMinor:8000};const p=buildClassifiedPayrollPreview(input);assert.equal(p.estimatedNetMinor,92000);assert.equal(p.deductionsMinor,8000);assert.equal(p.employerCostMinor,108000);assert.throws(()=>buildClassifiedPayrollPreview({...input,employerContributionMinor:-1}));});
