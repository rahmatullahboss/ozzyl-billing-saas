/**
 * G11-M2 Campaign Draft: purely declarative preview request.
 * No DB write, customer list, phone numbers, recipient export, provider
 * credentials or sending is possible from this module.
 *
 * A future OWNER-authenticated server must re-resolve selected catalog item,
 * RI-03 segment and RI-07 consent inside the relevant tenant scope; all
 * client-supplied draft fields are UNTRUSTED.
 */
import type {CustomerIntelligenceSegment, CustomerIntelligenceWindow} from './customer-intelligence-contract.js';
import type {MarketingChannel, MarketingPurpose} from './marketing-consent-contract.js';

export type CampaignDraftKind = 'NEW_ARRIVAL' | 'SEASONAL' | 'BIRTHDAY';
export type CampaignDraftLanguage = 'bn' | 'en';
export type G11CampaignDraftInput = Readonly<{
  shopId:string;
  kind:CampaignDraftKind;
  channel:MarketingChannel|'WHATSAPP';
  purpose:MarketingPurpose;
  segment:CustomerIntelligenceSegment;
  windowDays:CustomerIntelligenceWindow;
  language:CampaignDraftLanguage;
  title:string;
  body:string;
  productId:string|null;
  /** A client-side planning window, never authorization to schedule/send. */
  startsAt:string;
  endsAt:string;
  /** Quoted assumptions only, never actual provider billing. */
  estimatedUnitCostMinor:string;
  budgetMinor:string;
}>;

export type G11CampaignDraftReview = Readonly<{
  previewOnly:true;
  sendingEnabled:false;
  approvalStatus:'NOT_REQUESTED';
  shopId:string;
  kind:CampaignDraftKind;
  channel:MarketingChannel|'WHATSAPP';
  purpose:MarketingPurpose;
  segment:CustomerIntelligenceSegment;
  windowDays:CustomerIntelligenceWindow;
  language:CampaignDraftLanguage;
  title:string;
  body:string;
  productId:string|null;
  startsAt:string;
  endsAt:string;
  estimatedUnitCostMinor:string;
  budgetMinor:string;
}>;

export class G11CampaignDraftError extends Error {
  constructor(readonly code:string) {super(code); this.name='G11CampaignDraftError';}
}

const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MONEY=/^(?:0|[1-9][0-9]*)$/;
const MAX_MINOR=9_007_199_254_740_991n;
const LOCAL=/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})\+06:00$/;

/** Convert an input amount in BDT without floating point and without rounding. */
export function g11TakaToMinor(input:string):string {
  const value=input.trim();
  if(!/^(?:0|[1-9][0-9]*)(?:\.\d{1,2})?$/.test(value))
    throw new G11CampaignDraftError('G11_AMOUNT_INVALID');
  const [whole,decimal='']=value.split('.');
  const minor=BigInt(whole)*100n+BigInt(decimal.padEnd(2,'0'));
  if(minor>MAX_MINOR)throw new G11CampaignDraftError('G11_AMOUNT_OVERFLOW');
  return minor.toString();
}
export function g11MinorToTaka(value:string):string {
  const minor=validMinor(value,'G11_AMOUNT_INVALID');
  const fraction=(minor%100n).toString().padStart(2,'0');
  return (minor/100n).toString()+'.'+fraction;
}
function validMinor(raw:string,code:string):bigint {
  if(typeof raw!=='string'||!MONEY.test(raw))
    throw new G11CampaignDraftError(code);
  const n=BigInt(raw);
  if(n>MAX_MINOR)throw new G11CampaignDraftError('G11_AMOUNT_OVERFLOW');
  return n;
}
function dhakaInstant(input:string):number {
  if(typeof input!=='string')throw new G11CampaignDraftError('G11_WINDOW_INVALID');
  const m=LOCAL.exec(input);
  if(!m)throw new G11CampaignDraftError('G11_WINDOW_INVALID');
  const year=Number(m[1]),month=Number(m[2]),day=Number(m[3]);
  const hour=Number(m[4]),minute=Number(m[5]),second=Number(m[6]);
  if(year<2020||year>2100||hour>23||minute>59||second>59)
    throw new G11CampaignDraftError('G11_WINDOW_INVALID');
  // Confirm calendar validity; Date.parse alone normalizes invalid days.
  const utc=new Date(Date.UTC(year,month-1,day,hour-6,minute,second));
  const local=new Date(utc.getTime()+6*3600_000);
  if(local.getUTCFullYear()!==year||local.getUTCMonth()+1!==month||
     local.getUTCDate()!==day||local.getUTCHours()!==hour||
     local.getUTCMinutes()!==minute||local.getUTCSeconds()!==second)
    throw new G11CampaignDraftError('G11_WINDOW_INVALID');
  return utc.getTime();
}
function cleanText(s:string,max:number,code:string):string {
  if(typeof s!=='string')throw new G11CampaignDraftError(code);
  const value=s.trim().replace(/\r\n/g,'\n');
  if(!value||value.length>max||/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/.test(value))
    throw new G11CampaignDraftError(code);
  return value;
}

