/**
 * V11-12: opening balance draft preflight, NOT financial authority.
 * Owner-selected account IDs and evidence references are proposals only.
 * No persistence, journal authorization, source verification or balance writes.
 */
export type OpeningAccountKind='ASSET'|'LIABILITY'|'EQUITY'|'REVENUE'|'EXPENSE';
export type OpeningAccount={id:string;code:string;name:string;kind:OpeningAccountKind;active:boolean;revision:string};
export const openingSourceKinds={
  RECEIVABLE_POS:'ASSET',RECEIVABLE_LEGACY:'ASSET',CASH:'ASSET',
  BANK:'ASSET',MOBILE:'ASSET',INVENTORY:'ASSET',SUPPLIER_PAYABLE:'LIABILITY',
  TAX_LIABILITY:'LIABILITY',OTHER_LIABILITY:'LIABILITY',EQUITY:'EQUITY'
} as const;
export type OpeningSource=keyof typeof openingSourceKinds;
export const openingSources=Object.keys(openingSourceKinds) as OpeningSource[];
export type OpeningDraftLine={source:OpeningSource;accountId:string;accountRevision:string;
  evidenceRef:string;amountMinor:string;side:'DEBIT'|'CREDIT'};
export type OpeningDraftCheck={mode:'DRAFT_PREFLIGHT_ONLY';debitMinor:string|null;
  creditMinor:string|null;differenceMinor:string|null;balanced:boolean;
  complete:boolean;blockers:string[];canImportOpeningBalances:false;canPostJournal:false;
  evidenceVerified:false};
const integer=(v:unknown):v is string=>typeof v==='string'&&/^(0|[1-9]\d{0,18})$/.test(v);
const ref=(v:unknown):v is string=>typeof v==='string'&&v.trim()===v&&v.length>0&&v.length<=160;
const max=9223372036854775807n;
/** Convert typed taka to poisha exactly; no rounding, coercion or missing-as-zero. */
export function parseOpeningTaka(value:string):string|null{
  if(!/^(0|[1-9]\d{0,16})(\.\d{1,2})?$/.test(value))return null;
  const [whole,frac='']=value.split('.');
  const minor=BigInt(whole)*100n+BigInt(frac.padEnd(2,'0'));
  return minor<=max?String(minor):null;
}

export function openingAccountCandidates(accounts:readonly OpeningAccount[],source:OpeningSource):OpeningAccount[]{
  if(!Object.hasOwn(openingSourceKinds,source))return [];
  return accounts.filter(a=>a.active===true&&a.kind===openingSourceKinds[source]&&
    ref(a.id)&&integer(a.revision)&&a.revision!=='0').sort((a,b)=>a.code.localeCompare(b.code));
}

/** Require an explicit line (including evidenced zero) for every source group.
 * Multiple records per source are allowed; source references must be unique
 * within their source group. Account ID/revision must match the supplied chart.
 * This checks a proposal only; server-side source and shop authorization remain necessary.
 */
export function checkOpeningDraft(accounts:readonly OpeningAccount[],lines:readonly OpeningDraftLine[]):OpeningDraftCheck{
  const blockers=new Set<string>(),seen=new Set<string>(),covered=new Set<OpeningSource>();
  const accountMap=new Map<string,OpeningAccount>();
  for(const account of accounts){
    if(accountMap.has(account.id))blockers.add('DUPLICATE_CHART_ACCOUNT');
    accountMap.set(account.id,account);
  }
  let debit=0n,credit=0n,amountsKnown=true;
  if(lines.length>1000)blockers.add('TOO_MANY_DRAFT_LINES');
  for(const line of lines.slice(0,1000)){
    if(!Object.hasOwn(openingSourceKinds,line.source)){blockers.add('INVALID_SOURCE');amountsKnown=false;continue;}
    const account=accountMap.get(line.accountId);
    const expected=openingSourceKinds[line.source];
    let valid=true;
    if(!account||account.active!==true||account.kind!==expected){
      blockers.add('INVALID_ACCOUNT:'+line.source);valid=false;
    }else if(!integer(line.accountRevision)||line.accountRevision==='0'||account.revision!==line.accountRevision){
      blockers.add('STALE_ACCOUNT:'+line.source);valid=false;
    }
    if(!ref(line.evidenceRef)){blockers.add('MISSING_EVIDENCE_REF:'+line.source);valid=false;}
    else{
      const key=line.source+'\u0000'+line.evidenceRef;
      if(seen.has(key)){blockers.add('DUPLICATE_EVIDENCE_REF:'+line.source);valid=false;}
      seen.add(key);
    }
    if(!integer(line.amountMinor)||BigInt(line.amountMinor)>max){
      blockers.add('INVALID_AMOUNT:'+line.source);amountsKnown=false;valid=false;
    }else if(line.side!=='DEBIT'&&line.side!=='CREDIT'){
      blockers.add('INVALID_SIDE:'+line.source);amountsKnown=false;valid=false;
    }else{
      // Assets and liabilities use their normal side; equity can be negative.
      if(expected!=='EQUITY'&&line.side!==(expected==='ASSET'?'DEBIT':'CREDIT')){
        blockers.add('INVALID_SIDE:'+line.source);valid=false;
      }
      if(line.side==='DEBIT')debit+=BigInt(line.amountMinor);else credit+=BigInt(line.amountMinor);
    }
    if(valid)covered.add(line.source);
  }
  for(const source of openingSources)if(!covered.has(source))blockers.add('MISSING_SOURCE:'+source);
  if(debit>max||credit>max){blockers.add('TOTAL_OUT_OF_RANGE');amountsKnown=false;}
  if(lines.length>1000)amountsKnown=false;
  const balanced=amountsKnown&&debit===credit;
  if(!balanced)blockers.add('UNBALANCED_OR_UNKNOWN');
  const complete=blockers.size===0;
  return {mode:'DRAFT_PREFLIGHT_ONLY',debitMinor:amountsKnown?String(debit):null,
    creditMinor:amountsKnown?String(credit):null,differenceMinor:amountsKnown?String(debit-credit):null,
    balanced,complete,blockers:[...blockers],canImportOpeningBalances:false,canPostJournal:false,evidenceVerified:false};
}
