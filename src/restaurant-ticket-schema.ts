import {z} from 'zod';
const uuid=z.string().uuid();
export const restaurantShopParams=z.object({shopId:uuid}).strict();
export const restaurantTicketParams=restaurantShopParams.extend({ticketId:uuid}).strict();
export const ticketCreateSchema=z.object({
  tableId:uuid,
  note:z.string().trim().min(1).max(500).nullable().optional()
}).strict();
export const ticketItemAddSchema=z.object({
  productId:uuid.nullable().optional(),
  nameSnapshot:z.string().trim().min(1).max(160),
  qty:z.number().int().min(1).max(100000),
  note:z.string().trim().min(1).max(300).nullable().optional()
}).strict();
export const ticketStatusSchema=z.object({
  status:z.enum(['OPEN','SENT_TO_KITCHEN','READY','SERVED','BILL_REQUESTED','CANCELLED'])
}).strict();

export const kitchenDispatchInput=z.object({
  expectedVersion:z.number().int().min(1).max(2147483647),
  requestKey:z.string().regex(/^[A-Za-z0-9_-]{16,100}$/)
}).strict();
export const ticketItemUpdateSchema=z.object({
  nameSnapshot:z.string().trim().min(1).max(160).optional(),
  qty:z.number().int().min(1).max(100000).optional(),
  note:z.string().trim().min(1).max(300).nullable().optional(),
  status:z.enum(['OPEN','SENT_TO_KITCHEN','READY','SERVED','VOIDED']).optional()
}).strict().refine(v=>v.nameSnapshot!==undefined||v.qty!==undefined||v.note!==undefined||v.status!==undefined,{message:'EMPTY_UPDATE'});
