// Finance Act 2026 (Act 96), 30 June 2026, Schedule 2 part 1(a),
// Gazette pp. 20424–20425 (PDF pages 142–143).
// https://nbr.gov.bd/uploads/acts/Finance_Act_2026.pdf
// Bounded reference calculation only, never automatic statutory eligibility.
export const BD_TAX_SOURCE='Finance Act 2026, Schedule 2, Part 1(a), gazette 20424–20425';
export function bdAssessmentYearForPayroll(period:string):string{
 if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(period))throw RangeError('PAYROLL_PERIOD_REQUIRED');
 const [year,month]=period.split('-').map(Number),start=year+(month>=7?1:0);
 return start+'-'+String(start+1).slice(-2);
}
export function bdSalaryTaxBand(input:{assessmentYear:string;taxableIncomeMinor:number;reviewedTaxFreeCategory:'GENERAL'|'450000'|'525000'|'550000';eligibleDependentCount:number;newTaxpayer:boolean}){
 if(!['2026-27','2027-28'].includes(input.assessmentYear))throw RangeError('UNSUPPORTED_ASSESSMENT_YEAR');
 if(!Number.isSafeInteger(input.taxableIncomeMinor)||input.taxableIncomeMinor<0||input.taxableIncomeMinor>1000000000000||!Number.isSafeInteger(input.eligibleDependentCount)||input.eligibleDependentCount<0||input.eligibleDependentCount>100||typeof input.newTaxpayer!=='boolean')throw RangeError('INVALID_TAX_INPUT');
 const limits={GENERAL:400000n,'450000':450000n,'525000':525000n,'550000':550000n};
 const base=limits[input.reviewedTaxFreeCategory];if(base===undefined)throw RangeError('REVIEWED_CATEGORY_REQUIRED');
 const threshold=(base+50000n*BigInt(input.eligibleDependentCount))*100n;
 const income=BigInt(input.taxableIncomeMinor);
 let left=income>threshold?income-threshold:0n,numerator=0n;
 for(const [width,rate] of [[30000000n,10n],[40000000n,15n],[50000000n,20n],[200000000n,25n]]){
  const x=left<width?left:width;numerator+=x*rate;left-=x;
 }
 numerator+=left*30n;
 const slab=(numerator+50n)/100n;
 const minimum=income>threshold?(input.newTaxpayer?100000n:500000n):0n;
 return {assessmentYear:input.assessmentYear,thresholdMinor:Number(threshold),slabTaxMinor:Number(slab),minimumTaxMinor:Number(minimum),beforeRebateAndSurchargeMinor:Number(slab>minimum?slab:minimum),source:BD_TAX_SOURCE,statutoryCertified:false as const};
}
// Labour Act 2006 s264(9)–(10), as amended by Act 43 of 2026.
// PF requires verified existing scheme and eligible permanent worker with completed year.
// Alternate agreements and sector-specific rules remain manual. Progoti uses verified total.
export function bdReviewedSchemeContribution(input:{scheme:'PF_STANDARD';basicMinor:number;rateBps:number;reviewedEligible:boolean}|{scheme:'PROGOTI';totalMinor:number;reviewedEligible:boolean}){
 if(input.reviewedEligible!==true)throw RangeError('SCHEME_ELIGIBILITY_UNREVIEWED');
 const valid=(n:number)=>Number.isSafeInteger(n)&&n>=0&&n<=1000000000000;
 if(input.scheme==='PF_STANDARD'){
 if(!valid(input.basicMinor)||!Number.isInteger(input.rateBps)||input.rateBps<700||input.rateBps>800)throw RangeError('PF_STANDARD_RATE_OR_BASIS_INVALID');
 const n=Number((BigInt(input.basicMinor)*BigInt(input.rateBps)+5000n)/10000n);
 return {employeeMinor:n,employerMinor:n,statutoryCertified:false as const};
 }
 if(input.scheme==='PROGOTI'){
 if(!valid(input.totalMinor)||input.totalMinor<=0||input.totalMinor%2!==0)throw RangeError('PROGOTI_VERIFIED_TOTAL_REQUIRED');
 return {employeeMinor:input.totalMinor/2,employerMinor:input.totalMinor/2,statutoryCertified:false as const};
 }
 throw RangeError('UNSUPPORTED_SCHEME');
}
