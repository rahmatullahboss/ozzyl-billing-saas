import {test,expect} from '@playwright/test';
test('draft, exact approval readback and isolated print statement',async({page})=>{
 let row:any=null,writes=0;
 await page.route('**/api/shops/**/hr/payroll**',async route=>{
  const request=route.request(),url=new URL(request.url());
  if(request.method()==='GET')return route.fulfill({json:{shopId:'shop-a',employeeId:'emp-a',period:'2026-12',record:row,canReopen:row?.status==='APPROVED'}});
  const v=request.postDataJSON(),approve=url.pathname.endsWith('/approve');
  expect(v.expectedRevision).toBe(row?.revision??0);
  if(approve){expect(Object.keys(v).sort()).toEqual(['employeeId','expectedRevision','period','reason','requestId'].sort());}
  const correction=url.pathname.endsWith('/correction');const amounts=approve||correction?row:v;
   if(correction){expect(v.approvedId).toBe(row.id);expect(v.confirmedUnlinked).toBe(true);}
  row={...v,id:'row-'+(++writes),shopId:'shop-a',revision:v.expectedRevision+1,status:approve?'APPROVED':'DRAFT',employeeName:'Synthetic employee',baseSalaryMinor:amounts.baseSalaryMinor,additionalEarningsMinor:amounts.additionalEarningsMinor,deductionsMinor:amounts.deductionsMinor,grossMinor:amounts.baseSalaryMinor+amounts.additionalEarningsMinor,netMinor:amounts.baseSalaryMinor+amounts.additionalEarningsMinor-amounts.deductionsMinor,createdAt:'2026-12-13T00:00:00Z',actorId:'owner-a',correctsId:correction?v.approvedId:null,paid:false,postingAllowed:false};
  return route.fulfill({json:row});
 });
 await page.goto('/browser-tests/hr-payroll-register-fixture.html');
 await page.getByRole('button',{name:'Monthly payroll register',exact:true}).click();
 await page.getByRole('combobox',{name:'Payroll employee'}).selectOption('emp-a');
 await page.getByLabel('Payroll register month').fill('2026-12');
 await page.getByRole('button',{name:'Load payroll'}).click();
 await page.getByRole('button',{name:'Use current base as suggestion'}).click();
 await page.getByLabel('Monthly earnings (৳)').fill('500.25');
 await page.getByLabel('Monthly deductions (৳)').fill('100.25');
 await page.getByLabel('Payroll review reason').fill('Reviewed monthly amounts');
 await page.getByRole('button',{name:'Save payroll draft'}).click();
 await expect(page.getByText('Status: DRAFT · Revision 1')).toBeVisible();
 await page.getByLabel('Payroll review reason').fill('Final review');
 await page.getByLabel('Monthly earnings (৳)').fill('501');
 await expect(page.getByRole('button',{name:'Approve and lock'})).toBeDisabled();
 await page.getByLabel('Monthly earnings (৳)').fill('500.25');
 await page.getByRole('button',{name:'Approve and lock'}).click();
 await page.getByRole('button',{name:'Confirm approval'}).click();
 await expect(page.getByText('Status: APPROVED · Revision 2')).toBeVisible();
 await expect(page.getByLabel('Reviewed base salary (৳)')).toBeDisabled();
 const [popup]=await Promise.all([page.waitForEvent('popup'),page.getByRole('button',{name:'Print approved statement'}).click()]);
 await expect(popup.getByRole('heading',{name:'Approved Payroll Statement'})).toBeVisible();
 await expect(popup.getByText('Synthetic shop',{exact:true})).toBeVisible();
 await expect(popup.getByText('BDT 10400.00',{exact:true})).toBeVisible();
 await expect(popup.getByText(/This statement does not certify payment/)).toBeVisible();
 expect(writes).toBe(2);
 await popup.close();await page.getByRole('button',{name:'Correct unlinked payroll'}).click();
 await page.getByLabel('Correction reason').fill('Correct reviewed salary');await page.getByRole('button',{name:'Confirm payroll correction'}).click();
 await expect(page.getByText('Status: DRAFT · Revision 3')).toBeVisible();await expect(page.getByLabel('Reviewed base salary (৳)')).toBeEnabled();expect(writes).toBe(3);
});