/**
 * This is a checked preview *request*, not an issued campaign or permission
 * to communicate. No recipient ID or address can enter the returned contract.
 */
export function reviewG11CampaignDraft(input:G11CampaignDraftInput):G11CampaignDraftReview {
  if(!input||!UUID.test(input.shopId))
    throw new G11CampaignDraftError('G11_SHOP_INVALID');
  if(!['NEW_ARRIVAL','SEASONAL','BIRTHDAY'].includes(input.kind)||
     !['SMS','EMAIL','WHATSAPP'].includes(input.channel)||
     !['PROMOTIONAL_OFFERS','LOYALTY_OFFERS'].includes(input.purpose)||
     !['top','repeat','oneTime','zeroPurchase'].includes(input.segment)||
     (input.windowDays!==null && ![30,60,90].includes(input.windowDays))||
     !['bn','en'].includes(input.language))
    throw new G11CampaignDraftError('G11_SCOPE_INVALID');
  if(input.productId!==null&&!UUID.test(input.productId))
    throw new G11CampaignDraftError('G11_PRODUCT_INVALID');
  if(input.kind==='NEW_ARRIVAL'&&!input.productId)
    throw new G11CampaignDraftError('G11_PRODUCT_REQUIRED');
  const title=cleanText(input.title,100,'G11_TITLE_INVALID');
  if(title.length<4)throw new G11CampaignDraftError('G11_TITLE_INVALID');
  const body=cleanText(input.body,700,'G11_BODY_INVALID');
  if(body.length<10)throw new G11CampaignDraftError('G11_BODY_INVALID');
  const starts=dhakaInstant(input.startsAt);
  const ends=dhakaInstant(input.endsAt);
  if(starts>=ends||ends-starts>366*24*3600_000)
    throw new G11CampaignDraftError('G11_WINDOW_INVALID');
  const cost=validMinor(input.estimatedUnitCostMinor,'G11_ESTIMATE_INVALID');
  const budget=validMinor(input.budgetMinor,'G11_BUDGET_INVALID');
  // A zero-cost assumption must not be presented as a free provider delivery.
  if(cost===0n)throw new G11CampaignDraftError('G11_COST_UNKNOWN');
  return {
    previewOnly:true,sendingEnabled:false,approvalStatus:'NOT_REQUESTED',
    shopId:input.shopId,kind:input.kind,channel:input.channel,
    purpose:input.purpose,segment:input.segment,windowDays:input.windowDays,
    language:input.language,title,body,productId:input.productId,
    startsAt:input.startsAt,endsAt:input.endsAt,
    estimatedUnitCostMinor:cost.toString(),budgetMinor:budget.toString()
  };
}
