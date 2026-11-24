/**
 * ACTIVE G16 warranty replacement: read-only, original-identity preflight.
 * This does not authorize a replacement POST. The approved cross-domain writer
 * MUST lock and recheck every fact in its original stock/finance transaction.
 */
import type {PoolClient} from 'pg';
import type {ShopActor} from '../auth.js';
import {g16RuntimeEnabled,prepareG16ImmediateFinanceSourceTx} from '../branch/g16-immediate-sale.js';
import {commerceDeploymentEnabled} from '../../shared/commerce-capability-policy.js';
import {normalizeSerialNumber} from '../electronics-serial-domain.js';
import {readEmiPlan,type EmiDetail} from '../showroom-emi-repository.js';
import {readG16ExactWarrantyFinancesTx} from './exchange-g16-financial-quote.js';

export class G16WarrantyPreflightError extends Error{
 constructor(readonly code:string,readonly statusCode=409){super(code);}
}
const deny=(code:string,status=409):never=>{throw new G16WarrantyPreflightError(code,status);};

/**
 * Original invoice EMI is NOT fungible exchange credit. An ACTIVE agreement,
 * even when paid off, needs a separate owner-signed reconciliation before a
 * replacement writer may alter the original invoice receivable. This is an
 * advisory, shop-scoped read through the existing EMI repository, not a money
 * posting, payment transfer, cancellation or schedule mutation.
 */
export async function readG16WarrantyOriginalEmiReviewTx(tx:PoolClient,shop:string,invoiceId:string,
 lockActivePlan=false){
 const schema=(await tx.query<{ready:boolean}>(
  "SELECT to_regclass('public.showroom_emi_plans') IS NOT NULL AS ready")).rows[0]?.ready===true;
 if(!schema)return {schemaReady:false,activePlanId:null,effectiveStatus:null,
  remainingDueMinor:null,currentRevision:null,signedTerms:null,
  principalMinor:null,paidBaselineMinor:null,ownerReconciliationRequired:true};
 // The original invoice must already be locked by the composer before a
 // plan row lock. Canonical EMI reschedule/cancel writers follow the same
 // invoice -> plan order. This cannot be used by the public preview route.
 const active=await tx.query<{id:string}>(`SELECT id FROM showroom_emi_plans
  WHERE shop_id=$1 AND invoice_id=$2 AND status='ACTIVE'
  ORDER BY created_at DESC,id DESC LIMIT 2
  ${lockActivePlan?'FOR UPDATE':''}`,[shop,invoiceId]);
 if(active.rows.length>1)deny('G16_WARRANTY_EMI_MULTIPLE_ACTIVE_PLANS');
 if(!active.rows.length)return {schemaReady:true,activePlanId:null,effectiveStatus:null,
  remainingDueMinor:null,currentRevision:null,signedTerms:null,
  principalMinor:null,paidBaselineMinor:null,ownerReconciliationRequired:false};
 const plan:EmiDetail=await readEmiPlan(tx,shop,active.rows[0].id);
 if(plan.invoiceId!==invoiceId)deny('G16_WARRANTY_EMI_INVOICE_MISMATCH');
 return {schemaReady:true,activePlanId:plan.planId,effectiveStatus:plan.effectiveStatus,
  remainingDueMinor:String(plan.finances.remainingDueMinor),
  currentRevision:plan.revisionNo,signedTerms:plan.current.terms,
  principalMinor:String(plan.current.principalMinor),
  paidBaselineMinor:String(plan.current.paidBaselineMinor),
  ownerReconciliationRequired:true};
}

export type G16WarrantyExchangeReadInput={
  claimId:string;replacementSerialNumber:string;sourceLocationId:string;
  coveragePolicy:'NEW_SALE_TERMS'|'REMAINING_ORIGINAL_TERMS';
  customerAgreedSubstituteOrUpgrade?:true;
  /** INTERNAL composer CAS witness only. Public GET intentionally omits it. */
  expectedOriginalEmiRevision?:number|null;
};
/**
 * Shared ORIGINAL evidence reader. The public route always uses `locked=false`
 * and never writes. Only the future original one-transaction composer may
 * request locks; this is NOT permission to commit an ACTIVE exchange.
 */