test('staff commission reviewed source and verified payroll readback',async({page})=>{
 let row:any={id:'draft-a',shopId:'shop-a',employeeId:'emp-a',period:'2026-12',revision:1,requestId:'first',status:'DRAFT',employeeName:'Synthetic employee',baseSalaryMinor:1000000,additionalEarningsMinor:20000,deductionsMinor:0,grossMinor:1020000,netMinor:1020000,reason:'Reviewed',actorId:'owner-a',createdAt:'2026-12-13T00:00:00Z',paid:false,postingAllowed:false};
 const review={shopId:'shop-a',employeeId:'emp-a',period:'2026-12',cashierUserId:'cashier-a',targetMinor:'1000000',rateBps:500,basis:'ABOVE_TARGET',eligibleMinor:'1500000',eligibleCount:2,commissionMinor:'25000',sourceDigest:'1'.repeat(64),previewDigest:'2'.repeat(64),sourcePolicy:'FULLY_PAID_IMMEDIATE_NO_RETURNS_V1'};
 let applied=0;
 await page.route('**/api/shops/**/hr/payroll**',async route=>{
  const req=route.request(),url=new URL(req.url());
  if(req.method()==='GET')return route.fulfill({json:{shopId:'shop-a',employeeId:'emp-a',period:'2026-12',record:row,canReopen:false}});
  const v=req.postDataJSON();
  if(url.pathname.endsWith('/commission/preview')){expect(v.targetMinor).toBe(1000000);expect(v.rateBps).toBe(500);return route.fulfill({json:review});}
  expect(url.pathname.endsWith('/commission')).toBe(true);expect(v.previewDigest).toBe(review.previewDigest);expect(v.otherEarningsMinor).toBe(20000);expect(v.confirmedAttribution).toBe(true);expect(v.expectedRevision).toBe(1);applied++;
  row={...row,id:'draft-b',revision:2,requestId:v.requestId,reason:v.reason,commissionApplied:true,commissionReview:review,additionalEarningsMinor:45000,grossMinor:1045000,netMinor:1045000};return route.fulfill({json:row});
 });
 await page.goto('/browser-tests/hr-payroll-register-fixture.html');
 await page.getByRole('button',{name:'Monthly payroll register',exact:true}).click();
 await page.getByLabel('Payroll employee').selectOption('emp-a');await page.getByLabel('Payroll register month').fill('2026-12');await page.getByRole('button',{name:'Load payroll'}).click();
 await page.getByRole('button',{name:'Staff commission',exact:true}).click();await page.getByLabel('Sales target (৳)').fill('10000');await page.getByLabel('Commission rate (%)').fill('5');
 await page.getByRole('button',{name:'Review eligible sales'}).click();await expect(page.getByText('Eligible invoices 2 · Sales ৳15000.00 · Commission ৳250.00')).toBeVisible();
 const apply=page.getByRole('button',{name:'Apply reviewed commission to draft'});await expect(apply).toBeDisabled();await page.getByLabel('Commission review reason').fill('Owner checked sales');await page.getByRole('checkbox',{name:/Cashier attribution/}).check();await apply.click();
 await expect(page.getByText('Status: DRAFT · Revision 2')).toBeVisible();await expect(page.getByLabel('Monthly earnings (৳)')).toHaveValue('450.00');expect(applied).toBe(1);
});
test('effective salary schedule save and explicit payroll suggestion',async({page})=>{
 let plan:any=null,writes=0;
 await page.route('**/api/shops/**/hr/payroll**',async route=>{
 const req=route.request(),url=new URL(req.url());
 if(url.pathname.endsWith('/salary-plan')){
  if(req.method()==='GET')return route.fulfill({json:{shopId:'shop-a',employeeId:'emp-a',period:'2026-12',effective:plan,expectedRevision:plan?.revision??0,canChange:true,nextEffectiveMonth:null,history:plan?[plan]:[],historyTruncated:false}});
  const v=req.postDataJSON();expect(v.expectedRevision).toBe(0);expect(v.period).toBe('2026-12');expect(v.baseSalaryMinor).toBe(1250000);writes++;
  plan={...v,id:'salary-a',shopId:'shop-a',effectiveMonth:v.period,revision:1,actorId:'owner-a',createdAt:'2026-12-13T00:00:00Z'};
  return route.fulfill({json:plan});
 }
 return route.fulfill({json:{shopId:'shop-a',employeeId:'emp-a',period:'2026-12',record:null,canReopen:false}});
 });
 await page.goto('/browser-tests/hr-payroll-register-fixture.html');
 await page.getByRole('button',{name:'Monthly payroll register',exact:true}).click();
 await page.getByLabel('Payroll employee').selectOption('emp-a');await page.getByLabel('Payroll register month').fill('2026-12');await page.getByRole('button',{name:'Load payroll'}).click();
 await page.getByRole('button',{name:'Salary schedule',exact:true}).click();await page.getByRole('button',{name:'Load effective salary'}).click();
 await expect(page.getByText('No reviewed salary schedule for this month')).toBeVisible();
 await page.getByLabel('Effective base salary (৳)').fill('12500');await page.getByLabel('Salary change reason').fill('Owner approved salary change');
 const save=page.getByRole('button',{name:'Save salary schedule'});await expect(save).toBeDisabled();await page.getByRole('checkbox',{name:/এই মাস থেকে/}).check();await save.click();
 await expect(page.getByText('Effective base ৳12500.00 since 2026-12 · Revision 1')).toBeVisible();
 await page.getByRole('button',{name:'Use effective salary in payroll'}).click();await expect(page.getByLabel('Reviewed base salary (৳)')).toHaveValue('12500.00');expect(writes).toBe(1);
});

