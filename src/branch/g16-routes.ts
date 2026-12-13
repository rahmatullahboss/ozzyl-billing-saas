import type {FastifyInstance,FastifyRequest} from 'fastify';
import {z} from 'zod';
import {shopActor,actorFromRequest,cookieName,sessionTokenHash} from '../auth.js';
import {HttpError} from '../http-error.js';
import {scopedTx} from '../db.js';
import {scopedG16Tx} from './g16-db.js';
import {validKey,type G16Principal} from './g16-common.js';
import {g16BranchesTx,g16CreateBranchTx,g16UpdateBranchTx,g16GrantTx,g16ListGrantsTx,
  g16ListLocationsTx,g16CreateLocationTx,g16RenameLocationTx,g16SetLocationActiveTx,g16StockByLocationTx,g16StageCutoverTx}
  from './g16-authority.js';
import {g16RequestTransferTx,g16ApproveTransferTx,g16DispatchTransferTx,
  g16ReceiveTransferTx,g16ReceiveReturnAtOriginTx,g16CancelTransferTx,g16ReconcileShortageTx,g16TransferDetailTx,g16TransferSerialScanTx,g16TransfersTx}
  from './g16-transfers.js';
import {g16PcsQuarantineTx,g16PcsQuarantineHistoryTx} from './g16-transfers.js';
import {g16BranchSummaryTx} from './g16-reports.js';
import {validateFinancePeriod} from './g16-finance-period.js';
import {loadVerifiedMarginPage,loadVerifiedBranchMarginTotals} from '../retail/ri06-verified-margin-service.js';
import {g16StockReconciliationTx} from './g16-stock-reconciliation.js';
import {g16ProductAvailabilityTx} from './g16-product-availability.js';
import {g16QuarantinedSerialOptionsTx,g16ReleaseQuarantinedSerialTx,g16DisposeStockedSerialTx,g16QuarantinedPackOptionsTx,g16OpenQuarantinedPackTx,g16ClassifyQuarantinedPackTx} from './g16-serial-inspection.js';
import {g16NonstockSerialsTx,g16NonstockDispositionTx,g16NonstockPackOptionsTx,g16OpenNonstockPackTx,g16RestoreNonstockSerialTx} from './g16-serial-nonstock.js';
import {g16HistoricalSerialReleaseOptionsTx,g16ReconcileHistoricalSerialReleaseTx} from './g16-historical-serial-reconciliation.js';
import {g16PrincipalTx,g16BranchTx} from './g16-common.js';
import {g16RecordOpeningCountTx,g16WitnessOpeningCountTx,g16OpeningPreviewTx}
  from './g16-opening-certification.js';
import type {G16CutoverEvidence} from '../../shared/g16-branch-warehouse-contract.js';
import {g16ActivateCertifiedOpeningTx} from './g16-opening-activation.js';

const uuid=z.string().uuid();
const base=z.number().int().min(1).max(1000000000);
const nonnegative=z.number().int().min(0).max(1000000000);
const revision=z.number().int().nonnegative();
const bCode=z.string().trim().toUpperCase().regex(/^[A-Z0-9][A-Z0-9_-]{1,23}$/);
const lCode=z.string().trim().toUpperCase().regex(/^[A-Z0-9][A-Z0-9_-]{1,31}$/);
const shopId=z.object({shopId:uuid});
const branchId=shopId.extend({branchId:uuid});
const locationId=shopId.extend({locationId:uuid});
const transferId=shopId.extend({transferId:uuid});
const countId=shopId.extend({countId:uuid});
const sha256=z.string().regex(/^[a-f0-9]{64}$/);
const openingCountInput=z.strictObject({productId:uuid,locationId:uuid,
  countedBase:nonnegative,photoEvidenceDigest:sha256});
const openingWitnessInput=z.strictObject({countedBase:nonnegative,evidenceDigest:sha256});
const branchInput=z.strictObject({code:bCode,name:z.string().trim().min(2).max(120)});
const branchPatch=z.strictObject({name:z.string().trim().min(2).max(120).optional(),
  active:z.boolean().optional(),expectedRevision:revision});
const grantInput=z.strictObject({active:z.boolean(),expectedRevision:revision});
const locationInput=z.strictObject({code:lCode,name:z.string().trim().min(2).max(120),
  kind:z.enum(['SALEABLE','WAREHOUSE','QUARANTINE']),branchId:uuid.nullable()});
