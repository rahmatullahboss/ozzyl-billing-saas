/**
 * Customer-visible quote witness. The original invoice/return quote is still
 * re-read under the original locks before any money or stock is posted.
 * This prevents confirmation of one price followed by posting another.
 */
export const warrantyWitnessKeys=[
 'returnedCreditMinor','originalPriorRemainingDueMinor',
 'originalDueReleasedMinor','originalRemainingDueAfterMinor',
 'refundablePaidBackingMinor','internalCreditPossibleMinor',
 'physicalRefundPossibleMinor','replacementTotalMinor'
] as const;
export type G16WarrantyFinancialWitness=Readonly<Record<typeof warrantyWitnessKeys[number],string>>;
export class G16WarrantyQuoteChanged extends Error {
 readonly code='G16_WARRANTY_FINANCIAL_PREVIEW_CHANGED';
 readonly statusCode=409;
 constructor(){super('Warranty financial preview changed; refresh and confirm again.');}
}
export function assertG16WarrantyFinancialWitness(
 actual:G16WarrantyFinancialWitness, expected:G16WarrantyFinancialWitness
):void {
 if(!expected||warrantyWitnessKeys.some(k=>
   typeof expected[k]!=='string'||actual[k]!==expected[k]||
   !/^(0|[1-9][0-9]*)$/.test(expected[k])
 ))throw new G16WarrantyQuoteChanged();
}
export function g16WarrantyScenario(position:G16WarrantyFinancialWitness):
 'EQUAL'|'UPGRADE'|'DOWNGRADE' {
 const original=BigInt(position.returnedCreditMinor);
 const replacement=BigInt(position.replacementTotalMinor);
 return replacement===original?'EQUAL':replacement>original?'UPGRADE':'DOWNGRADE';
}