test('classified deductions saved, read back, immutable on approval and not net-only payable',async({page})=>{
 let row:any=null,writes=0;
 const breakdown={otherDeductionsMinor:1000,taxWithholdingMinor:20000,statutoryDeductionMinor:3000,advanceRecoveryMinor:10000,employerContributionMinor:3000};
 await page.route('**/api/shops/**/hr/payroll**',async route=>{
  const req=route.request(),url=new URL(req.url());
  if(req.method()==='GET')return route.fulfill({json:{shopId:'shop-a',employeeId:'emp-a',period:'2026-12',record:row,canReopen:row?.status==='APPROVED'}});
  const v=req.postDataJSON(),approve=url.pathname.endsWith('/approve');
  expect(v.expectedRevision).toBe(row?.revision??0);
  if(!approve){expect(v.deductionBreakdown).toEqual(breakdown);expect(v.deductionsMinor).toBe(34000);}
  else expect(v.deductionBreakdown).toBeUndefined();
  const a=approve?row:v;
  row={...v,id:'row-'+(++writes),shopId:'shop-a',revision:v.expectedRevision+1,status:approve?'APPROVED':'DRAFT',employeeName:'Synthetic employee',baseSalaryMinor:a.baseSalaryMinor,additionalEarningsMinor:a.additionalEarningsMinor,deductionsMinor:a.deductionsMinor,deductionBreakdown:a.deductionBreakdown,grossMinor:a.baseSalaryMinor+a.additionalEarningsMinor,netMinor:a.baseSalaryMinor+a.additionalEarningsMinor-a.deductionsMinor,createdAt:'2026-12-13T00:00:00Z',actorId:'owner-a',paid:false,postingAllowed:false};
  return route.fulfill({json:row});
 });
 await page.goto('/browser-tests/hr-payroll-register-fixture.html');
 await page.getByRole('button',{name:'Monthly payroll register',exact:true}).click();
 await page.getByLabel('Payroll employee').selectOption('emp-a');
 await page.getByLabel('Payroll register month').fill('2026-12');
 await page.getByRole('button',{name:'Load payroll'}).click();
 await page.getByRole('button',{name:'Use current base as suggestion'}).click();
 await page.getByRole('checkbox',{name:'Classify reviewed deductions'}).check();
 await page.getByLabel('Other deductions (৳)').fill('10');
 await page.getByLabel('Tax withholding (৳)').fill('200');
 await page.getByLabel('Statutory contribution (৳)').fill('30');
 await page.getByLabel('Advance recovery (৳)').fill('100');
 await page.getByLabel('Employer contribution (৳; not deducted)').fill('30');
 await page.getByLabel('Payroll review reason').fill('Reviewed classified amounts');
 await expect(page.getByText('Gross ৳10000.00 · Net ৳9660.00')).toBeVisible();
 await page.getByRole('button',{name:'Save payroll draft'}).click();
 await expect(page.getByText('Status: DRAFT · Revision 1')).toBeVisible();
 await expect(page.getByRole('checkbox',{name:'Classify reviewed deductions'})).toBeDisabled();
 await expect(page.getByLabel('Tax withholding (৳)')).toHaveValue('200.00');
 await page.getByLabel('Payroll review reason').fill('Final reviewed classification');
 await page.getByRole('button',{name:'Approve and lock'}).click();
 await page.getByRole('button',{name:'Confirm approval'}).click();
 await expect(page.getByText('Status: APPROVED · Revision 2')).toBeVisible();
 await expect(page.getByLabel('Advance recovery (৳)')).toBeDisabled();
 await expect(page.getByLabel('Employer contribution (৳; not deducted)')).toBeDisabled();await expect(page.getByLabel('Employer contribution (৳; not deducted)')).toHaveValue('30.00');
 await expect(page.getByText('Classified liabilities use the reviewed HR financial journal below, not net-only Expense.')).toBeVisible();
 expect(writes).toBe(2);
});