async function exactWarrantyEvidenceTx(
 tx:PoolClient,actor:ShopActor,sessionHash:string|null,
 input:G16WarrantyExchangeReadInput,locked:boolean
){
 const shop=actor.shopId;
 if(actor.role!=='OWNER')deny('G16_WARRANTY_REPLACEMENT_OWNER_REQUIRED',403);
 if(!g16RuntimeEnabled()||!commerceDeploymentEnabled('SERIAL_TRACKING','server',process.env))
  deny('G16_WARRANTY_REPLACEMENT_RUNTIME_DISABLED');
 const source=await prepareG16ImmediateFinanceSourceTx(tx,shop,actor,sessionHash,input.sourceLocationId);
 if(!source)deny('G16_WARRANTY_REPLACEMENT_ACTIVE_LOCATION_REQUIRED');
 let observedAuthorityEpoch:string|null=null;
 let foundInvoiceId:string|null=null;
 if(locked){
  // No privileged SQL/role/set_config override: only the original app login
  // inside the original shop-scoped transaction may lock posting evidence.
  const principal=await tx.query<{allowed:boolean}>(`
   SELECT session_user='ozzyl_app' AND current_user=session_user
     AND nullif(current_setting('app.shop_id',true),'')::uuid=$1 AS allowed`,[shop]);
  if(principal.rows[0]?.allowed!==true)
   deny('G16_WARRANTY_ORIGINAL_APP_PRINCIPAL_REQUIRED',403);
  // The normal app login has SELECT but intentionally cannot row-lock the
  // protected authority table. Observe its epoch now; the ORIGINAL G16
  // SECURITY DEFINER writer must recheck and FOR SHARE-lock the same epoch
  // before any physical/money mutation. Never broaden the app ACL.
  const authority=await tx.query<{epoch:string}>(`
   SELECT epoch::text AS epoch FROM g16_shop_authority
   WHERE shop_id=$1 AND mode='ACTIVE'`,[shop]);
  if(authority.rowCount!==1)deny('G16_WARRANTY_AUTHORITY_EPOCH_CHANGED',403);
  observedAuthorityEpoch=authority.rows[0].epoch;
  // Lock the ORIGINAL invoice first, as its actual sale/return/EMI writers do.
  // The claim-to-invoice lookup is only a locator; it is rechecked below.
  const found=await tx.query<{invoice_id:string}>(`
    SELECT l.invoice_id FROM warranty_claims c JOIN invoice_lines l
      ON l.shop_id=c.shop_id AND l.id=c.serial_invoice_line_id
    WHERE c.shop_id=$1 AND c.id=$2`,[shop,input.claimId]);
  if(found.rowCount!==1)deny('G16_WARRANTY_APPROVED_ORIGINAL_REQUIRED');
  foundInvoiceId=found.rows[0].invoice_id;
  const anchor=await tx.query(`
    SELECT id FROM invoices WHERE shop_id=$1 AND id=$2
      AND status='POSTED' AND tracked_order FOR UPDATE`,
   [shop,found.rows[0].invoice_id]);
  if(anchor.rowCount!==1)deny('G16_WARRANTY_ORIGINAL_INVOICE_CHANGED');
 }
 type OriginalProof={
  claim_id:string;serial_unit_id:string;serial_number:string;invoice_id:string;invoice_line_id:string;
  product_id:string;warranty_id:string;issue_branch_id:string;status:string;
  original_source_location_id:string;
 };
 const originalSql=`SELECT c.id AS claim_id,u.id AS serial_unit_id,u.serial_number,l.invoice_id,
   l.id AS invoice_line_id,l.product_id,w.id AS warranty_id,i.issue_branch_id,c.status,
    l.source_location_id AS original_source_location_id
   FROM warranty_claims c
   JOIN electronics_serial_units u ON u.shop_id=c.shop_id AND u.id=c.serial_unit_id
     AND u.invoice_line_id=c.serial_invoice_line_id AND u.state='DELIVERED'
   JOIN invoice_lines l ON l.shop_id=u.shop_id AND l.id=u.invoice_line_id
   JOIN invoices i ON i.shop_id=l.shop_id AND i.id=l.invoice_id
   JOIN inventory_locations origin ON origin.shop_id=l.shop_id AND origin.id=l.source_location_id
      AND origin.kind='SALEABLE' AND origin.active AND origin.branch_id=i.issue_branch_id
    JOIN electronics_serial_warranties w ON w.shop_id=u.shop_id AND w.unit_id=u.id AND w.invoice_line_id=l.id
   WHERE c.shop_id=$1 AND c.id=$2 AND c.status='REPLACEMENT_APPROVED'
     AND i.status='POSTED' AND i.tracked_order AND l.requires_delivery
     AND w.started_at IS NOT NULL AND w.started_at<=c.created_at
     AND (w.brand_expires_at>c.created_at OR w.shop_expires_at>c.created_at)
     AND EXISTS(SELECT 1 FROM warranty_claim_events e WHERE e.shop_id=c.shop_id
       AND e.claim_id=c.id AND e.status='REPLACEMENT_APPROVED')
     AND EXISTS(SELECT 1 FROM electronics_serial_events e WHERE e.shop_id=u.shop_id
       AND e.unit_id=u.id AND e.invoice_line_id=l.id AND e.event_type='DELIVERED'
       AND e.handover_line_id IS NOT DISTINCT FROM u.handover_line_id)
     -- A return of ANOTHER serial on the same invoice line is permissible.
     -- The selected serial must have no historical physical RETURNED event.
     AND NOT EXISTS(SELECT 1 FROM electronics_serial_events e WHERE e.shop_id=u.shop_id
       AND e.unit_id=u.id AND e.invoice_line_id=l.id AND e.event_type='RETURNED')
     AND NOT EXISTS(SELECT 1 FROM warranty_claims other WHERE other.shop_id=c.shop_id
       AND other.serial_unit_id=u.id AND other.id<>c.id
       AND other.status IN ('OPEN','IN_REPAIR','REPLACEMENT_APPROVED'))
     AND NOT EXISTS(SELECT 1 FROM invoice_order_return_lines r WHERE r.shop_id=c.shop_id
       AND r.invoice_line_id=l.id)`;
 const original=await tx.query<OriginalProof>(originalSql,[shop,input.claimId]);
 if(original.rows.length!==1)deny('G16_WARRANTY_APPROVED_ORIGINAL_REQUIRED');
 let c=original.rows[0];
 if(locked&&c.invoice_id!==foundInvoiceId)
   deny('G16_WARRANTY_ORIGINAL_INVOICE_CHANGED');
 if(c.issue_branch_id!==source!.branchId)deny('G16_WARRANTY_REPLACEMENT_ORIGINAL_BRANCH_REQUIRED');
  if(!c.original_source_location_id)deny('G16_WARRANTY_REPLACEMENT_ORIGINAL_LOCATION_REQUIRED');
 const replacementSql=`
   SELECT u.id,u.serial_number,u.product_id FROM electronics_serial_units u
   JOIN electronics_serial_pack_memberships m ON m.shop_id=u.shop_id AND m.unit_id=u.id
   JOIN inventory_locations loc ON loc.shop_id=u.shop_id
     AND loc.id=COALESCE(u.custody_location_id,m.location_id)
   JOIN location_stock s ON s.shop_id=u.shop_id AND s.location_id=loc.id
     AND s.product_id=u.product_id
   WHERE u.shop_id=$1 AND u.serial_key=$2 AND u.state='AVAILABLE'
    AND u.invoice_line_id IS NULL AND u.custody_phase IN ('ORIGIN','AT_LOCATION')
    AND COALESCE(u.custody_location_id,m.location_id)=$3 AND m.box_id IS NULL
    AND loc.kind='SALEABLE' AND loc.active AND loc.branch_id=$4
    AND s.physical_base>s.reserved_base
    AND u.id<>$5`;
 const chosenArgs=[shop,normalizeSerialNumber(input.replacementSerialNumber),
   input.sourceLocationId,source!.branchId,c.serial_unit_id];
 const chosen=await tx.query<{id:string;serial_number:string;product_id:string}>(
   replacementSql,chosenArgs);
 if(chosen.rows.length!==1)deny('G16_WARRANTY_REPLACEMENT_SERIAL_UNAVAILABLE');
 const replacement=chosen.rows[0];
 if(locked){
  // Original G16 stock writers lock invoice -> product -> serial, so acquire
  // the same order here. Do not lock old/new serial before product: concurrent
  // checkout/return would then be able to deadlock against this composer.
  for(const productId of [...new Set([c.product_id,replacement.product_id])].sort()){
   const product=await tx.query(`
    SELECT id FROM catalog_products
    WHERE shop_id=$1 AND id=$2 AND active AND track_stock
      AND unit_code='PCS' FOR UPDATE`,[shop,productId]);
   if(product.rowCount!==1)deny('G16_WARRANTY_PRODUCT_CHANGED');
  }
  // Under the original catalog locks re-run every immutable entitlement,
  // approval, historical return and original serial ownership predicate.
  // Both serials are now locked; reject stale concurrent claims or sales.
  const stableOriginal=await tx.query<OriginalProof>(
    originalSql+' FOR UPDATE OF c,u',[shop,input.claimId]);
  if(stableOriginal.rowCount!==1||
    stableOriginal.rows[0].serial_unit_id!==c.serial_unit_id||
    stableOriginal.rows[0].invoice_id!==c.invoice_id||
    stableOriginal.rows[0].invoice_line_id!==c.invoice_line_id||
    stableOriginal.rows[0].product_id!==c.product_id||
    stableOriginal.rows[0].warranty_id!==c.warranty_id||
    stableOriginal.rows[0].original_source_location_id!==c.original_source_location_id)
    deny('G16_WARRANTY_APPROVED_ORIGINAL_CHANGED');
  c=stableOriginal.rows[0];
  // The normal app role cannot row-lock location_stock; the original G16
  // SECURITY DEFINER physical writer MUST acquire it and recheck available
  // stock and authority epoch before a single financial/physical commit.
  const stableReplacement=await tx.query<{id:string;serial_number:string;product_id:string}>(
    replacementSql+' FOR UPDATE OF u',chosenArgs);
  if(stableReplacement.rowCount!==1||
    stableReplacement.rows[0].id!==replacement.id||
    stableReplacement.rows[0].product_id!==replacement.product_id||
    stableReplacement.rows[0].serial_number!==replacement.serial_number)
    deny('G16_WARRANTY_REPLACEMENT_SERIAL_CHANGED');
 }
 const agreed=input.customerAgreedSubstituteOrUpgrade===true;
 if(agreed&&input.coveragePolicy!=='NEW_SALE_TERMS')deny('G16_WARRANTY_SUBSTITUTE_NEW_TERMS_REQUIRED');
 if(!agreed&&replacement.product_id!==c.product_id)deny('G16_WARRANTY_SAME_PRODUCT_REQUIRED');
 if(input.coveragePolicy==='REMAINING_ORIGINAL_TERMS'){
  if(replacement.product_id!==c.product_id)deny('G16_WARRANTY_CARRYOVER_SAME_PRODUCT_REQUIRED');
  const ready=(await tx.query<{ready:boolean}>("SELECT to_regprocedure('public.serial_warranty_carryover_commit_guard()') IS NOT NULL AS ready")).rows[0]?.ready;
  if(!ready)deny('G16_WARRANTY_CARRYOVER_SCHEMA_PENDING');
  const still=(await tx.query('SELECT 1 FROM electronics_serial_warranties WHERE shop_id=$1 AND id=$2 AND (brand_expires_at>transaction_timestamp() OR shop_expires_at>transaction_timestamp())',[shop,c.warranty_id])).rowCount;
  if(!still)deny('G16_WARRANTY_CARRYOVER_EXPIRED');
 }
 const originalEmi=await readG16WarrantyOriginalEmiReviewTx(
   tx,shop,c.invoice_id,locked);
 if(locked){
  // A cached signed installment agreement is never authority to exchange.
  // Capture the exact original EMI revision under its row lock. The original
  // EMI writers independently require owner-signed reschedule/cancellation
  // when the canonical return changes receivable.
  if(!originalEmi.schemaReady)deny('G16_WARRANTY_EMI_SCHEMA_UNAVAILABLE');
  if(input.expectedOriginalEmiRevision===undefined||
     (input.expectedOriginalEmiRevision!==null&&
       (!Number.isSafeInteger(input.expectedOriginalEmiRevision)||
        input.expectedOriginalEmiRevision<1)))
    deny('G16_WARRANTY_EXPECTED_EMI_REVISION_REQUIRED',422);
  if(input.expectedOriginalEmiRevision!==originalEmi.currentRevision)
    deny('G16_WARRANTY_EMI_REVISION_STALE');
 }
  const financialPosition=await readG16ExactWarrantyFinancesTx(tx,shop,c.invoice_id,
    c.invoice_line_id,replacement.product_id);
 return {eligible:true,advisoryOnly:true,postingAllowed:false,
  claimId:c.claim_id,originalSerialUnitId:c.serial_unit_id,originalSerialNumber:c.serial_number,
  originalInvoiceId:c.invoice_id,originalInvoiceLineId:c.invoice_line_id,
  originalWarrantyId:c.warranty_id,originalProductId:c.product_id,
  replacementSerialUnitId:replacement.id,replacementSerialNumber:replacement.serial_number,
  replacementProductId:replacement.product_id,sourceLocationId:input.sourceLocationId,
   originalReturnLocationId:c.original_source_location_id,
   replacementSaleableLocationId:input.sourceLocationId,
  issueBranchId:source!.branchId,coveragePolicy:input.coveragePolicy,
  customerAgreedSubstituteOrUpgrade:agreed,originalEmi,financialPosition,
  ...(locked?{originalIdentityRowsLocked:true as const,
    protectedLocationWriterStillRequired:true as const,
    observedAuthorityEpoch:observedAuthorityEpoch!}:{}),
  reason:'G10_ACTIVE_LOCATION_WRITER_PENDING'};
}

