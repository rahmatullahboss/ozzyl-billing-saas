import {MAX_PAYROLL_COMPONENT_MINOR} from './hr-payroll-preview.js';

export type ReviewedDeductionEstimateInput=Readonly<{
 annualProjectedIncomeMinor:number;annualReviewedTaxMinor:number;
 priorIncomeMinor:number;currentIncomeMinor:number;priorWithholdingMinor:number;
 coveredBasicMinor:number;employeeContributionBps:number;employerContributionBps:number;
}>;
/** Planning estimate only, not an assessment or determination of statutory applicability. */
export function estimateReviewedDeductions(input:ReviewedDeductionEstimateInput){
 for(const [key,value] of Object.entries(input)){
  const max=key.endsWith('Bps')?10000:MAX_PAYROLL_COMPONENT_MINOR;
  if(!Number.isSafeInteger(value)||value<0||value>max)throw new RangeError('INVALID_REVIEWED_DEDUCTION_INPUT');
 }
 const annual=BigInt(input.annualProjectedIncomeMinor),tax=BigInt(input.annualReviewedTaxMinor);
 const prior=BigInt(input.priorIncomeMinor),current=BigInt(input.currentIncomeMinor),withheld=BigInt(input.priorWithholdingMinor);
 const basic=BigInt(input.coveredBasicMinor);
 if(annual===0n||tax>annual||prior+current>annual||basic>current)throw new RangeError('INVALID_REVIEWED_INCOME_BASIS');
 const round=(n:bigint,d:bigint)=>(n+d/2n)/d;
 const target=round(tax*(prior+current),annual);
 const due=target>withheld?target-withheld:0n;
 const excess=withheld>target?withheld-target:0n;
 const employee=round(basic*BigInt(input.employeeContributionBps),10000n);
 const employer=round(basic*BigInt(input.employerContributionBps),10000n);
 return {taxWithholdingMinor:Number(due),statutoryDeductionMinor:Number(employee),
 employerContributionMinor:Number(employer),excessWithholdingMinor:Number(excess),
 postingAllowed:false as const,statutoryCertified:false as const};
}
