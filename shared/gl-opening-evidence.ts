/**
 * V11-11: opening balance SOURCE EVIDENCE, read-only G16 snapshot.
 *
 * A shop's recorded-time invoice receivable checkpoint is NOT an approved
 * General Ledger opening balance: off-system debt, receipts, stock value,
 * supplier liabilities, bank and cash proof remain unverified.
 * This function must never return anything authorizing a journal writer.
 */
export type OpeningEvidenceInput={
  from:string;to:string;
  timeZone?:string;includesHistoricalDue?:boolean;
  historicalDue?:{
    basis?:string;
    opening?:{
      cutoff?:string;cutoffAt?:string;completeDay?:boolean;
      shop?:{
        exactDueMinor:string|null;knownDueMinor?:string;
        knownInvoices?:string;unknownInvoices:string;
        unknownOriginalMinor?:string
      };
    };
  }
};
export type OpeningSourceStatus='RECORDED_CUTOFF_KNOWN'|'SOURCE_UNKNOWN_OR_UNVERIFIED';
export type OpeningBalanceEvidence={
  version:1;scope:'SHOP_ONLY';asOfDhakaDay:string|null;
  mode:'OPENING_EVIDENCE_ONLY';openingBalanceReady:false;
  canImportOpeningBalances:false;canPostJournal:false;periodOpen:false;periodClosed:false;
  customerReceivables:OpeningSourceStatus;
  /** Cents/minor units of ONLY the invoiced due recorded within this POS at
   * the specified source cutoff. Null means UNKNOWN, never 0. */
  recordedSystemReceivablesMinor:string|null;
  recordedInvoiceCount:string|null;
  cutoffAt:string|null;
  physicalCash:'PHYSICAL_CASH_COUNT_REQUIRED';
  bankAndMobile:'EXTERNAL_PROVIDER_STATEMENTS_REQUIRED';
  inventoryAsset:'HISTORICAL_STOCK_VALUATION_REQUIRED';
  supplierPayables:'SUPPLIER_OPEN_AP_RECONCILIATION_REQUIRED';
  taxAndOtherLiabilities:'HISTORICAL_TAX_LIABILITIES_REQUIRED';
  ownerEquity:'CAPITAL_AND_OPENING_EQUITY_PROOF_REQUIRED';
  offSystemReceivables:'LEGACY_RECEIVABLES_RECONCILIATION_REQUIRED';
  blockerCodes:string[];
};
const decimal=(x:unknown):x is string=>typeof x==='string'&&/^(0|[1-9]\d*)$/.test(x);
const date=(v:unknown)=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&
  v>='2000-01-01'&&v<='9998-12-31'&&
  Number.isFinite(Date.parse(v+'T00:00:00Z'))&&
  new Date(v+'T00:00:00Z').toISOString().slice(0,10)===v;

export function assessOpeningBalanceEvidence(input:OpeningEvidenceInput|null):OpeningBalanceEvidence{
  const validDay=Boolean(input&&date(input.from)&&date(input.to)&&input.from<=input.to);
  const o=input?.historicalDue?.opening;
  const known=o?.shop;
  // G16 has a precise recorded-time cutoff in Asia/Dhaka (UTC+06).
  // Never accept an arbitrary generated or user-supplied value as source proof.
  const expected=validDay?new Date(input!.from+'T00:00:00+06:00').toISOString():null;
  const sourceComplete=Boolean(validDay&&
    input!.timeZone==='Asia/Dhaka'&&
    input!.includesHistoricalDue===true&&
    input!.historicalDue?.basis==='RECORDED_TIME_BEFORE_LOCAL_MIDNIGHT_OR_CURRENT_SNAPSHOT'&&
    o?.cutoff==='OPENING'&&o.completeDay===true&&o.cutoffAt===expected&&
    known&&decimal(known.knownDueMinor)&&decimal(known.knownInvoices)&&
    decimal(known.unknownInvoices)&&known.unknownInvoices==='0'&&
    decimal(known.unknownOriginalMinor)&&known.unknownOriginalMinor==='0'&&
    decimal(known.exactDueMinor)&&known.exactDueMinor===known.knownDueMinor);
  const blockers=[
    ...(!sourceComplete?['POS_RECORDED_OPENING_DUE_UNVERIFIED']:[]),
    'LEGACY_OFF_SYSTEM_RECEIVABLES_UNVERIFIED',
    'PHYSICAL_OPENING_CASH_COUNT_MISSING',
    'BANK_AND_MOBILE_PROVIDER_OPENING_STATEMENTS_MISSING',
    'INVENTORY_OPENING_ASSET_COST_UNVERIFIED',
    'SUPPLIER_AP_OPENING_INVOICES_UNRECONCILED',
    'TAX_AND_OTHER_OPENING_LIABILITIES_UNRECONCILED',
    'OPENING_CAPITAL_EQUITY_SOURCE_UNVERIFIED',
    'BALANCED_OPENING_JOURNAL_NOT_IMPLEMENTED'
  ];
  return {
    version:1,scope:'SHOP_ONLY',asOfDhakaDay:validDay?input!.from:null,
    mode:'OPENING_EVIDENCE_ONLY',openingBalanceReady:false,
    canImportOpeningBalances:false,canPostJournal:false,periodOpen:false,periodClosed:false,
    customerReceivables:sourceComplete?'RECORDED_CUTOFF_KNOWN':'SOURCE_UNKNOWN_OR_UNVERIFIED',
    recordedSystemReceivablesMinor:sourceComplete?known!.exactDueMinor:null,
    recordedInvoiceCount:sourceComplete?known!.knownInvoices!:null,
    cutoffAt:sourceComplete?o!.cutoffAt!:null,
    physicalCash:'PHYSICAL_CASH_COUNT_REQUIRED',
    bankAndMobile:'EXTERNAL_PROVIDER_STATEMENTS_REQUIRED',
    inventoryAsset:'HISTORICAL_STOCK_VALUATION_REQUIRED',
    supplierPayables:'SUPPLIER_OPEN_AP_RECONCILIATION_REQUIRED',
    taxAndOtherLiabilities:'HISTORICAL_TAX_LIABILITIES_REQUIRED',
    ownerEquity:'CAPITAL_AND_OPENING_EQUITY_PROOF_REQUIRED',
    offSystemReceivables:'LEGACY_RECEIVABLES_RECONCILIATION_REQUIRED',
    blockerCodes:blockers
  };
}
/** Minor units only, no floating point; never format unknown amounts as zero. */
export function formatVerifiedMinorBangla(value:string|null):string|null{
  if(!decimal(value))return null;
  const n=BigInt(value);
  const whole=(n/100n).toLocaleString('bn-BD');
  const fraction=String(n%100n).padStart(2,'0');
  return '৳'+whole+'.'+fraction.replace(/\d/g,d=>'০১২৩৪৫৬৭৮৯'[Number(d)]);
}
