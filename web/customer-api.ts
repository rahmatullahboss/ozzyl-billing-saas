export type Customer={id:string;name:string;phone:string;address:string|null;active:boolean;createdAt:string;updatedAt:string};
export type CustomerDraft={id?:string;name:string;phone:string;address:string};
export const emptyCustomer=():CustomerDraft=>({name:'',phone:'',address:''});
const prefix=(shopId:string)=>'/api/shops/'+encodeURIComponent(shopId)+'/customers';
async function request<T>(url:string,options:RequestInit={}):Promise<T>{
  const result=await fetch(url,{...options,credentials:'same-origin',headers:{
    'content-type':'application/json','x-ozzyl-client':'1',...(options.headers??{})}});
  const json=await result.json().catch(()=>({message:'সার্ভারে সংযোগ নেই'}));
  if(!result.ok)throw Error(json.message||'গ্রাহকের তথ্য পাওয়া যায়নি');
  return json as T;
}
export async function findCustomers(shopId:string,q:string,page=1){
  return request<{customers:Customer[];total:number;page:number;limit:number}>(
    prefix(shopId)+'?q='+encodeURIComponent(q)+'&page='+page+'&limit=25');
}
export async function createCustomer(shopId:string,body:Omit<CustomerDraft,'id'>){
  return request<{customer:Customer}>(prefix(shopId),{method:'POST',body:JSON.stringify(body)});
}
export async function editCustomer(shopId:string,id:string,body:Partial<Omit<CustomerDraft,'address'>>&{address?:string|null;active?:boolean}){
  return request<{customer:Customer}>(prefix(shopId)+'/'+encodeURIComponent(id),{method:'PATCH',body:JSON.stringify(body)});
}
export type CustomerDetail={customer:Customer;summary:{
  invoiceCount:number;postedInvoiceCount:number;refundedInvoiceCount:number;voidedInvoiceCount:number;
  totalMinor:number;paidMinor:number;dueMinor:number;grossIssuedMinor:number;
  adjustedActiveSalesMinor:number;collectedEventMinor:number;refundedRecordedMinor:number;
  creditAdjustmentMinor:number;recordedNetFlowMinor:number;recordedOnly:true;
};
  invoices:Array<{id:string;number:string;totalMinor:number;paidMinor:number;status:string;
    dueMinor:number;adjustedTotalMinor:number;netReceivedMinor:number;refundedMinor:number;
    creditAdjustedMinor:number;trackedOrder:boolean;issuedAt:string}>;
  historyLimit:number;
  events?:Array<{id:string;invoiceNumber:string;kind:'COLLECTION'|'REFUND_RECORDED'|'CREDIT_ADJUSTMENT';
    day:string;recordedAt:string;amountMinor:number;method:string|null;reason:string|null;recordedOnly:boolean;nonCash:boolean}>;
  eventsTruncated?:boolean};
export function loadCustomer(shopId:string,id:string){
  return request<CustomerDetail>(prefix(shopId)+'/'+encodeURIComponent(id));
}
export const validCustomer=(value:CustomerDraft)=>
  value.name.trim().length>0 && /^(?:01[3-9]\d{8}|\+8801[3-9]\d{8})$/.test(value.phone.replace(/[\s()-]/g,''));
export const fromCustomer=(item:Customer):CustomerDraft=>({id:item.id,name:item.name,phone:item.phone,address:item.address??''});