/** Safe existing HTTP preflight — advisory only, no transactional row locks. */
export async function readG16WarrantyReplacementPreflightTx(
 tx:PoolClient,actor:ShopActor,sessionHash:string|null,
 input:G16WarrantyExchangeReadInput
){
 return exactWarrantyEvidenceTx(tx,actor,sessionHash,input,false);
}

/**
 * INTERNAL one-transaction composer prerequisite, not an authorization to
 * post or an API: original invoice, approved claim/old serial, new saleable
 * serial/location stock and both catalog price rows are locked/rechecked.
 * The original G16 physical, G10 money and warranty posting gates remain
 * unchanged and MUST still be passed by an approved one-transaction writer.
 */
export async function lockG16WarrantyExchangeEvidenceTx(
 tx:PoolClient,actor:ShopActor,sessionHash:string|null,
 input:G16WarrantyExchangeReadInput
){
 return exactWarrantyEvidenceTx(tx,actor,sessionHash,input,true);
}

/**
 * Agent 2 QA-only ORIGINAL physical lock handoff, NOT a movement or money
 * writer. Requires the separate Agent 1/A00-reviewed G16 SECURITY DEFINER
 * candidate. Never installs it or silently falls back to app table grants.
 * The same PoolClient must already hold all claim/serial/invoice/EMI locks.
 */
