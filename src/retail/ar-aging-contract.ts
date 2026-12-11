export type ArAgingBucket = 'CURRENT_0_30' | 'DAYS_31_60' | 'DAYS_61_90' | 'DAYS_90_PLUS';

export type ArAgingInput = {
  invoiceId: string;
  customerId: string | null;
  issueDate: string; // ISO date YYYY-MM-DD
  outstandingMinor: number;
};

export type ArAgingRow = ArAgingInput & {
  ageDays: number;
  bucket: ArAgingBucket;
};

export type ArAgingSummary = {
  asOfDate: string;
  dueDateMode: 'UNKNOWN_TERMS_ISSUE_DATE_AGE_ONLY';
  totalOutstandingMinor: number;
  buckets: Record<ArAgingBucket, number>;
  rows: ArAgingRow[];
};

const DAY_MS = 24 * 60 * 60 * 1000;
function parseIsoDate(value: string, label: string): number {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new Error(`AR_AGING_INVALID_DATE:${label}`);
  const ms = Date.parse(`${value}T00:00:00Z`);
  if (!Number.isFinite(ms)) throw new Error(`AR_AGING_INVALID_DATE:${label}`);
  const [y,m,d]=value.split('-').map(Number);
  const dt=new Date(ms);
  if (dt.getUTCFullYear()!==y || dt.getUTCMonth()+1!==m || dt.getUTCDate()!==d) throw new Error(`AR_AGING_INVALID_DATE:${label}`);
  return ms;
}
function assertMinor(value:number,label:string):number{
  if(!Number.isInteger(value)||value<0||value>Number.MAX_SAFE_INTEGER) throw new Error(`AR_AGING_INVALID_MINOR:${label}`);
  return value;
}
export function arAgingBucket(ageDays:number):ArAgingBucket{
  if(!Number.isInteger(ageDays)||ageDays<0) throw new Error('AR_AGING_INVALID_AGE_DAYS');
  if(ageDays<=30) return 'CURRENT_0_30';
  if(ageDays<=60) return 'DAYS_31_60';
  if(ageDays<=90) return 'DAYS_61_90';
  return 'DAYS_90_PLUS';
}
export function computeArAging(inputs: readonly ArAgingInput[], asOfDate: string): ArAgingSummary {
  const asOfMs=parseIsoDate(asOfDate,'asOfDate');
  const rows:ArAgingRow[] = inputs.map((input,index)=>{
    if(!input.invoiceId) throw new Error(`AR_AGING_MISSING_ID:${index}`);
    const issueMs=parseIsoDate(input.issueDate,`issueDate:${index}`);
    if(issueMs>asOfMs) throw new Error(`AR_AGING_ISSUE_AFTER_AS_OF:${index}`);
    const outstandingMinor=assertMinor(input.outstandingMinor,`outstandingMinor:${index}`);
    const ageDays=Math.floor((asOfMs-issueMs)/DAY_MS);
    return {...input,outstandingMinor,ageDays,bucket:arAgingBucket(ageDays)};
  });
  const buckets:Record<ArAgingBucket,number>={CURRENT_0_30:0,DAYS_31_60:0,DAYS_61_90:0,DAYS_90_PLUS:0};
  let totalOutstandingMinor=0;
  for(const row of rows){buckets[row.bucket]+=row.outstandingMinor; totalOutstandingMinor+=row.outstandingMinor;}
  return {asOfDate,dueDateMode:'UNKNOWN_TERMS_ISSUE_DATE_AGE_ONLY',totalOutstandingMinor,buckets,rows};
}
