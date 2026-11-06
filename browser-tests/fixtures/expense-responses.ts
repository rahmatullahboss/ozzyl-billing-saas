import type {
  ExpenseCategoryDto,ExpenseDetailResponse,ExpenseDto,ExpenseListResponse,
  ExpenseReportResponse
} from '../../shared/expense-contract.js';

export const categories:ExpenseCategoryDto[]=[
  {id:'cat-rent',name:'দোকান ভাড়া',active:true,createdAt:'2026-11-01T08:00:00Z'},
  {id:'cat-bills',name:'ইউটিলিটি বিল',active:true,createdAt:'2026-11-01T08:00:00Z'}
];
export const expense:ExpenseDto={
  id:'expense-0001-qa',categoryId:'cat-rent',categoryName:'দোকান ভাড়া',
  title:'নভেম্বরের দোকান ভাড়া',paidTo:'বাড়িওয়ালা',note:'রেন্ট',amountMinor:100000,
  paidMinor:30000,dueMinor:70000,paymentStatus:'PARTIAL',spentOn:'2026-11-06',
  status:'ACTIVE',createdByUserId:'owner-qa',createdByName:'QA Owner',
  createdAt:'2026-11-06T08:00:00Z',updatedAt:'2026-11-06T08:00:00Z',
  voidedAt:null,voidReason:null
};
export const detail:ExpenseDetailResponse={
  expense,
  payments:[{
    id:'payment-qa-1',expenseId:expense.id,amountMinor:30000,method:'CASH',
    paidOn:'2026-11-06',reference:null,recordedByUserId:'owner-qa',
    recordedByName:'QA Owner',createdAt:'2026-11-06T08:00:00Z'
  }],
  audit:[{id:'audit-qa-1',actorUserId:'owner-qa',action:'EXPENSE_CREATED',
    reason:null,detail:{source:'synthetic-test'},createdAt:'2026-11-06T08:00:00Z'}]
};
export const list:ExpenseListResponse={items:[expense],page:1,limit:25,total:1,hasNext:false};
export const report:ExpenseReportResponse={
  from:'2026-11-01',to:'2026-11-30',generatedAt:'2026-11-06T08:00:00Z',
  incurredMinor:100000,paidMinor:30000,outstandingOnPeriodExpensesMinor:70000,
  outstandingAllTimeMinor:70000,expenseCount:1,
  byCategory:[{key:'দোকান ভাড়া',count:1,incurredMinor:100000}],
  byPaymentMethod:[{method:'CASH',paidMinor:30000,count:1}],
  daily:[{date:'2026-11-06',incurredMinor:100000,paidMinor:30000}]
};
