import {z} from 'zod';

export const MAX_TAX_BPS=10_000;
export const TaxPolicyInput=z.strictObject({
  enabled:z.boolean(),
  rateBps:z.number().int().min(0).max(MAX_TAX_BPS)
});
export const TaxPreviewInput=z.strictObject({
  lines:z.array(z.strictObject({
    description:z.string().trim().min(1).max(200),
    quantity:z.string(),
    unitPriceMinor:z.number().int().safe().nonnegative().max(10_000_000_000),
    productId:z.string().uuid().optional()
  })).min(1).max(50),
  discount:z.discriminatedUnion('mode',[
    z.strictObject({mode:z.literal('FIXED'),amountMinor:z.number().int().nonnegative().safe()}),
    z.strictObject({mode:z.literal('PERCENT'),rateBps:z.number().int().min(0).max(10000)})
  ]).optional()
});
export const TaxConfirmationSchema=z.strictObject({
  policyVersion:z.string().regex(/^(?:0|[1-9]\d*)$/).max(20),
  subtotalMinor:z.number().int().safe().nonnegative(),
  rateBps:z.number().int().min(0).max(MAX_TAX_BPS),
  taxMinor:z.number().int().safe().nonnegative(),
  totalMinor:z.number().int().safe().nonnegative()
});
export type TaxConfirmation=z.infer<typeof TaxConfirmationSchema>;
export type TaxPolicyInputDto=z.infer<typeof TaxPolicyInput>;
export type TaxQuote={
  enabled:boolean;rateBps:number;policyVersion:string;calculationMode:'EXCLUSIVE';
  subtotalMinor:number;taxMinor:number;totalMinor:number;
  requiresConfirmation:boolean;
};
export type TaxSnapshot=Pick<TaxQuote,'rateBps'|'subtotalMinor'|'taxMinor'|'totalMinor'|'policyVersion'|'calculationMode'>;
