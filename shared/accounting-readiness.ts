/**
 * V11-08: source-readiness PREVIEW only. Consumes the existing G16 owner-only
 * read response. Never constructs a journal entry, invoice, tax amount, trial
 * balance or balance sheet, and must not be used as accounting authority.
 */
export type AuditBucket={count:string;minor:string};
export type AccountingReadinessInput={
  branchId:string;
  from:string;to:string;
  events:readonly {kind:string;shop:AuditBucket}[];
  shopOperatingResult?:{
    coverage:'COMPLETE_RECORDED_SOURCES'|'INCOMPLETE_UNKNOWN';
    blockers:readonly string[];
    netRevenueMinor:string|null;physicalCogsMinor:string|null;
    grossMarginMinor:string|null;recordedOperatingResultMinor:string|null;
    auditedNetProfit:false
  };
  historicalDue?:{
    opening:{shop:{exactDueMinor:string|null;unknownInvoices:string};completeDay?:boolean};
    closing:{shop:{exactDueMinor:string|null;unknownInvoices:string};completeDay?:boolean}
  };
  /** G16 recorded manual payment is not provider confirmation. */
  bankSettlementVerified?:false;
};

export const ACCOUNTING_MANDATORY_EVENTS=[
  'INVOICE_ISSUED','INVOICE_VOIDED','RETURN_CREDIT',
  'CASH_COLLECTION_RECORDED','MANUAL_NONCASH_COLLECTION_RECORDED',
  'EXCHANGE_CREDIT_APPLIED','CASH_REFUND_RECORDED',
  'MANUAL_NONCASH_REFUND_RECORDED','EXCHANGE_CREDIT_RELEASED',
  'DRAWER_COLLECTION','DRAWER_REFUND_DISBURSED'
] as const;
export type AccountingCheckState='RECORDED_SOURCE_AVAILABLE'|'SOURCE_INCOMPLETE'|
  'RECORDED_OPERATING_EVIDENCE_AVAILABLE'|'KNOWN_AT_SNAPSHOT'|
  'RECORDED_HISTORY_INCOMPLETE'|'CONFIGURATION_AVAILABLE'|'NOT_IMPLEMENTED'|'NOT_VERIFIED';
export type AccountingReadinessResult={
  version:1;scope:'SHOP_READ_ONLY';from:string;to:string;
  outcome:'GL_NOT_READY';canPostJournal:false;trialBalanceAvailable:false;
  auditedNetProfitAvailable:false;providerSettlementVerified:false;
  eventSources:AccountingCheckState;operatingSources:AccountingCheckState;
  historicalReceivables:AccountingCheckState;openingClosingCutoff:'FULL_DAYS'|'CURRENT_SNAPSHOT'|'UNKNOWN';
  chartOfAccounts:AccountingCheckState;journalWriter:AccountingCheckState;
  trialBalanceAndClose:AccountingCheckState;
  blockerCodes:string[];
  sourceOperatingBlockers:string[];
};

/** Match server G16 event/date contract; never substitute missing records with 0. */
const day=(v:unknown)=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&
  !Number.isNaN(Date.parse(v+'T00:00:00Z'))&&new Date(v+'T00:00:00Z').toISOString().slice(0,10)===v;
const unsigned=(v:unknown)=>typeof v==='string'&&/^(0|[1-9]\d*)$/.test(v);
const signed=(v:unknown)=>typeof v==='string'&&/^(0|-?[1-9]\d*)$/.test(v);

export function assessAccountingReadiness(input:AccountingReadinessInput|null):AccountingReadinessResult{
  // Even if all recorded sources are complete, a complete finance event list
  // does NOT establish provider bank settlement, a balanced GL or a fiscal close.
  const dates=!!input&&day(input.from)&&day(input.to)&&input.from<=input.to;
  const kinds=new Set<string>();
  let eventsValid=Boolean(dates&&input&&Array.isArray(input.events));
  if(eventsValid)for(const event of input!.events){
    if(!event||typeof event.kind!=='string'||kinds.has(event.kind)||
      !unsigned(event.shop?.count)||!signed(event.shop?.minor)){
      eventsValid=false;break;
    }
    kinds.add(event.kind);
  }
  const completeEvents=eventsValid&&ACCOUNTING_MANDATORY_EVENTS.every(k=>kinds.has(k));
  const op=input?.shopOperatingResult;
  const operating=Boolean(dates&&op&&
    op.coverage==='COMPLETE_RECORDED_SOURCES'&&
    op.blockers.length===0&&op.auditedNetProfit===false&&
    signed(op.netRevenueMinor)&&signed(op.physicalCogsMinor)&&
    signed(op.grossMarginMinor)&&signed(op.recordedOperatingResultMinor));
  const opening=input?.historicalDue?.opening,closing=input?.historicalDue?.closing;
  const dueReady=Boolean(dates&&opening&&closing&&
    unsigned(opening.shop.unknownInvoices)&&unsigned(closing.shop.unknownInvoices)&&
    opening.shop.unknownInvoices==='0'&&closing.shop.unknownInvoices==='0'&&
    unsigned(opening.shop.exactDueMinor)&&unsigned(closing.shop.exactDueMinor));
  const completeDays=dueReady&&opening?.completeDay===true&&closing?.completeDay===true;
  const codes=[
    ...(!completeEvents?['RECORDED_EVENT_SOURCE_INCOMPLETE']:[]),
    ...(!operating?['RECORDED_COST_OR_TAX_SOURCE_INCOMPLETE']:[]),
    ...(!dueReady?['HISTORICAL_RECEIVABLES_INCOMPLETE']:[]),
    ...(dueReady&&!completeDays?['HISTORICAL_CLOSE_AT_CURRENT_SNAPSHOT']:[]),
    'BANK_PROVIDER_SETTLEMENT_NOT_VERIFIED',
    'OPENING_BALANCE_NOT_IMPLEMENTED',
    'ACCOUNT_EVENT_MAPPING_NOT_IMPLEMENTED',
    'BALANCED_JOURNAL_POSTING_NOT_IMPLEMENTED',
    'TRIAL_BALANCE_AND_PERIOD_CLOSE_NOT_IMPLEMENTED'
  ];
  return {
    version:1,scope:'SHOP_READ_ONLY',from:dates?input!.from:'',to:dates?input!.to:'',
    outcome:'GL_NOT_READY',canPostJournal:false,trialBalanceAvailable:false,
    auditedNetProfitAvailable:false,providerSettlementVerified:false,
    eventSources:completeEvents?'RECORDED_SOURCE_AVAILABLE':'SOURCE_INCOMPLETE',
    operatingSources:operating?'RECORDED_OPERATING_EVIDENCE_AVAILABLE':'SOURCE_INCOMPLETE',
    historicalReceivables:dueReady?'KNOWN_AT_SNAPSHOT':'RECORDED_HISTORY_INCOMPLETE',
    openingClosingCutoff:dueReady?(completeDays?'FULL_DAYS':'CURRENT_SNAPSHOT'):'UNKNOWN',
    chartOfAccounts:'CONFIGURATION_AVAILABLE',journalWriter:'NOT_IMPLEMENTED',
    trialBalanceAndClose:'NOT_IMPLEMENTED',
    blockerCodes:codes,
    sourceOperatingBlockers:Array.isArray(op?.blockers)?
      op!.blockers.filter(x=>typeof x==='string'&&/^[A-Z][A-Z0-9_]{2,100}$/.test(x)).slice(0,30):[]
  };
}
