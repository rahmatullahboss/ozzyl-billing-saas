/**
 * GL05CD: Operational handoff from the existing independent READ-ONLY AP gate.
 * It does not collect, sign, approve, store, or manufacture financial evidence.
 * This helper can never return FINANCIAL_POSTING_GO.
 */
import {spawnSync} from 'node:child_process';
import {resolve,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';

const count=/^(0|[1-9][0-9]*)$/;
const required={
 schema:'Canonical PostgreSQL source migration receipts and full SHA-256 lineage must match live installed schema before any account review.',
 source:'Recorded supplier purchase receipt(s) and matching immutable payable(s) for an actual merchant, with document identity and physical inventory provenance.',
 mapping:'Current Owner-selected Supplier AP LIABILITY mapping revision and independent accountant review; a saved mapping alone is not approval.',
 journal:'Source-locked receipt/payable digest, mapped Inventory Asset/AP balanced journal receipt and immutable audit independently reconciled. Restricted posting contract reviewed before any authorization.',
 settlement:'Independently reconciled bank/mobile statement or cash-handover voucher with transaction identity, actor and amount. POS recorded-only payment is not external disbursement.',
 security:'Maintain FORCE RLS, owner/tenant restrictions and generic app journal write denial until a separately reviewed controlled release.'
};
export function projectSupplierApAcceptanceHandoff(gate){
 if(!gate||gate.mode!=='SUPPLIER_AP_JOURNAL_READINESS_READONLY'||
  gate.status!=='NO_GO'||gate.releaseGateBlocked!==true||
  gate.apJournalVerified!==false||gate.apBankDisbursementVerified!==false||
  gate.apInventorySourceCovered!==false||gate.canPostJournal!==false||
  !gate.boundedObservation||typeof gate.boundedObservation!=='object'||
  !Array.isArray(gate.reasons)||
  gate.reasons.some(x=>typeof x!=='string'||!/^[A-Z][A-Z0-9_]{2,95}$/.test(x))||
  gate.readOnly!==true||gate.liveProductionWrites!==0||
  gate.scope!=='BOUNDED_AGGREGATES_NO_PII')
  throw Error('GL05CD_INVALID_GATE_PROOF');
 const b=gate.boundedObservation;
 const fields=['receipts','payables','recordedPayments','returns','allJournals',
  'apNamedJournals','apNamedFunctions','mappingRevisionsWithApSlot',
  'currentValidApMappingShops'];
 for(const k of fields)if(typeof b[k]!=='string'||!count.test(b[k])||
  BigInt(b[k])>10001n)throw Error('GL05CD_INVALID_BOUNDED_'+k);
 const schema=gate.canonicalSchemaProof;
 if(!schema||typeof schema.verified!=='boolean'||
  !Number.isSafeInteger(schema.verifiedCount)||schema.verifiedCount<0||
  typeof gate.liveSchemaMigrations!=='string'||
  !count.test(gate.liveSchemaMigrations))throw Error('GL05CD_INVALID_SCHEMA_PROOF');
 if(schema.verified&&schema.verifiedCount!==Number(gate.liveSchemaMigrations))
  throw Error('GL05CD_SCHEMA_COUNT_CONFLICT');
 const reasons=new Set(gate.reasons);
 const hasSource=BigInt(b.receipts)>0n&&BigInt(b.payables)>0n;
 const hasMapping=BigInt(b.currentValidApMappingShops)>0n;
 const status={
  schema:schema.verified?'TECHNICAL_SCHEMA_VERIFIED':'SCHEMA_REVIEW_REQUIRED',
  source:!hasSource?'REAL_SOURCE_ABSENT':'SOURCE_PRESENT_NOT_CERTIFIED',
  mapping:!hasMapping?'MAPPING_ABSENT':'SAVED_MAPPING_NOT_INDEPENDENT_APPROVAL',
  journal:'SOURCE_JOURNAL_INDEPENDENT_REVIEW_REQUIRED',
  settlement:'EXTERNAL_DISBURSEMENT_UNVERIFIED',
  security:reasons.has('GL_OR_AP_ROLE_BOUNDARY_UNSAFE')?
   'SECURITY_BOUNDARY_REVIEW_REQUIRED':'FINANCIAL_WRITER_REMAINS_DENIED'
 };
 const basis={
  receipts:b.receipts,payables:b.payables,recordedPayments:b.recordedPayments,
  returns:b.returns,allJournals:b.allJournals,
  currentValidApMappingShops:b.currentValidApMappingShops,
  schemaMigrations:gate.liveSchemaMigrations,checksumVerified:schema.verified
 };
 return {
  mode:'SUPPLIER_AP_INDEPENDENT_HANDOFF_NON_APPROVAL' ,
  status:'BLOCKED_EXTERNAL_FINANCIAL_EVIDENCE',
  canPostJournal:false,
  allApprovalsCollected:false,
  independentBankSettlementVerified:false,
  productionWrites:0,
  readOnly:true,
  evidenceBasis:basis,
  requiredEvidence:Object.entries(required).map(([id,requirement])=>({
   id,status:status[id],requirement,alreadyApproved:false
  })),
  blockingReasons:[...reasons],
  instruction:'Provide genuine merchant data and separate written accountant/bank review; rerun restricted admission, security and reconciliation gates. Do not grant app financial writer based on this handoff.'
 };
}
if(process.argv.includes('--live-readonly')){
 if(process.argv.slice(2).length!==1)throw Error('GL05CD_UNSUPPORTED_ARG');
 const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');
 const audit=spawnSync(process.execPath,[
  resolve(root,'scripts/gl05aw-supplier-ap-journal-gate-readonly.mjs'),
  '--live-readonly'],{cwd:root,encoding:'utf8',timeout:35000,maxBuffer:3e6});
 if(audit.status!==2||audit.stderr||!audit.stdout.trim())
  throw Error('GL05CD_INDEPENDENT_AUDITOR_NOT_VERIFIED');
 const report=projectSupplierApAcceptanceHandoff(JSON.parse(audit.stdout.trim()));
 process.stdout.write(JSON.stringify(report)+'\n');
 process.exitCode=2; // Approval intentionally denied: not an automatic GO gate.
}