export async function lockG16WarrantyProtectedSourcesTx(
 tx:PoolClient,actor:ShopActor,sessionHash:string|null,
 proof:Awaited<ReturnType<typeof lockG16WarrantyExchangeEvidenceTx>>
){
 if(actor.role!=='OWNER'||!sessionHash||
    !proof.originalIdentityRowsLocked||
    proof.originalIdentityRowsLocked!==true||
    proof.postingAllowed!==false||
    !/^[1-9][0-9]*$/.test(proof.observedAuthorityEpoch??'')||
    proof.claimId.length===0||
    proof.originalSerialUnitId===proof.replacementSerialUnitId)
   deny('G16_WARRANTY_PROTECTED_SOURCE_IDENTITY_REQUIRED',403);
 const shop=actor.shopId;
 const installed=await tx.query<{ready:boolean}>(`
  SELECT to_regprocedure(
  'public.g16_warranty_exchange_lock_sources(uuid,uuid,uuid,uuid,uuid,uuid,uuid,text,bigint)'
  ) IS NOT NULL AS ready`);
 if(installed.rows[0]?.ready!==true)
   deny('G16_WARRANTY_PROTECTED_SOURCE_SQL_NOT_ADMITTED');
 const result=await tx.query<{proof:{
   claimId:string;originalInvoiceId:string;originalUnitId:string;
   replacementUnitId:string;originalLocationId:string;replacementLocationId:string;
   issueBranchId:string;authorityEpoch:number;originalProductId:string;
   replacementProductId:string;sourceRowsLocked:boolean;postingAllowed:boolean
 }}>(`
  SELECT public.g16_warranty_exchange_lock_sources(
    $1,$2,$3,$4,$5,$6,$7,$8,$9::bigint) AS proof`,[
    shop,proof.claimId,proof.originalSerialUnitId,proof.replacementSerialUnitId,
    proof.originalReturnLocationId,proof.replacementSaleableLocationId,
    actor.id,sessionHash,proof.observedAuthorityEpoch
  ]);
 const r=result.rows[0]?.proof;
 if(!r||r.claimId!==proof.claimId||
    r.originalInvoiceId!==proof.originalInvoiceId||
    r.originalUnitId!==proof.originalSerialUnitId||
    r.replacementUnitId!==proof.replacementSerialUnitId||
    r.originalLocationId!==proof.originalReturnLocationId||
    r.replacementLocationId!==proof.replacementSaleableLocationId||
    r.issueBranchId!==proof.issueBranchId||
    String(r.authorityEpoch)!==proof.observedAuthorityEpoch||
    r.originalProductId!==proof.originalProductId||
    r.replacementProductId!==proof.replacementProductId||
    r.sourceRowsLocked!==true||r.postingAllowed!==false)
   deny('G16_WARRANTY_PROTECTED_SOURCE_RECEIPT_MISMATCH');
 return Object.freeze({
   ...proof,originalProtectedLocationRowsLocked:true as const,
   protectedPhysicalPostingWriterStillRequired:true as const,
   restrictedMoneyAuthorityStillRequired:true as const,
   postingAllowed:false as const
 });
}
