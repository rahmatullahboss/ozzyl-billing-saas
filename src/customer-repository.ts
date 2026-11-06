import type {PoolClient} from 'pg';
type CheckoutCustomer={id?:string;name:string;phone:string;address?:string|null};

export class CustomerError extends Error {
  constructor(public statusCode:number,public code:string,message:string){super(message);}
}
export type SavedCustomer={id:string;name:string;phone:string;address:string|null};
export async function resolveCheckoutCustomer(tx:PoolClient,shopId:string,input:CheckoutCustomer):Promise<SavedCustomer>{
  if(input.id){
    const r=await tx.query<SavedCustomer&{active:boolean}>(
      'SELECT id,name,phone,address,active FROM customers WHERE shop_id=$1 AND id=$2 FOR SHARE',
      [shopId,input.id]);
    const c=r.rows[0];
    if(!c||!c.active)throw new CustomerError(422,'CUSTOMER_NOT_FOUND','গ্রাহকটি এই দোকানে সক্রিয় নেই');
    if(c.phone!==input.phone)throw new CustomerError(409,'CUSTOMER_CHANGED','গ্রাহকের নম্বর পরিবর্তন হয়েছে, আবার নির্বাচন করুন');
    return {id:c.id,name:c.name,phone:c.phone,address:input.address??c.address};
  }
  // Resolve/create inside the same invoice transaction. The unique shop/phone key
  // guarantees concurrent cashiers never create duplicate directory customers.
  const result=await tx.query<SavedCustomer&{active:boolean}>(
    `INSERT INTO customers(shop_id,name,phone,address) VALUES($1,$2,$3,$4)
      ON CONFLICT(shop_id,phone) DO UPDATE SET updated_at=now()
      RETURNING id,name,phone,address,active`,
    [shopId,input.name,input.phone,input.address??null]);
  if(!result.rows[0].active)throw new CustomerError(409,'CUSTOMER_INACTIVE','এই গ্রাহক নিষ্ক্রিয়। মালিকের অনুমতিতে আবার সক্রিয় করুন');
  return result.rows[0];
}