test('HR advance ledger posts reviewed journal and verifies readback',async({page})=>{
 const events:any[]=[];let confirmations=0;
 const balances={advanceMinor:'0',salaryPaidMinor:'0',taxRemittedMinor:'0',statRemittedMinor:'0',accrualId:null};
 const reviewDigest='b'.repeat(64);
 await page.route('**/api/shops/**/hr/payroll**',async route=>{
 const req=route.request(),url=new URL(req.url());
 if(url.pathname.endsWith('/classified-finance/review')){
  const command=req.postDataJSON();expect(command.kind).toBe('ADVANCE_ISSUE');expect(command.amountMinor).toBe(50000);expect(command.reference).toBe('ADV-RECEIPT');
  return route.fulfill({json:{shopId:'shop-a',command:{...command,payrollId:null,originalEventId:null},sourceKind:'HR_ADVANCE_DISBURSEMENT',amountMinor:'50000',lines:[{lineId:'advance-receivable',accountId:'asset',accountRevision:'1',side:'DEBIT',amountMinor:'50000'},{lineId:'recorded-clearing',accountId:'cash',accountRevision:'1',side:'CREDIT',amountMinor:'50000'}],sourceDigest:'a'.repeat(64),reviewDigest,moneyMovement:false,statutoryCertified:false}});
 }
 if(url.pathname.endsWith('/classified-finance')){
  if(req.method()==='GET')return route.fulfill({json:{shopId:'shop-a',employeeId:'emp-a',payrollId:null,balances,events,moneyMovement:false,statutoryCertified:false}});
  const v=req.postDataJSON();expect(v.reviewDigest).toBe(reviewDigest);expect(v.confirmedSourceAndOpeningOverlap).toBe(true);confirmations++;
  events.push({id:v.requestId,kind:v.kind,payrollId:null,reversesId:null,effectiveDay:v.effectiveDay,amountMinor:'50000',method:v.method,reference:v.reference,journalId:'journal-1',reason:v.reason,reversed:false});
  balances.advanceMinor='50000';return route.fulfill({json:{shopId:'shop-a',eventId:v.requestId,journalId:'journal-1',receiptDigest:'c'.repeat(64),reviewDigest,exactReplay:false,moneyMovement:false}});
 }
 return route.fulfill({json:{shopId:'shop-a',employeeId:'emp-a',period:'2026-12',record:null,canReopen:false}});
 });
 await page.goto('/browser-tests/hr-payroll-register-fixture.html');
 await page.getByRole('button',{name:'Monthly payroll register',exact:true}).click();
 await page.getByLabel('Payroll employee').selectOption('emp-a');
 await page.getByLabel('Payroll register month').fill('2026-12');
 await page.getByRole('button',{name:'Load payroll'}).click();
 await page.getByRole('button',{name:'HR financial ledger',exact:true}).click();
 await expect(page.getByText('Advance outstanding: ৳0.00')).toBeVisible();
 await page.getByLabel('HR financial date').fill('2026-12-01');
 await page.getByLabel('HR financial amount (৳)').fill('500');
 await page.getByLabel('External receipt reference').fill('ADV-RECEIPT');
 await page.getByRole('button',{name:'Review HR financial journal'}).click();
 await expect(page.getByText('৳500.00 · HR_ADVANCE_DISBURSEMENT')).toBeVisible();
 const post=page.getByRole('button',{name:'Post reviewed HR financial journal'});
 await expect(post).toBeDisabled();await page.getByLabel('HR financial review reason').fill('Reviewed cash receipt');
 await page.getByRole('checkbox',{name:/উৎস ও opening overlap/}).check();await post.click();
 await expect(page.getByText('Advance outstanding: ৳500.00')).toBeVisible();
 await expect(page.getByText(/Reviewed financial journal সংরক্ষিত/)).toBeVisible();
 await expect(page.getByText('ADV-RECEIPT')).toBeVisible();expect(confirmations).toBe(1);
});

