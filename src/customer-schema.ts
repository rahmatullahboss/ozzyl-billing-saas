import {z} from 'zod';
export const orderPhone=z.string().trim().transform(raw=>raw.replace(/[\s()-]/g,'')).refine(
  v=>/^(?:\+8801[3-9]\d{8}|01[3-9]\d{8})$/.test(v),'Bangladesh mobile number required'
).transform(v=>v.startsWith('01')?'+88'+v:v);
export const customerUuid=z.string().uuid();
export const customerName=z.string().trim().min(1).max(120);
export const customerAddress=z.string().trim().max(260).nullable().optional().transform(x=>x||null);
export const checkoutCustomer=z.strictObject({
  id:customerUuid.optional(),
  name:customerName,
  phone:orderPhone,
  address:customerAddress
});
export const createCustomerInput=z.strictObject({name:customerName,phone:orderPhone,address:customerAddress});
export const updateCustomerInput=z.strictObject({
  name:customerName.optional(),phone:orderPhone.optional(),address:customerAddress,
  active:z.boolean().optional()
});
export type CheckoutCustomer=z.infer<typeof checkoutCustomer>;
