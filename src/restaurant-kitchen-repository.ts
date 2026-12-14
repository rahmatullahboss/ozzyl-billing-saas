import {createHash} from 'node:crypto';
import {scopedTx} from './db.js';
import {authorizeWrite,RestaurantTicketError,type Actor} from './restaurant-ticket-repository.js';
import {restaurantKitchenEnabled} from './restaurant-kitchen-feature.js';
import {createKotIngredientEvidenceTx,verifyKotEvidence,type KotIngredientEvidenceEnvelope} from './restaurant-kot-ingredient-evidence.js';

const fail=(status:number,code:string,message:string):never=>{throw new RestaurantTicketError(status,code,message)};
export type KitchenSnapshot={
  kind:'RESTAURANT_KOT_QUEUED';ticket:{id:string;no:number;version:number;note:string|null};
  table:{id:string;name:string;floor:string};
  items:Array<{id:string;productId:string|null;name:string;quantity:number;note:string|null}>;
  ingredientEvidence?:KotIngredientEvidenceEnvelope
};
function record(r:Record<string,unknown>){
 const snapshot=r.snapshot_json as KitchenSnapshot;
 if(snapshot?.ingredientEvidence)verifyKotEvidence(snapshot.ingredientEvidence);
 return {id:String(r.id),ticketId:String(r.ticket_id),ticketVersion:Number(r.ticket_version),
   snapshotSha256:String(r.snapshot_sha256),requestKey:String(r.request_key),
   queuedAt:new Date(String(r.queued_at)).toISOString(),
   snapshot,
   ...(r.ticket_status?{ticketStatus:String(r.ticket_status)}:{})};
}
export async function queueRestaurantKitchenTicket(actor:Actor,ticketId:string,expectedVersion:number,requestKey:string){
 if(!restaurantKitchenEnabled())fail(503,'RESTAURANT_KITCHEN_DISABLED','Restaurant Kitchen Queue চালু নেই');
 return scopedTx(actor.shopId,async tx=>{
  await authorizeWrite(tx,actor);
  const t=await tx.query(
   `SELECT rt.id,rt.ticket_no,rt.version,rt.status,rt.note,
     tbl.id AS table_id,tbl.name AS table_name,fl.name AS floor_name
     FROM restaurant_tickets rt
     JOIN restaurant_tables tbl ON tbl.shop_id=rt.shop_id AND tbl.id=rt.table_id
     JOIN restaurant_floors fl ON fl.shop_id=tbl.shop_id AND fl.id=tbl.floor_id
     WHERE rt.shop_id=$1 AND rt.id=$2 FOR UPDATE OF rt`,
   [actor.shopId,ticketId]);
  const ticket=t.rows[0];
  if(!ticket)fail(404,'TICKET_NOT_FOUND','টিকিট পাওয়া যায়নি');
  const prior=await tx.query(
    'SELECT id,ticket_id,ticket_version,request_key,snapshot_sha256,snapshot_json,queued_at FROM restaurant_kitchen_dispatches WHERE shop_id=$1 AND ticket_id=$2',
    [actor.shopId,ticketId]);
  if(prior.rowCount){
   const original=prior.rows[0];
   if(String(original.request_key)===requestKey&&Number(original.ticket_version)===expectedVersion)
    return {...record(original),replayed:true};
   fail(409,'KITCHEN_ALREADY_QUEUED','এই টিকিট রান্নাঘরের Queue-তে আগে পাঠানো হয়েছে; আগে Kitchen Queue দেখুন');
  }
  if(String(ticket.status)!=='OPEN')fail(409,'KITCHEN_TICKET_NOT_OPEN','শুধু OPEN টিকিট Kitchen Queue-তে পাঠানো যায়');
  if(Number(ticket.version)!==expectedVersion)fail(409,'KITCHEN_TICKET_VERSION_STALE','টিকিট বদলেছে, নতুন KOT দেখে পাঠান');
  const items=await tx.query(
   "SELECT id,product_id,name_snapshot,qty,note FROM restaurant_ticket_items WHERE shop_id=$1 AND ticket_id=$2 AND status<>'VOIDED' ORDER BY created_at,id LIMIT 101",
   [actor.shopId,ticketId]);
  if(items.rows.length<1||items.rows.length>100)fail(409,'KITCHEN_ITEMS_INVALID','Kitchen KOT-এ ১–১০০টি সক্রিয় আইটেম থাকতে হবে');
  const ingredientEvidence=await createKotIngredientEvidenceTx(tx,actor.shopId,items.rows);
  const snapshot:KitchenSnapshot={
   kind:'RESTAURANT_KOT_QUEUED',
   ticket:{id:ticketId,no:Number(ticket.ticket_no),version:expectedVersion,note:ticket.note??null},
   table:{id:String(ticket.table_id),name:String(ticket.table_name),floor:String(ticket.floor_name)},
   items:items.rows.map(r=>({id:String(r.id),productId:r.product_id===null?null:String(r.product_id),
    name:String(r.name_snapshot),quantity:Number(r.qty),note:r.note===null?null:String(r.note)})),
   ...(ingredientEvidence?{ingredientEvidence}:{})
  };
  const snapshotSha256=createHash('sha256').update(JSON.stringify(snapshot)).digest('hex');
  const update=await tx.query(
   `UPDATE restaurant_tickets SET status='SENT_TO_KITCHEN',version=version+1,updated_at=transaction_timestamp()
    WHERE shop_id=$1 AND id=$2 AND status='OPEN' AND version=$3 RETURNING version`,
   [actor.shopId,ticketId,expectedVersion]);
  if(update.rowCount!==1)fail(409,'KITCHEN_TICKET_VERSION_STALE','টিকিটের অবস্থা পরিবর্তিত হয়েছে');
  await tx.query(
   "UPDATE restaurant_ticket_items SET status='SENT_TO_KITCHEN',updated_at=transaction_timestamp() WHERE shop_id=$1 AND ticket_id=$2 AND status<>'VOIDED'",
   [actor.shopId,ticketId]);
  const saved=await tx.query(
   `INSERT INTO restaurant_kitchen_dispatches
    (shop_id,ticket_id,ticket_version,request_key,snapshot_sha256,snapshot_json,submitted_by)
    VALUES($1,$2,$3,$4,$5,$6::jsonb,$7)
    RETURNING id,ticket_id,ticket_version,request_key,snapshot_sha256,snapshot_json,queued_at`,
   [actor.shopId,ticketId,expectedVersion,requestKey,snapshotSha256,JSON.stringify(snapshot),actor.id]);
  await tx.query(
   "INSERT INTO audit_events(shop_id,user_id,action,target_id,detail) VALUES($1,$2,'RESTAURANT_KOT_QUEUED',$3,$4::jsonb)",
   [actor.shopId,actor.id,saved.rows[0].id,JSON.stringify({ticketId,ticketVersion:expectedVersion,snapshotSha256})]);
  return {...record(saved.rows[0]),replayed:false};
 });
}
export async function getRestaurantKitchenDispatch(shopId:string,ticketId:string){
 if(!restaurantKitchenEnabled())fail(503,'RESTAURANT_KITCHEN_DISABLED','Restaurant Kitchen Queue চালু নেই');
 return scopedTx(shopId,async tx=>{
  const r=await tx.query(
   `SELECT k.id,k.ticket_id,k.ticket_version,k.request_key,k.snapshot_sha256,k.snapshot_json,k.queued_at,
          t.status AS ticket_status
    FROM restaurant_kitchen_dispatches k
    JOIN restaurant_tickets t ON t.shop_id=k.shop_id AND t.id=k.ticket_id
    WHERE k.shop_id=$1 AND k.ticket_id=$2`,[shopId,ticketId]);
  if(!r.rows[0])fail(404,'KITCHEN_DISPATCH_NOT_FOUND','এই টিকিটের Kitchen Queue record নেই');
  return record(r.rows[0]);
 },{readOnly:true});
}
export async function listRestaurantKitchenQueue(shopId:string){
 if(!restaurantKitchenEnabled())fail(503,'RESTAURANT_KITCHEN_DISABLED','Restaurant Kitchen Queue চালু নেই');
 return scopedTx(shopId,async tx=>{
  const rows=await tx.query(
   `SELECT k.id,k.ticket_id,k.ticket_version,k.request_key,k.snapshot_sha256,k.snapshot_json,k.queued_at,
      t.status AS ticket_status
    FROM restaurant_kitchen_dispatches k
    JOIN restaurant_tickets t ON t.shop_id=k.shop_id AND t.id=k.ticket_id
    WHERE k.shop_id=$1
    ORDER BY k.queued_at DESC,k.id DESC LIMIT 100`,[shopId]);
  return {dispatches:rows.rows.map(record)};
 },{readOnly:true});
}
