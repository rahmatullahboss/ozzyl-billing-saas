/**
 * GL-05 foundation: exact journal proposal validation only.
 * Not a source mapper, authorization, ledger, idempotency store or DB writer.
 * All inputs must eventually come from a locked, tenant-authorized server transaction.
 */
import {createHash} from 'node:crypto';
import type {OpeningAccount} from '../../shared/gl-opening-draft.js';

export type JournalAccount=OpeningAccount&{shopId:string};
export type JournalLine={lineId:string;accountId:string;accountRevision:string;
  side:'DEBIT'|'CREDIT';amountMinor:string};
export type JournalProposal={shopId:string;effectiveDay:string;sourceKind:string;sourceId:string;
  sourceDigest:string;lines:readonly JournalLine[]};
export type JournalCheck={mode:'PROPOSAL_ONLY';valid:boolean;blockers:string[];
  debitMinor:string|null;creditMinor:string|null;sourceKey:string|null;proposalDigest:string|null;
  canPostJournal:false};
const uuid=(x:unknown):x is string=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(x);
const kind=(x:unknown):x is string=>typeof x==='string'&&/^[A-Z][A-Z0-9_]{1,79}$/.test(x);
const id=(x:unknown):x is string=>typeof x==='string'&&/^[A-Za-z0-9_.:-]{1,160}$/.test(x);
const digest=(x:unknown):x is string=>typeof x==='string'&&/^[0-9a-f]{64}$/.test(x);
const positive=(x:unknown):x is string=>typeof x==='string'&&/^[1-9][0-9]{0,18}$/.test(x)&&BigInt(x)<=9223372036854775807n;
const day=(x:unknown):x is string=>typeof x==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(x)&&
  x>='2000-01-01'&&x<='9998-12-31'&&Number.isFinite(Date.parse(x+'T00:00:00Z'))&&
  new Date(x+'T00:00:00Z').toISOString().slice(0,10)===x;
const hash=(data:unknown)=>createHash('sha256').update(JSON.stringify(data)).digest('hex');
const MAX=9223372036854775807n;

function shape(proposal:JournalProposal,accounts:readonly JournalAccount[],historical=false):JournalCheck{
  const problems=new Set<string>();
  const sourceValid=uuid(proposal.shopId)&&kind(proposal.sourceKind)&&id(proposal.sourceId)&&
    digest(proposal.sourceDigest)&&day(proposal.effectiveDay);
  if(!sourceValid)problems.add('INVALID_SOURCE_OR_DATE');
  const amap=new Map<string,JournalAccount>();
  for(const a of accounts){
    if(a.shopId!==proposal.shopId)continue;
    if(amap.has(a.id))problems.add('DUPLICATE_CHART_ACCOUNT');
    amap.set(a.id,a);
  }
  let debit=0n,credit=0n,known=true;
  const lineIds=new Set<string>();
  if(!Array.isArray(proposal.lines)||proposal.lines.length<2||proposal.lines.length>1000){
    problems.add('INVALID_LINE_COUNT');known=false;
  }
  const lines=Array.isArray(proposal.lines)?proposal.lines.slice(0,1000):[];
  for(const l of lines){
    if(!l||!id(l.lineId)||lineIds.has(l.lineId)){problems.add('DUPLICATE_OR_INVALID_LINE_ID');known=false;continue;}
    lineIds.add(l.lineId);
    const a=amap.get(l.accountId);
    if(!uuid(l.accountId)||!a||(!historical&&!a.active))problems.add('INVALID_OR_INACTIVE_ACCOUNT');
    if(!positive(l.accountRevision)||!a||a.revision!==l.accountRevision)problems.add('ACCOUNT_REVISION_MISMATCH');
    if(!positive(l.amountMinor)||(l.side!=='DEBIT'&&l.side!=='CREDIT')){
      problems.add('INVALID_AMOUNT_OR_SIDE');known=false;continue;
    }
    if(l.side==='DEBIT')debit+=BigInt(l.amountMinor);else credit+=BigInt(l.amountMinor);
  }
  if(debit>MAX||credit>MAX){problems.add('AGGREGATE_OVERFLOW');known=false;}
  if(!known||debit!==credit||debit===0n)problems.add('UNBALANCED_OR_EMPTY');
  const valid=problems.size===0;
  // Source identity deliberately excludes date, revision digest and journal lines:
  // changed payload for the same source must conflict rather than post a second time.
  const sourceKey=sourceValid?hash(['GL_SOURCE_V1',proposal.shopId,proposal.sourceKind,proposal.sourceId]):null;
  const canonicalLines=valid?[...lines].sort((a,b)=>a.lineId<b.lineId?-1:a.lineId>b.lineId?1:0)
    .map(l=>[l.lineId,l.accountId,l.accountRevision,l.side,l.amountMinor]):null;
  return {mode:'PROPOSAL_ONLY',valid,blockers:[...problems],debitMinor:known?String(debit):null,
    creditMinor:known?String(credit):null,sourceKey,
    proposalDigest:valid?hash(['GL_PROPOSAL_V1',sourceKey,proposal.effectiveDay,proposal.sourceDigest,canonicalLines]):null,
    canPostJournal:false};
}

export function checkJournalProposal(proposal:JournalProposal,accounts:readonly JournalAccount[]):JournalCheck{
  const result=shape(proposal,accounts);
  if(proposal.sourceKind==='JOURNAL_REVERSAL')return {...result,valid:false,
    blockers:[...result.blockers,'REVERSAL_REQUIRES_ORIGINAL'],proposalDigest:null};
  return result;
}

/** Compare a retry with the canonical stored receipt, not with a user flag. */
export function compareJournalReceipt(candidate:JournalCheck,receipt:{sourceKey:string;proposalDigest:string}|null):
  'INVALID'|'NO_RECEIPT'|'EXACT_REPLAY'|'SOURCE_CONFLICT'{
  if(!candidate.valid||!candidate.sourceKey||!candidate.proposalDigest)return 'INVALID';
  if(!receipt)return 'NO_RECEIPT';
  return receipt.sourceKey===candidate.sourceKey&&receipt.proposalDigest===candidate.proposalDigest?
    'EXACT_REPLAY':'SOURCE_CONFLICT';
}

/** Reversal uses the original immutable journal snapshot and historical account
 * revision, not a fresh mapping or current active flag. Caller must prove the
 * persisted original, open period, same shop and one-reversal uniqueness in PG.
 * This function is a proposal only and cannot authorize or execute a reversal.
 */
export function proposeJournalReversal(original:{journalId:string;proposal:JournalProposal;storedDigest:string},
  historicalAccounts:readonly JournalAccount[],shopId:string,effectiveDay:string):
  {proposal:JournalProposal;check:JournalCheck}|null{
  const prior=shape(original.proposal,historicalAccounts,true);
  if(!uuid(original.journalId)||original.proposal.shopId!==shopId||!prior.valid||
    prior.proposalDigest!==original.storedDigest||original.proposal.sourceKind==='JOURNAL_REVERSAL'||
    !day(effectiveDay)||effectiveDay<original.proposal.effectiveDay)return null;
  const proposal:JournalProposal={shopId,effectiveDay,sourceKind:'JOURNAL_REVERSAL',
    sourceId:original.journalId,sourceDigest:original.storedDigest,
    lines:original.proposal.lines.map(l=>({...l,side:l.side==='DEBIT'?'CREDIT':'DEBIT'}))};
  const check=shape(proposal,historicalAccounts,true);
  return check.valid?{proposal,check}:null;
}
