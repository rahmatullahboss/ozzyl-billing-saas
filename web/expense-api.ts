import type {
  CreateExpenseInput, CreateExpenseResponse, ExpenseCategoryDto,
  ExpenseCategoryListResponse, ExpenseDetailResponse, ExpenseListResponse,
  ExpensePaymentMethod, ExpensePaymentStatus, ExpenseLifecycle,
  ExpenseReportResponse, RecordExpensePaymentInput, RecordExpensePaymentResponse,
  UpdateExpenseMetadataInput, VoidUnpaidExpenseInput
} from '../shared/expense-contract.js';

export type ExpenseFilters={
  from:string; to:string; q:string; categoryId:string;
  paymentStatus:ExpensePaymentStatus | ''; status:ExpenseLifecycle | '';
  page:number; limit:number;
};

export class ExpenseHttpError extends Error {
  constructor(message:string,readonly status:number){super(message);this.name='ExpenseHttpError';}
}

export function newExpenseIdempotencyKey(){
  return crypto.randomUUID().replaceAll('-','');
}

function base(shopId:string){
  return '/api/shops/'+encodeURIComponent(shopId);
}
function params(values:Record<string,string|number|undefined>){
  const query=new URLSearchParams();
  for(const [name,value] of Object.entries(values)){
    if(value!==undefined && value!=='')query.set(name,String(value));
  }
  return query.toString();
}
async function request<T>(url:string,method='GET',body?:unknown,idempotencyKey?:string):Promise<T>{
  const response=await fetch(url,{
    method,credentials:'same-origin',
    headers:{
      'content-type':'application/json',
      'x-ozzyl-client':'1',
      ...(idempotencyKey?{'idempotency-key':idempotencyKey}:{})
    },
    ...(body===undefined?{}:{body:JSON.stringify(body)})
  });
  const parsed=await response.json().catch(()=>null) as {message?:string;error?:string}|null;
  if(!response.ok)throw new ExpenseHttpError(
    parsed?.message||parsed?.error||'অনুরোধটি সম্পন্ন করা যায়নি। আবার চেষ্টা করুন।',
    response.status
  );
  return parsed as T;
}
export const expenseApi={
  categories:(shopId:string)=>request<ExpenseCategoryListResponse>(base(shopId)+'/expense-categories'),
  initializeCategories:(shopId:string,key:string)=>request<ExpenseCategoryListResponse>(
    base(shopId)+'/expense-categories/initialize','POST',{},key
  ),
  createCategory:(shopId:string,name:string,key:string)=>request<{category:ExpenseCategoryDto}>(
    base(shopId)+'/expense-categories','POST',{name},key
  ),
  updateCategory:(shopId:string,id:string,body:{name:string;active:boolean},key:string)=>request<{category:ExpenseCategoryDto}>(
    base(shopId)+'/expense-categories/'+encodeURIComponent(id),'PATCH',body,key
  ),
  list:(shopId:string,f:ExpenseFilters)=>request<ExpenseListResponse>(
    base(shopId)+'/expenses?'+params(f)
  ),
  detail:(shopId:string,id:string)=>request<ExpenseDetailResponse>(
    base(shopId)+'/expenses/'+encodeURIComponent(id)
  ),
  create:(shopId:string,input:CreateExpenseInput,key:string)=>request<CreateExpenseResponse>(
    base(shopId)+'/expenses','POST',input,key
  ),
  correct:(shopId:string,id:string,input:UpdateExpenseMetadataInput,key:string)=>request<ExpenseDetailResponse>(
    base(shopId)+'/expenses/'+encodeURIComponent(id),'PATCH',input,key
  ),
  pay:(shopId:string,id:string,input:RecordExpensePaymentInput,key:string)=>request<RecordExpensePaymentResponse>(
    base(shopId)+'/expenses/'+encodeURIComponent(id)+'/payments','POST',input,key
  ),
  void:(shopId:string,id:string,input:VoidUnpaidExpenseInput,key:string)=>request<ExpenseDetailResponse>(
    base(shopId)+'/expenses/'+encodeURIComponent(id)+'/void','POST',input,key
  ),
  report:(shopId:string,from:string,to:string)=>request<ExpenseReportResponse>(
    base(shopId)+'/expense-reports?'+params({from,to})
  ),
  async exportCsv(shopId:string,from:string,to:string){
    const response=await fetch(base(shopId)+'/expense-reports/export.csv?'+params({from,to}),{
      credentials:'same-origin',headers:{'x-ozzyl-client':'1'}
    });
    if(!response.ok){
      const data=await response.json().catch(()=>null) as {message?:string}|null;
      throw new ExpenseHttpError(data?.message||'CSV এক্সপোর্ট সম্ভব হয়নি।',response.status);
    }
    const blob=await response.blob();
    const url=URL.createObjectURL(blob);
    try{
      const link=document.createElement('a');
      link.href=url;
      link.download='ozzyl-expenses-'+from+'-'+to+'.csv';
      document.body.append(link);link.click();link.remove();
    }finally{
      // Defer cleanup until the browser has accepted the click.
      window.setTimeout(()=>URL.revokeObjectURL(url),1000);
    }
  }
};
export type {ExpensePaymentMethod};