test('partial linked payroll reversal verifies return evidence and unlocks correction',async({page})=>{
 const row={id:'row-a',shopId:'shop-a',employeeId:'emp-a',period:'2026-12',revision:2,requestId:'original',status:'APPROVED',employeeName:'Synthetic employee',baseSalaryMinor:100000,additionalEarningsMinor:0,deductionsMinor:0,grossMinor:100000,netMinor:100000,reason:'Approved',actorId:'owner-a',createdAt:'2026-12-13T00:00:00Z',paid:false,postingAllowed:false};
 const payments=[{id:'pay-a',expenseId:'expense-a',amountMinor:20000,method:'CASH',paidOn:'2026-12-03',reference:null}];
 const sources=[{journalId:'journal-payment',receiptDigest:'a'.repeat(64),amountMinor:'20000'},{journalId:'journal-expense',receiptDigest:'b'.repeat(64),amountMinor:'100000'}];
 const journals=sources.map((s,i)=>({journalId:'reversal-'+i,originalJournalId:s.journalId,receiptDigest:'c'.repeat(64)}));
 let reversed=false,requestId='',writes=0;
 await page.route('**/api/shops/**/hr/payroll**',async route=>{
 const req=route.request(),url=new URL(req.url());
 if(url.pathname.endsWith('/expense'))return route.fulfill({json:{shopId:'shop-a',payrollId:row.id,employeeId:row.employeeId,period:row.period,netMinor:100000,grossMinor:100000,deductionsMinor:0,link:{expense:{id:'expense-a',title:'Salary',spentOn:'2026-12-01',status:'ACTIVE',paymentStatus:'PARTIAL',amountMinor:100000,paidMinor:20000,dueMinor:80000},payments,audit:[],deductionTreatment:'NONE',reviewReason:'Reviewed',reversed},canLink:false,categories:[],candidates:[],candidatesTruncated:false,glCertified:false,glBlocker:'PAYROLL_GL_EXPLICIT_REVIEW_REQUIRED'}});
 if(url.pathname.endsWith('/legacy-reversal/review')){
  const v=req.postDataJSON();expect(v.returns).toEqual([{paymentId:'pay-a',method:'CASH',amountMinor:'20000',reference:'RETURN-A'}]);
  return route.fulfill({json:{shopId:'shop-a',payrollId:row.id,expenseId:'expense-a',effectiveDay:v.effectiveDay,amountMinor:'100000',returnedMinor:'20000',returns:v.returns,sources,reviewDigest:'d'.repeat(64),moneyMovement:false}});
 }
 if(url.pathname.endsWith('/legacy-reversal')){
  if(req.method()!=='GET'){const v=req.postDataJSON();expect(v.confirmedActualReturn).toBe(true);expect(v.reviewDigest).toBe('d'.repeat(64));requestId=v.requestId;reversed=true;writes++;}
  return route.fulfill({json:{shopId:'shop-a',payrollId:row.id,requestId,journals,reversed,moneyMovement:false}});
 }
 return route.fulfill({json:{shopId:'shop-a',employeeId:'emp-a',period:'2026-12',record:row,canReopen:reversed}});
 });
 await page.goto('/browser-tests/hr-payroll-register-fixture.html');
 await page.getByRole('button',{name:'Monthly payroll register',exact:true}).click();await page.getByLabel('Payroll employee').selectOption('emp-a');await page.getByLabel('Payroll register month').fill('2026-12');await page.getByRole('button',{name:'Load payroll'}).click();
 await page.getByRole('button',{name:'Salary expense & payment',exact:true}).click();
 await page.getByRole('button',{name:'Review linked payroll reversal'}).click();
 await page.getByLabel('Reversal date').fill('2026-12-13');
 const prepare=page.getByRole('button',{name:'Review original journals'});await expect(prepare).toBeDisabled();
 await page.getByLabel('Return receipt pay-a').fill('RETURN-A');await prepare.click();
 await expect(page.getByText('2 original journals verified. Expense reversal ৳1000.00, returned cash ৳200.00.')).toBeVisible();
 const post=page.getByRole('button',{name:'Confirm linked payroll reversal'});await expect(post).toBeDisabled();
 await page.getByLabel('Reversal reason').fill('Cash return verified');await page.getByRole('checkbox',{name:/সব মূল payment/}).check();await post.click();
 await expect(page.getByText(/Financial reversal recorded/)).toBeVisible();await expect(page.getByRole('button',{name:'Correct unlinked payroll'})).toBeVisible();
 await expect(page.getByRole('button',{name:'Record salary payment'})).toHaveCount(0);expect(writes).toBe(1);
});