const requestInput=z.strictObject({sourceLocationId:uuid,destinationLocationId:uuid,
  reason:z.string().trim().min(5).max(300),lines:z.array(z.strictObject({
    productId:uuid,requestedBase:base
  })).min(1).max(100)});
const approvalInput=z.strictObject({expectedRevision:revision,
  lines:z.array(z.strictObject({lineId:uuid,approvedBase:nonnegative})).min(1).max(100)});
const serialIds=z.array(uuid).max(500).optional();
const dispatchInput=z.strictObject({expectedRevision:revision,
  lines:z.array(z.strictObject({lineId:uuid,dispatchBase:base,dispatchSerialIds:serialIds,dispatchBatchIds:serialIds})).min(1).max(100)});
const disposition=z.strictObject({lineId:uuid,acceptedBase:nonnegative,
  quarantinedBase:nonnegative,lostBase:nonnegative,returnedBase:nonnegative,
  acceptedSerialIds:serialIds,quarantinedSerialIds:serialIds,lostSerialIds:serialIds,returnedSerialIds:serialIds,acceptedBatchIds:serialIds,returnedBatchIds:serialIds,quarantinedBatchIds:serialIds,lostBatchIds:serialIds});
const receiptInput=z.strictObject({expectedRevision:revision,
  lines:z.array(disposition).min(1).max(100),
  quarantineLocationId:uuid.optional(),damagedShortageRootIds:z.array(uuid).min(1).max(100).optional(),inspectionEvidence:z.string().trim().min(5).max(1000)});
const returnReceiptInput=z.strictObject({expectedRevision:revision,
  inspectionEvidence:z.string().trim().min(12).max(1000),
  lines:z.array(z.strictObject({lineId:uuid,receivedBackBase:base,receivedBackSerialIds:serialIds,receivedBackBatchIds:serialIds})).min(1).max(100)});
const cancelInput=z.strictObject({expectedRevision:revision,reason:z.string().trim().min(5).max(300)});
const locationCount=z.strictObject({shopId:uuid,locationId:uuid,
  kind:z.enum(['SALEABLE','WAREHOUSE','QUARANTINE']),
  countedPhysicalBase:nonnegative,verified:z.boolean()});
const reservation=z.strictObject({invoiceLineId:uuid,locationId:uuid,
  reservedBase:base,originalSourceVerified:z.boolean()});
