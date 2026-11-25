import {z} from 'zod';

export const warrantyId=z.string().uuid();

export const warrantyPolicyInput=z.object({
  durationMonths:z.number().int().min(0).max(120),
  provider:z.enum(['SHOP','BRAND']),
  terms:z.string().trim().max(500)
}).strict();

export const warrantyClaimInput=z.object({
  coverageId:warrantyId,
  serialNumber:z.string().trim().min(1).max(120).nullable().optional(),
  complaint:z.string().trim().min(5).max(800)
}).strict();

export const warrantyClaimStatus=z.enum([
  'OPEN','IN_REPAIR','REPLACEMENT_APPROVED','RESOLVED','REJECTED'
]);
export type WarrantyClaimStatus=z.infer<typeof warrantyClaimStatus>;

export const warrantyStatusInput=z.object({
  status:warrantyClaimStatus,
  note:z.string().trim().min(3).max(800),
  physicalEvidence:z.strictObject({serialNumber:z.string().trim().min(4).max(120),locationId:warrantyId,confirmed:z.literal(true)}).optional()
}).strict();

export const warrantySearchInput=z.object({
  search:z.string().trim().max(100).default('')
}).strict();

export const warrantyClaimFilter=z.object({
  status:warrantyClaimStatus.optional()
}).strict();

/** Terminal statuses cannot be reopened or silently rewritten. */
const allowed:Record<WarrantyClaimStatus,readonly WarrantyClaimStatus[]>={
  OPEN:['IN_REPAIR','REPLACEMENT_APPROVED','REJECTED'],
  IN_REPAIR:['REPLACEMENT_APPROVED','RESOLVED','REJECTED'],
  REPLACEMENT_APPROVED:['RESOLVED','REJECTED'],
  RESOLVED:[],
  REJECTED:[]
};
export function mayTransitionWarrantyClaim(
  current:WarrantyClaimStatus,next:WarrantyClaimStatus
):boolean{
  return allowed[current].includes(next);
}

export type WarrantyPolicy={
  productId:string;productName:string;sku:string|null;active:boolean;
  durationMonths:number;provider:'SHOP'|'BRAND';terms:string
};
export type WarrantyCoverage={
  id:string;invoiceId:string;invoiceNumber:string;productName:string;
  customerName:string|null;customerPhone:string|null;
  quantity:string;provider:'SHOP'|'BRAND';durationMonths:number;terms:string;
  startedAt:string|null;expiresAt:string|null
};
export type WarrantyClaim={
  id:string;coverageId:string;invoiceNumber:string;productName:string;
  customerName:string|null;customerPhone:string|null;
  serialNumber:string|null;complaint:string;status:WarrantyClaimStatus;
  createdAt:string;updatedAt:string;
  serialReplacementRequired?:boolean;
  physicalRepairRequired?:boolean;physicalReceiptLocationId?:string|null;
};
export type WarrantyClaimEvent={
  id:string;status:WarrantyClaimStatus;note:string;recordedAt:string;
  physicalAction?:'RECEIVE'|'HAND_BACK'|null;serviceLocationId?:string|null;
  originalReturnId?:string|null;replacementInvoiceId?:string|null;
  replacementSerialUnitId?:string|null;
};