test('Bangladesh reference tax and verified matched scheme never change existing tax silently',async({page})=>{
 await page.route('**/api/shops/**/hr/payroll**',async route=>route.fulfill({json:{shopId:'shop-a',employeeId:'emp-a',period:'2026-12',record:null,canReopen:false}}));
 await page.goto('/browser-tests/hr-payroll-register-fixture.html');
 await page.getByRole('button',{name:'Monthly payroll register',exact:true}).click();await page.getByLabel('Payroll employee').selectOption('emp-a');await page.getByLabel('Payroll register month').fill('2026-12');await page.getByRole('button',{name:'Load payroll'}).click();
 await page.getByRole('button',{name:'Use current base as suggestion'}).click();
 await page.getByRole('checkbox',{name:'Classify reviewed deductions'}).check();
 await page.getByLabel('Tax withholding (৳)').fill('100');
 await page.getByRole('button',{name:'Reviewed deduction estimate',exact:true}).click();
 await page.getByRole('button',{name:'Bangladesh statutory reference',exact:true}).click();
 await expect(page.getByText(/Assessment year 2027-28/)).toBeVisible();
 await page.getByLabel('Reviewed taxable annual income (৳)').fill('700000');
 await expect(page.getByText('Slab tax ৳30000.00 · Minimum ৳5000.00 · Before rebates/surcharge ৳30000.00')).toBeVisible();
 const apply=page.getByRole('button',{name:'Use as reviewed annual tax input'});await expect(apply).toBeDisabled();
 await page.getByRole('checkbox',{name:/Reviewed this reference/}).check();await apply.click();
 await expect(page.getByLabel('Reviewed annual tax liability (৳)')).toHaveValue('30000.00');
 await page.getByLabel('Verified covered basic wage (৳)').fill('10000');
 await expect(page.getByRole('button',{name:'Use reviewed scheme amounts'})).toHaveCount(0);
 await page.getByRole('checkbox',{name:/Verified fund, permanent worker/}).check();
 await page.getByRole('button',{name:'Use reviewed scheme amounts'}).click();
 await expect(page.getByLabel('Statutory contribution (৳)')).toHaveValue('800.00');
 await expect(page.getByLabel('Employer contribution (৳; not deducted)')).toHaveValue('800.00');
 await expect(page.getByLabel('Tax withholding (৳)')).toHaveValue('100');
 await expect(page.getByText('Gross ৳10000.00 · Net ৳9100.00')).toBeVisible();
});
