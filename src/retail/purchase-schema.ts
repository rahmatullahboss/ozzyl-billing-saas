import {z} from 'zod';
import {serialNumberInput} from '../electronics-serial-domain.js';
import {convertPurchasePack} from '../../shared/purchase-pack-conversion.js';

export const purchaseShopId=z.string().uuid();
export const supplierInput=z.object({
  name:z.string().trim().min(2).max(160),
  phone:z.string().trim().min(5).max(45).nullable().default(null),
  contact:z.string().trim().max(120).nullable().default(null),
  address:z.string().trim().max(260).nullable().default(null)
}).strict();
export const supplierUpdate=z.object({
  name:z.string().trim().min(2).max(160).optional(),
  phone:z.string().trim().min(5).max(45).nullable().optional(),
  contact:z.string().trim().max(120).nullable().optional(),
  address:z.string().trim().max(260).nullable().optional(),
  active:z.boolean().optional()
}).strict().refine(x=>Object.keys(x).length>0);
const amount=z.number().int().safe().min(0).max(10_000_000_000);
const packCount=z.string().regex(/^(?:0|[1-9][0-9]{0,6})(?:\.[0-9]{1,3})?$/);
const contentCount=packCount;
export const purchaseDraftLine=z.object({
  productId:z.string().uuid(),
  packageLabel:z.string().trim().min(1).max(80),
  packQuantity:packCount,
  contentQuantity:contentCount,
  unitCostMinor:amount
}).strict();
export const purchaseDraftInput=z.object({
  supplierId:z.string().uuid(),
  reference:z.string().trim().max(80).nullable().default(null),
  note:z.string().trim().max(300).nullable().default(null),
  lines:z.array(purchaseDraftLine).min(1).max(50)
}).strict();
export const purchaseListQuery=z.object({
  status:z.enum(['DRAFT','ORDERED','PART_RECEIVED','RECEIVED','CANCELLED']).optional(),
  limit:z.coerce.number().int().min(1).max(100).default(30),
  offset:z.coerce.number().int().min(0).max(10000).default(0)
}).strict();
export const supplierListQuery=z.object({
  search:z.string().trim().max(100).default(''),
  includeInactive:z.enum(['true','false']).default('false')
}).strict();
export const idempotencyKey=/^[A-Za-z0-9_-]{16,100}$/;

export function purchaseLineAmounts(item:z.infer<typeof purchaseDraftLine>,unitCode:Parameters<typeof convertPurchasePack>[0]['unitCode']){
  const converted=convertPurchasePack({
    unitCode,contentQuantity:item.contentQuantity,packQuantity:item.packQuantity
  });
  const [whole,frac='']=item.packQuantity.split('.');
  const packMills=BigInt(whole)*1000n+BigInt(frac.padEnd(3,'0'));
  const total=(BigInt(item.unitCostMinor)*packMills+500n)/1000n; // nearest poisha, ties up
  if(total>BigInt(Number.MAX_SAFE_INTEGER))throw Error('PURCHASE_MONEY_OVERFLOW');
  return {...converted,lineTotalMinor:Number(total)};
}

const physicalSerialBox=z.strictObject({
  id:z.string().uuid(),
  serialNumbers:z.array(z.string().trim().min(4).max(120)).min(1).max(500)
});
const explicitSerialPackReceipt=z.strictObject({
  locationId:z.string().uuid(),
  batchKey:z.string().trim().max(120).nullable().optional(),
  expiryDate:z.iso.date().nullable().optional(),
  cartons:z.array(z.strictObject({
    id:z.string().uuid(),boxes:z.array(physicalSerialBox).min(1).max(500)
  })).max(100),
  boxes:z.array(physicalSerialBox).max(500),
  looseSerialNumbers:z.array(z.string().trim().min(4).max(120)).max(500)
});

