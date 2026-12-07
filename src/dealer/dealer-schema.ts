import { createHash } from 'node:crypto';
import { z } from 'zod';

export const dealerUuid = z.string().uuid();
export const requestKey = z.string().regex(/^[A-Za-z0-9_-]{16,100}$/);
const text = (max: number) => z.string().trim().min(2).max(max).transform(v => v.replace(/\s+/g, ' '));
export const normalizedPhone = z.string().trim().transform(value => {
  const phone = value.replace(/[\s()-]/g, '');
  return phone.startsWith('880') ? '+' + phone : phone.startsWith('01') ? '+88' + phone : phone;
}).pipe(z.string().regex(/^(?:01[3-9]\d{8}|\+8801[3-9]\d{8})$/));
const optionalText = (max: number) => z.string().trim().max(max).transform(v => v.replace(/\s+/g, ' ')).optional();
export const applicationInput = z.strictObject({
  name: text(100), phone: normalizedPhone, preferredArea: text(160),
  businessName: optionalText(120), email: z.email().trim().toLowerCase().max(254).optional(),
  message: optionalText(1000),
  privacyConsent: z.strictObject({
    accepted: z.literal(true),
    version: z.literal('dealer-inquiry-v1-2026-11-07')
  }),
  marketingConsent: z.boolean().optional().default(false),
  requestKey
});
export type Application = z.infer<typeof applicationInput>;
export const listQuery = z.strictObject({
  cursor: dealerUuid.optional(), limit: z.coerce.number().int().min(1).max(50).default(20)
});
export const dealerListQuery = listQuery.extend({
  status: z.enum(['ALL','PENDING','ACTIVE','SUSPENDED']).default('ALL')
});
export const dealerParams = z.strictObject({dealerId: dealerUuid});
export const applicationParams = z.strictObject({applicationId: dealerUuid});
const reason = z.string().trim().min(8).max(500);
const adminFields = {reason, requestKey};
export const registerDealerInput = z.strictObject({
  displayName:text(120), legalName:text(160), phone:normalizedPhone,
  email:z.email().trim().toLowerCase().max(254).optional(), ...adminFields
});
export const approveDealerInput = z.strictObject({userId:dealerUuid, ...adminFields});
export const suspendDealerInput = z.strictObject({...adminFields});
export const decisionInput = z.strictObject({decision:z.enum(['APPROVE','REJECT']), ...adminFields});
export const territoryGrantInput = z.strictObject({
  territoryId:dealerUuid, effectiveFrom:z.iso.datetime({offset:true}),
  effectiveTo:z.iso.datetime({offset:true}).nullable().optional(),
  exclusive:z.boolean().default(false), contractId:dealerUuid.optional(), ...adminFields
}).refine(v=>!v.effectiveTo || Date.parse(v.effectiveFrom)<Date.parse(v.effectiveTo),
  {message:'Invalid territory interval'});
export const contractInput = z.strictObject({
  version:z.number().int().min(1).max(999999),
  termStart:z.iso.datetime({offset:true}),termEnd:z.iso.datetime({offset:true}),
  termsHash:z.string().regex(/^[a-f0-9]{64}$/),
  feeQuoteMinor:z.string().regex(/^(0|[1-9]\d{0,15})$/),
  commissionBps:z.number().int().min(0).max(10000),
  status:z.enum(['DRAFT','SIGNED']).default('DRAFT'),...adminFields
}).refine(v=>Date.parse(v.termStart)<Date.parse(v.termEnd),{message:'Invalid contract term'});
export const transferInput = z.strictObject({
  shopId:dealerUuid,toDealerId:dealerUuid,territoryGrantId:dealerUuid,
  expectedFromDealerId:dealerUuid.nullable().optional(),
  ...adminFields
});
export const createLeadInput = z.strictObject({
  prospectName:text(160),prospectPhone:normalizedPhone,preferredArea:text(160),
  businessName:optionalText(160),message:optionalText(500),consentRef:z.string().trim().min(8).max(180),requestKey
});
export const dateListQuery = listQuery.extend({
  from:z.iso.date().optional(),to:z.iso.date().optional()
}).refine(v=>!v.from || !v.to || v.from<=v.to,{message:'Invalid date range'});
export const dealerHeader = dealerUuid.optional();
export type LeadInput=z.infer<typeof createLeadInput>;

function stable(value: unknown): unknown {
  if(Array.isArray(value))return value.map(stable);
  if(value && typeof value==='object')return Object.fromEntries(
    Object.entries(value).sort(([a],[b])=>a.localeCompare(b)).map(([k,v])=>[k,stable(v)]));
  return value;
}
export function canonicalHash(value:unknown):string{
  return createHash('sha256').update(JSON.stringify(stable(value))).digest('hex');
}