const cutoverInput=z.strictObject({
  shopId:uuid,writerFenceConfirmed:z.boolean(),authorityEpoch:revision,
  sourceEventWatermark:z.string().trim().min(12).max(200),
  physicalCountEvidenceDigest:z.string().trim().min(16).max(128),
  products:z.array(z.strictObject({shopId:uuid,productId:uuid,tracked:z.boolean(),
    legacyPhysicalBase:nonnegative,legacyReservedBase:nonnegative,
    locationCounts:z.array(locationCount),openReservations:z.array(reservation)})).max(20000)
});
async function principal(request:FastifyRequest,id:string):Promise<G16Principal>{
  const token=request.cookies[cookieName];
  if(!token||!await actorFromRequest(request))
    throw new HttpError(401,'G16_NOT_AUTHENTICATED','লগইন করুন');
  const actor=await shopActor(request,id);
  if(!actor)throw new HttpError(403,'G16_SHOP_FORBIDDEN','দোকানে প্রবেশের অনুমতি নেই');
  return {actor,sessionHash:sessionTokenHash(token)};
}
export function registerG16BranchRoutes(app:FastifyInstance):void{
  // Route registration itself is guarded at buildApp. No undeployed schema
  // touched during ordinary single-branch/flag-OFF operation.
  app.get('/api/shops/:shopId/branches',async request=>{
    const {shopId:id}=shopId.parse(request.params),p=await principal(request,id);
    return scopedTx(id,tx=>g16BranchesTx(tx,p));
  });
  app.post('/api/shops/:shopId/branches',async request=>{
    const {shopId:id}=shopId.parse(request.params),p=await principal(request,id);
    const body=branchInput.parse(request.body),key=validKey(request.headers['idempotency-key']);
    return scopedG16Tx(id,tx=>g16CreateBranchTx(tx,p,key,body));
  });
  app.patch('/api/shops/:shopId/branches/:branchId',async request=>{
    const {shopId:id,branchId:branch}=branchId.parse(request.params),p=await principal(request,id);
    const body=branchPatch.parse(request.body),key=validKey(request.headers['idempotency-key']);
    return scopedG16Tx(id,tx=>g16UpdateBranchTx(tx,p,key,branch,body));
  });
  app.get('/api/shops/:shopId/branches/:branchId/access',async request=>{
    const {shopId:id,branchId:branch}=branchId.parse(request.params),p=await principal(request,id);
    return scopedTx(id,async tx=>{
      await g16PrincipalTx(tx,p);
      const b=await g16BranchTx(tx,p,branch,'VIEW');
      return {branchId:branch,allowed:true,revision:b.revision,
        capabilities:p.actor.role==='OWNER'?
          ['VIEW','SALE','TRANSFER_REQUEST','TRANSFER_APPROVE','TRANSFER_DISPATCH','TRANSFER_RECEIVE','ADMIN']:
          ['VIEW','TRANSFER_REQUEST','TRANSFER_DISPATCH','TRANSFER_RECEIVE']};
    });
  });
  app.get('/api/shops/:shopId/branches/:branchId/grants',async request=>{
    const {shopId:id,branchId:branch}=branchId.parse(request.params),p=await principal(request,id);
    return scopedTx(id,tx=>g16ListGrantsTx(tx,p,branch));
  });
  app.put('/api/shops/:shopId/branches/:branchId/grants/:userId',async request=>{
    const params=branchId.extend({userId:uuid}).parse(request.params);
    const p=await principal(request,params.shopId);
    const body=grantInput.parse(request.body),key=validKey(request.headers['idempotency-key']);
    return scopedG16Tx(params.shopId,tx=>g16GrantTx(tx,p,key,{
      branchId:params.branchId,userId:params.userId,...body
    }));
  });
  app.get('/api/shops/:shopId/inventory-locations',async request=>{
    const {shopId:id}=shopId.parse(request.params),p=await principal(request,id);
    return scopedTx(id,tx=>g16ListLocationsTx(tx,p));
  });
  app.post('/api/shops/:shopId/inventory-locations',async request=>{
    const {shopId:id}=shopId.parse(request.params),p=await principal(request,id);
    const body=locationInput.parse(request.body),key=validKey(request.headers['idempotency-key']);
    return scopedG16Tx(id,tx=>g16CreateLocationTx(tx,p,key,body));
  });
  app.patch('/api/shops/:shopId/inventory-locations/:locationId',async request=>{
    const {shopId:id,locationId:loc}=locationId.parse(request.params),p=await principal(request,id);
    const body=z.strictObject({name:z.string().trim().min(2).max(120),expectedRevision:revision}).parse(request.body);
    return scopedG16Tx(id,tx=>g16RenameLocationTx(tx,p,validKey(request.headers['idempotency-key']),loc,body));
  });
  app.patch('/api/shops/:shopId/inventory-locations/:locationId/state',async request=>{
    const {shopId:id,locationId:loc}=locationId.parse(request.params),p=await principal(request,id);
    const body=z.strictObject({active:z.boolean(),expectedRevision:revision,reason:z.string().trim().min(12).max(300)}).parse(request.body);
    return scopedG16Tx(id,tx=>g16SetLocationActiveTx(tx,p,validKey(request.headers['idempotency-key']),loc,body));
  });
  app.get('/api/shops/:shopId/inventory-locations/:locationId/stock',async request=>{
    const {shopId:id,locationId:loc}=locationId.parse(request.params),p=await principal(request,id);
    return scopedTx(id,tx=>g16StockByLocationTx(tx,p,loc));
  });
  app.get('/api/shops/:shopId/inventory-locations/:locationId/historical-serial-release',async request=>{
    const {shopId:id,locationId:loc}=locationId.parse(request.params),p=await principal(request,id);
    const q=z.strictObject({serialNumber:z.string().trim().min(4).max(120).optional()}).parse(request.query);
    return scopedTx(id,tx=>g16HistoricalSerialReleaseOptionsTx(tx,p,loc,q.serialNumber));
  });
  app.post('/api/shops/:shopId/inventory-locations/:locationId/historical-serial-release',async request=>{
    const {shopId:id,locationId:loc}=locationId.parse(request.params),p=await principal(request,id);
    const body=z.strictObject({unitId:uuid,productId:uuid,sourceLocationId:uuid,priorEventId:uuid,inspectionEventId:uuid,
      serialNumber:z.string().trim().min(4).max(120),inspectionEvidence:z.string().trim().min(12).max(400),confirmed:z.literal(true)}).parse(request.body);
    return scopedTx(id,tx=>g16ReconcileHistoricalSerialReleaseTx(tx,p,loc,body,validKey(request.headers['idempotency-key'])));
  });
  app.get('/api/shops/:shopId/inventory-locations/:locationId/quarantined-packs',async request=>{
    const {shopId:id,locationId:loc}=locationId.parse(request.params),p=await principal(request,id);
    const q=z.strictObject({rootId:uuid.optional()}).parse(request.query);
    return scopedTx(id,tx=>g16QuarantinedPackOptionsTx(tx,p,loc,q.rootId));
  });
  app.post('/api/shops/:shopId/inventory-locations/:locationId/open-quarantined-pack',async request=>{
    const {shopId:id,locationId:loc}=locationId.parse(request.params),p=await principal(request,id);
    const body=z.strictObject({rootId:uuid,productId:uuid,expectedTransferId:uuid,inspectionEvidence:z.string().trim().min(12).max(400),confirmed:z.literal(true)}).parse(request.body);
    return scopedTx(id,tx=>g16OpenQuarantinedPackTx(tx,p,loc,body,validKey(request.headers['idempotency-key'])));
  });
  app.post('/api/shops/:shopId/inventory-locations/:locationId/classify-quarantined-pack',async request=>{
    const {shopId:id,locationId:loc}=locationId.parse(request.params),p=await principal(request,id);
    const body=z.strictObject({rootId:uuid,productId:uuid,expectedTransferId:uuid,inspectionEvidence:z.string().trim().min(12).max(400),confirmed:z.literal(true),destinationLocationId:uuid.optional(),
      members:z.array(z.strictObject({unitId:uuid,serialNumber:z.string().trim().min(4).max(120),disposition:z.enum(['HOLD','RELEASE'])})).min(1).max(100)}).parse(request.body);
    return scopedTx(id,tx=>g16ClassifyQuarantinedPackTx(tx,p,loc,body,validKey(request.headers['idempotency-key'])));
  });
  app.get('/api/shops/:shopId/inventory-locations/:locationId/quarantined-serials',async request=>{
    const {shopId:id,locationId:loc}=locationId.parse(request.params),p=await principal(request,id);
    const q=z.strictObject({serialNumber:z.string().trim().min(4).max(120).optional()}).parse(request.query);
    return scopedTx(id,tx=>g16QuarantinedSerialOptionsTx(tx,p,loc,q.serialNumber));
  });
  app.post('/api/shops/:shopId/inventory-locations/:locationId/release-serial',async request=>{
    const {shopId:id,locationId:loc}=locationId.parse(request.params),p=await principal(request,id);
    const body=z.strictObject({unitId:uuid,destinationLocationId:uuid,expectedTransferId:uuid,
      inspectionEvidence:z.string().trim().min(12).max(400)}).parse(request.body);
    return scopedTx(id,tx=>g16ReleaseQuarantinedSerialTx(tx,p,{...body,sourceLocationId:loc},validKey(request.headers['idempotency-key'])));
  });
  app.get('/api/shops/:shopId/inventory-locations/:locationId/nonstock-packs',async request=>{
    const {shopId:id,locationId:loc}=locationId.parse(request.params),p=await principal(request,id);
    const q=z.strictObject({rootId:uuid.optional()}).parse(request.query);
    return scopedTx(id,tx=>g16NonstockPackOptionsTx(tx,p,loc,q.rootId));
  });
  app.post('/api/shops/:shopId/inventory-locations/:locationId/nonstock-packs/open',async request=>{
    const {shopId:id,locationId:loc}=locationId.parse(request.params),p=await principal(request,id);
    const body=z.strictObject({rootId:uuid,confirmed:z.literal(true),inspectionEvidence:z.string().trim().min(12).max(400),members:z.array(z.strictObject({unitId:uuid,originalReturnEventId:uuid,serialNumber:z.string().trim().min(4).max(120)})).min(1).max(500)}).parse(request.body);
    return scopedTx(id,tx=>g16OpenNonstockPackTx(tx,p,loc,body,validKey(request.headers['idempotency-key'])));
  });
  app.get('/api/shops/:shopId/inventory-locations/:locationId/nonstock-serials',async request=>{
    const {shopId:id,locationId:loc}=locationId.parse(request.params),p=await principal(request,id);
    const q=z.strictObject({serialNumber:z.string().trim().min(4).max(120).optional()}).parse(request.query);
    return scopedTx(id,tx=>g16NonstockSerialsTx(tx,p,loc,q.serialNumber));
  });
  app.post('/api/shops/:shopId/inventory-locations/:locationId/nonstock-serials/restore',async request=>{
    const {shopId:id,locationId:loc}=locationId.parse(request.params),p=await principal(request,id);
    const body=z.strictObject({unitId:uuid,originalReturnEventId:uuid,serialNumber:z.string().trim().min(4).max(120),destinationLocationId:uuid,
      reference:z.string().trim().min(5).max(120),inspectionEvidence:z.string().trim().min(12).max(400),confirmed:z.literal(true)}).parse(request.body);
    return scopedTx(id,tx=>g16RestoreNonstockSerialTx(tx,p,loc,body,validKey(request.headers['idempotency-key'])));
  });
  app.post('/api/shops/:shopId/inventory-locations/:locationId/nonstock-serials',async request=>{
    const {shopId:id,locationId:loc}=locationId.parse(request.params),p=await principal(request,id);
    const body=z.strictObject({unitId:uuid,originalReturnEventId:uuid,serialNumber:z.string().trim().min(4).max(120),action:z.enum(['HOLD','DISPOSE','SALVAGE_INSPECT','SALVAGE_REJECT']),
      reference:z.string().trim().min(5).max(120),inspectionEvidence:z.string().trim().min(12).max(400),confirmed:z.literal(true)}).parse(request.body);
    return scopedTx(id,tx=>g16NonstockDispositionTx(tx,p,{...body,locationId:loc},validKey(request.headers['idempotency-key'])));
  });
  app.post('/api/shops/:shopId/inventory-locations/:locationId/dispose-serial',async request=>{
    const {shopId:id,locationId:loc}=locationId.parse(request.params),p=await principal(request,id);
    const body=z.strictObject({unitId:uuid,productId:uuid,expectedTransferId:uuid,stockRevision:revision,
      inspectionEvidence:z.string().trim().min(12).max(400),confirmed:z.literal(true)}).parse(request.body);
    return scopedG16Tx(id,tx=>g16DisposeStockedSerialTx(tx,p,{...body,locationId:loc},validKey(request.headers['idempotency-key'])));
  });
  // Append-only two-person physical count evidence; never moves inventory.
  app.post('/api/shops/:shopId/inventory-cutover/opening-counts',async request=>{
    const {shopId:id}=shopId.parse(request.params),p=await principal(request,id);
    const body=openingCountInput.parse(request.body);
    const key=validKey(request.headers['idempotency-key']);
    return scopedG16Tx(id,tx=>g16RecordOpeningCountTx(tx,p,key,body));
  });
  app.post('/api/shops/:shopId/inventory-cutover/opening-counts/:countId/witness',async request=>{
    const {shopId:id,countId:count}=countId.parse(request.params),p=await principal(request,id);
    const body=openingWitnessInput.parse(request.body);
    const key=validKey(request.headers['idempotency-key']);
    return scopedG16Tx(id,tx=>g16WitnessOpeningCountTx(tx,p,key,count,body));
  });
  app.post('/api/shops/:shopId/inventory-cutover/opening-proof',async request=>{
    const {shopId:id}=shopId.parse(request.params),p=await principal(request,id);
    const body=cutoverInput.parse(request.body) as G16CutoverEvidence;
    return scopedG16Tx(id,tx=>g16OpeningPreviewTx(tx,p,body));
  });
  app.post('/api/shops/:shopId/inventory-cutover/shadow',async request=>{
    const {shopId:id}=shopId.parse(request.params),p=await principal(request,id);
    const body=cutoverInput.parse(request.body) as G16CutoverEvidence;
    const key=validKey(request.headers['idempotency-key']);
    return scopedG16Tx(id,tx=>g16StageCutoverTx(tx,p,key,body));
  });
  // Separate default-OFF admission gate, never enabled by SHADOW review.
  app.post('/api/shops/:shopId/inventory-cutover/activate',async request=>{
    const {shopId:id}=shopId.parse(request.params),p=await principal(request,id);
    const body=cutoverInput.parse(request.body) as G16CutoverEvidence;
    const key=validKey(request.headers['idempotency-key']);
    return scopedG16Tx(id,tx=>g16ActivateCertifiedOpeningTx(tx,p,key,body));
  });
  app.get('/api/shops/:shopId/inventory-quarantine',async request=>{
    const {shopId:id}=shopId.parse(request.params),p=await principal(request,id);
    return scopedG16Tx(id,tx=>g16PcsQuarantineHistoryTx(tx,p));
  });
  app.post('/api/shops/:shopId/inventory-quarantine',async request=>{
    const {shopId:id}=shopId.parse(request.params),p=await principal(request,id);
    const body=z.strictObject({productId:uuid,sourceLocationId:uuid,destinationLocationId:uuid,
      action:z.enum(['HOLD_DAMAGE','HOLD_EXPIRY','HOLD_INSPECTION','RELEASE','DISPOSE']),quantityBase:base,
      sourceRevision:revision,destinationRevision:revision,originHoldId:uuid.optional(),originTransferEventId:uuid.optional(),
      inspectionEvidence:z.string().trim().min(12).max(1000)}).parse(request.body);
    return scopedG16Tx(id,tx=>g16PcsQuarantineTx(tx,p,validKey(request.headers['idempotency-key']),body));
  });
  app.get('/api/shops/:shopId/inventory-transfers',async request=>{
    const {shopId:id}=shopId.parse(request.params),p=await principal(request,id);
    return scopedTx(id,tx=>g16TransfersTx(tx,p));
  });
  app.post('/api/shops/:shopId/inventory-transfers',async request=>{
    const {shopId:id}=shopId.parse(request.params),p=await principal(request,id);
    const body=requestInput.parse(request.body),key=validKey(request.headers['idempotency-key']);
    return scopedG16Tx(id,tx=>g16RequestTransferTx(tx,p,key,body));
  });
  app.get('/api/shops/:shopId/inventory-transfers/:transferId',async request=>{
    const {shopId:id,transferId:tr}=transferId.parse(request.params),p=await principal(request,id);
    const q=z.strictObject({originRecovery:z.literal('1').optional()}).parse(request.query);
    return scopedTx(id,tx=>g16TransferDetailTx(tx,p,tr,q.originRecovery==='1'));
  });
  app.get('/api/shops/:shopId/inventory-transfers/:transferId/serial-scan',async request=>{
    const {shopId:id,transferId:tr}=transferId.parse(request.params),p=await principal(request,id);
    const q=z.strictObject({lineId:uuid,lane:z.enum(['dispatch','forward','reverse']),expectedRevision:z.coerce.number().int().nonnegative(),serialNumber:z.string().trim().min(4).max(120)}).parse(request.query);
    return scopedTx(id,tx=>g16TransferSerialScanTx(tx,p,tr,q));
  });
  app.post('/api/shops/:shopId/inventory-transfers/:transferId/approve',async request=>{
    const {shopId:id,transferId:tr}=transferId.parse(request.params),p=await principal(request,id);
    const body=approvalInput.parse(request.body),key=validKey(request.headers['idempotency-key']);
    return scopedG16Tx(id,tx=>g16ApproveTransferTx(tx,p,key,tr,body));
  });
  app.post('/api/shops/:shopId/inventory-transfers/:transferId/dispatch',async request=>{
    const {shopId:id,transferId:tr}=transferId.parse(request.params),p=await principal(request,id);
    const body=dispatchInput.parse(request.body),key=validKey(request.headers['idempotency-key']);
    return scopedG16Tx(id,tx=>g16DispatchTransferTx(tx,p,key,tr,body));
  });
  app.post('/api/shops/:shopId/inventory-transfers/:transferId/receipts',async request=>{
    const {shopId:id,transferId:tr}=transferId.parse(request.params),p=await principal(request,id);
    const body=receiptInput.parse(request.body),key=validKey(request.headers['idempotency-key']);
    return scopedG16Tx(id,tx=>g16ReceiveTransferTx(tx,p,key,tr,body));
  });
  app.post('/api/shops/:shopId/inventory-transfers/:transferId/return-receipts',async request=>{
    const {shopId:id,transferId:tr}=transferId.parse(request.params),p=await principal(request,id);
    const body=returnReceiptInput.parse(request.body),key=validKey(request.headers['idempotency-key']);
    return scopedG16Tx(id,tx=>g16ReceiveReturnAtOriginTx(tx,p,key,tr,body));
  });
  app.post('/api/shops/:shopId/inventory-transfers/:transferId/cancel',async request=>{
    const {shopId:id,transferId:tr}=transferId.parse(request.params),p=await principal(request,id);
    const body=cancelInput.parse(request.body),key=validKey(request.headers['idempotency-key']);
    return scopedG16Tx(id,tx=>g16CancelTransferTx(tx,p,key,tr,body));
  });
  app.post('/api/shops/:shopId/inventory-transfers/:transferId/reconcile',async request=>{
    const {shopId:id,transferId:tr}=transferId.parse(request.params),p=await principal(request,id);
    const body=cancelInput.parse(request.body),key=validKey(request.headers['idempotency-key']);
    return scopedG16Tx(id,tx=>g16ReconcileShortageTx(tx,p,key,tr,body));
  });
  app.get('/api/shops/:shopId/inventory-availability/:productId',async request=>{
    const {shopId:id,productId:product}=shopId.extend({productId:uuid}).parse(request.params);
    const p=await principal(request,id);
    return scopedTx(id,tx=>g16ProductAvailabilityTx(tx,p,product),{isolation:'REPEATABLE READ'});
  });
  app.get('/api/shops/:shopId/inventory-reconciliation/:productId',async request=>{
    const {shopId:id,productId:product}=shopId.extend({productId:uuid}).parse(request.params);
    const p=await principal(request,id);
    return scopedTx(id,tx=>g16StockReconciliationTx(tx,p,product),{isolation:'REPEATABLE READ'});
  });
  app.get('/api/shops/:shopId/reports/branch-margin-totals',async(request,reply)=>{
    const {shopId:id}=shopId.parse(request.params),p=await principal(request,id);
    const {branchId:branch,from,to}=z.object({branchId:uuid,from:z.string(),to:z.string()}).parse(request.query);
    const period=validateFinancePeriod(from,to);
    try{
      return await scopedTx(id,async tx=>{
        await g16PrincipalTx(tx,p,true);await g16BranchTx(tx,p,branch,'VIEW');
        return loadVerifiedBranchMarginTotals(tx,id,{branchId:branch,...period});
      },{isolation:'REPEATABLE READ'});
    }catch(error){
      if(error instanceof Error&&error.message.startsWith('RI06_'))
        return reply.code(409).send({code:'RI06_UNVERIFIED_EVIDENCE',message:'Incomplete cost evidence'});
      throw error;
    }
  });
  app.get('/api/shops/:shopId/reports/branch-margin',async(request,reply)=>{
    const {shopId:id}=shopId.parse(request.params),p=await principal(request,id);
    const {branchId:branch,from,to,page,limit}=z.object({branchId:uuid,from:z.string(),to:z.string(),
      page:z.coerce.number().int().min(1).max(10000).default(1),limit:z.coerce.number().int().min(1).max(25).default(25)}).parse(request.query);
    const period=validateFinancePeriod(from,to);
    try{
      return await scopedTx(id,async tx=>{
        await g16PrincipalTx(tx,p,true);
        await g16BranchTx(tx,p,branch,'VIEW');
        return loadVerifiedMarginPage(tx,id,30,page,limit,undefined,{branchId:branch,...period});
      },{isolation:'REPEATABLE READ'});
    }catch(error){
      if(error instanceof Error&&error.message.startsWith('RI06_'))
        return reply.code(409).send({code:'RI06_UNVERIFIED_EVIDENCE',message:'Incomplete cost evidence'});
      throw error;
    }
  });
  app.get('/api/shops/:shopId/reports/branch-summary',async request=>{
    const {shopId:id}=shopId.parse(request.params),p=await principal(request,id);
    const {branchId:branch,from,to}=z.object({branchId:uuid,from:z.string().optional(),to:z.string().optional()}).parse(request.query);
    if((from===undefined)!==(to===undefined))throw new HttpError(422,'G16_FIN_INVALID_DATE_RANGE','Start and end date required');
    const period=from!==undefined&&to!==undefined?validateFinancePeriod(from,to):undefined;
    return scopedTx(id,async tx=>{if(period&&p.actor.role==='OWNER')await tx.query("SELECT set_config('app.g17_bearer_token',$1,true)",[request.cookies[cookieName]??'']);return g16BranchSummaryTx(tx,p,branch,period);},{isolation:'REPEATABLE READ'});
  });
}
