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
export async function readG16WarrantyOriginalEmiReviewTx(tx:PoolClient,shop:string,invoiceId:string){
 const schema=(await tx.query<{ready:boolean}>(
  "SELECT to_regclass('public.showroom_emi_plans') IS NOT NULL AS ready")).rows[0]?.ready===true;
 if(!schema)return {schemaReady:false,activePlanId:null,effectiveStatus:null,
  remainingDueMinor:null,ownerReconciliationRequired:true};
 const active=await tx.query<{id:string}>(`SELECT id FROM showroom_emi_plans
  WHERE shop_id=$1 AND invoice_id=$2 AND status='ACTIVE'
  ORDER BY created_at DESC,id DESC LIMIT 2`,[shop,invoiceId]);
 if(active.rows.length>1)deny('G16_WARRANTY_EMI_MULTIPLE_ACTIVE_PLANS');
 if(!active.rows.length)return {schemaReady:true,activePlanId:null,effectiveStatus:null,
  remainingDueMinor:null,ownerReconciliationRequired:false};
 const plan:EmiDetail=await readEmiPlan(tx,shop,active.rows[0].id);
 if(plan.invoiceId!==invoiceId)deny('G16_WARRANTY_EMI_INVOICE_MISMATCH');
 return {schemaReady:true,activePlanId:plan.planId,effectiveStatus:plan.effectiveStatus,
  remainingDueMinor:String(plan.finances.remainingDueMinor),ownerReconciliationRequired:true};
}

export async function readG16WarrantyReplacementPreflightTx(
 tx:PoolClient,actor:ShopActor,sessionHash:string|null,input:{
  claimId:string;replacementSerialNumber:string;sourceLocationId:string;
  coveragePolicy:'NEW_SALE_TERMS'|'REMAINING_ORIGINAL_TERMS';
  customerAgreedSubstituteOrUpgrade?:true;
 }
){
 const shop=actor.shopId;
 if(actor.role!=='OWNER')deny('G16_WARRANTY_REPLACEMENT_OWNER_REQUIRED',403);
 if(!g16RuntimeEnabled()||!commerceDeploymentEnabled('SERIAL_TRACKING','server',process.env))
  deny('G16_WARRANTY_REPLACEMENT_RUNTIME_DISABLED');
 const source=await prepareG16ImmediateFinanceSourceTx(tx,shop,actor,sessionHash,input.sourceLocationId);
 if(!source)deny('G16_WARRANTY_REPLACEMENT_ACTIVE_LOCATION_REQUIRED');
 const original=await tx.query<{
  claim_id:string;serial_unit_id:string;serial_number:string;invoice_id:string;invoice_line_id:string;
  product_id:string;warranty_id:string;issue_branch_id:string;status:string;
 }>(`SELECT c.id AS claim_id,u.id AS serial_unit_id,u.serial_number,l.invoice_id,
   l.id AS invoice_line_id,l.product_id,w.id AS warranty_id,i.issue_branch_id,c.status
   FROM warranty_claims c
   JOIN electronics_serial_units u ON u.shop_id=c.shop_id AND u.id=c.serial_unit_id
     AND u.invoice_line_id=c.serial_invoice_line_id AND u.state='DELIVERED'
   JOIN invoice_lines l ON l.shop_id=u.shop_id AND l.id=u.invoice_line_id
   JOIN invoices i ON i.shop_id=l.shop_id AND i.id=l.invoice_id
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
       AND r.invoice_line_id=l.id)`,[shop,input.claimId]);
 if(original.rows.length!==1)deny('G16_WARRANTY_APPROVED_ORIGINAL_REQUIRED');
 const c=original.rows[0];
 if(c.issue_branch_id!==source!.branchId)deny('G16_WARRANTY_REPLACEMENT_ORIGINAL_BRANCH_REQUIRED');
 const chosen=await tx.query<{id:string;serial_number:string;product_id:string}>(`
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
    AND u.id<>$5`,[shop,normalizeSerialNumber(input.replacementSerialNumber),input.sourceLocationId,source!.branchId,c.serial_unit_id]);
 if(chosen.rows.length!==1)deny('G16_WARRANTY_REPLACEMENT_SERIAL_UNAVAILABLE');
 const replacement=chosen.rows[0];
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
 const originalEmi=await readG16WarrantyOriginalEmiReviewTx(tx,shop,c.invoice_id);
 return {eligible:true,advisoryOnly:true,postingAllowed:false,
  claimId:c.claim_id,originalSerialUnitId:c.serial_unit_id,originalSerialNumber:c.serial_number,
  originalInvoiceId:c.invoice_id,originalInvoiceLineId:c.invoice_line_id,
  originalWarrantyId:c.warranty_id,originalProductId:c.product_id,
  replacementSerialUnitId:replacement.id,replacementSerialNumber:replacement.serial_number,
  replacementProductId:replacement.product_id,sourceLocationId:input.sourceLocationId,
  issueBranchId:source!.branchId,coveragePolicy:input.coveragePolicy,
  customerAgreedSubstituteOrUpgrade:agreed,originalEmi,
  reason:'G10_ACTIVE_LOCATION_WRITER_PENDING'};
}