/** A physical pack map is admitted only with exact original serials on a GRN. */
/** A goods receipt records ACTUAL packs arrived, not all ordered packs. */
export const purchaseReceiptInput=z.object({
  reference:z.string().trim().min(1).max(100).nullable().default(null),
  // Explicit source evidence: never guess a branch from a default warehouse.
  destinationLocationId:z.string().uuid().optional(),
  lines:z.array(z.object({
    purchaseOrderLineId:z.string().uuid(),
    receivePacks:packCount,
    // Mandatory original lot identity for independently approved Pharmacy products;
    // non-pharmacy products must not submit or silently ignore this evidence.
    pharmacyBatch:z.strictObject({
      batchNumber:z.string().trim().min(2).max(80),
      manufacturer:z.string().trim().min(2).max(160).optional(),
      expiresOn:z.iso.date(),
      sourceReference:z.string().trim().min(8).max(160),
       printedMrp:z.strictObject({amountMinor:z.string().refine(v=>/^[1-9][0-9]{0,10}$/.test(v)&&BigInt(v)<=10000000000n),baseUnits:z.string().refine(v=>/^[1-9][0-9]{0,9}$/.test(v)&&BigInt(v)<=1000000000n)}).optional()
    }).optional(),
    serialNumbers:z.array(z.string().trim().min(4).max(120)).max(500).optional(),
    physicalPack:explicitSerialPackReceipt.optional()
  }).strict()).min(1).max(50)
}).strict();

const physicalCash=z.strictObject({shiftId:z.string().uuid(),confirmed:z.literal(true)});
/** Manual supplier settlement evidence; never represents an externally verified transfer.
 * Optional physical cash is a separate same-transaction drawer confirmation. */
export const supplierPaymentInput=z.object({
  amountMinor:z.number().int().safe().positive().max(10_000_000_000),
  method:z.enum(['CASH','MANUAL_MOBILE','MANUAL_BANK']),
  reference:z.string().trim().min(1).max(120).nullable().default(null),
  physicalCash:physicalCash.optional(),
  settlementBranchId:z.string().uuid().optional()
}).strict().refine(x=>(!x.physicalCash||x.method==='CASH')&&(!x.settlementBranchId||x.method!=='CASH'),'Physical drawer confirmation requires CASH; explicit settlement branch requires noncash');

/** Physical stock supplier return; paid portion creates an independent supplier refund claim.
 * Values are exact canonical base units (PCS/gram/ml/centimetre) as integers.
 */
export const supplierReturnInput=z.object({
  purchaseReceiptLineId:z.string().uuid(),
  returnBaseUnits:z.string().regex(/^[1-9][0-9]{0,9}$/),
  serialNumbers:z.array(serialNumberInput).max(500).optional(),
  physicalPackIds:z.array(z.string().uuid()).min(1).max(500).optional(),
  damagedQuarantineLocationId:z.string().uuid().optional(),
  pharmacySourceLocationId:z.string().uuid().optional(),
  damageInspectionEvidence:z.string().trim().min(12).max(400).optional(),
  reason:z.string().trim().min(5).max(300),
  reference:z.string().trim().min(1).max(120).nullable().default(null)
}).strict();

/** Refund receipts are recording-only; decimal poisha strings, not JS floats. */
export const supplierRefundReceiptInput=z.object({
  amountMinor:z.string().regex(/^[1-9][0-9]{0,15}$/),
  method:z.enum(['CASH','MANUAL_MOBILE','MANUAL_BANK']),
  reference:z.string().trim().min(1).max(120),
  receivedAt:z.string().datetime({offset:true}),
  physicalCash:physicalCash.optional(),
  settlementBranchId:z.string().uuid().optional()
}).strict().refine(x=>(!x.physicalCash||x.method==='CASH')&&(!x.settlementBranchId||x.method!=='CASH'),'Physical drawer confirmation requires CASH; explicit settlement branch requires noncash');
export const supplierCreditNoteInput=z.object({
  supplierNoteReference:z.string().trim().min(1).max(120),
  status:z.enum(['ACKNOWLEDGED','DISPUTED','VOIDED']),
  issuedOn:z.string().regex(/^\\d{4}-\\d{2}-\\d{2}$/).nullable().default(null),
  detail:z.string().trim().min(1).max(300).nullable().default(null)
}).strict();
