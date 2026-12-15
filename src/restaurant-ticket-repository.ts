import type {PoolClient} from 'pg';
import {scopedTx} from './db.js';
import {requireRestaurantTransactionalActivation,type RestaurantTxActor} from './restaurant-transactional-access.js';
import {restaurantKitchenEnabled} from './restaurant-kitchen-feature.js';

export class RestaurantTicketError extends Error {
  constructor(public readonly statusCode:number, public readonly code:string, message:string){super(message);this.name='RestaurantTicketError';}
}
const fail=(status:number,code:string,message:string):never=>{throw new RestaurantTicketError(status,code,message);};
export interface Actor extends RestaurantTxActor {role:string;active?:boolean}

export async function authorizeWrite(tx:PoolClient, actor:Actor){
  const r=await tx.query('SELECT m.role,m.active,m.invite_revoked_at,s.active_until,s.subscription_mode,s.subscription_disabled_at FROM memberships m JOIN shops s ON s.id=m.shop_id WHERE m.shop_id=$1 AND m.user_id=$2 FOR SHARE',[actor.shopId,actor.id]);
  const m=r.rows[0];
  if(!m || !m.active || m.invite_revoked_at || !['OWNER','CASHIER'].includes(m.role)) fail(403,'FORBIDDEN','এই দোকানে অনুমতি নেই');
  if(m.subscription_disabled_at || (m.subscription_mode!=='ONGOING' && new Date(m.active_until).getTime()<=Date.now())) fail(403,'SUBSCRIPTION_EXPIRED','দোকানের সাবস্ক্রিপশন শেষ হয়েছে');
 await requireRestaurantTransactionalActivation(tx,actor,false);
}
function row(r:Record<string,unknown>){
  return {id:String(r.id),shopId:String(r.shop_id),tableId:String(r.table_id),ticketNo:Number(r.ticket_no),status:String(r.status),note:r.note==null?null:String(r.note),version:Number(r.version)};
}
function itemRow(r:Record<string,unknown>){
  return {id:String(r.id),ticketId:String(r.ticket_id),productId:r.product_id==null?null:String(r.product_id),nameSnapshot:String(r.name_snapshot),qty:Number(r.qty),note:r.note==null?null:String(r.note),status:String(r.status)};
}

export async function listRestaurantTickets(shopId:string, status?:string){
  return scopedTx(shopId, async tx=>{
    const r=await tx.query(
      `SELECT id,shop_id,table_id,ticket_no,status,note,version FROM restaurant_tickets WHERE shop_id=$1 AND ($2::text IS NULL OR status=$2) ORDER BY opened_at DESC,id DESC LIMIT 200`,
      [shopId,status??null]
    );
    return {tickets:r.rows.map(row)};
  });
}

export async function createRestaurantTicket(actor:Actor,input:{tableId:string;note?:string|null}){
  return scopedTx(actor.shopId, async tx=>{
    await authorizeWrite(tx,actor);
    const t=await tx.query('SELECT id FROM restaurant_tables WHERE shop_id=$1 AND id=$2 AND active=true',[actor.shopId,input.tableId]);
    if(!t.rows[0]) fail(404,'TABLE_NOT_FOUND','সক্রিয় টেবিল পাওয়া যায়নি');
    await tx.query("SELECT pg_advisory_xact_lock(hashtext('rest-ticket-no'), hashtext($1::text))",[actor.shopId]);
    const no=await tx.query('SELECT COALESCE(MAX(ticket_no),0)+1 AS next_no FROM restaurant_tickets WHERE shop_id=$1',[actor.shopId]);
    const nextNo=Number(no.rows[0]?.next_no ?? 1);
    const r=await tx.query(
      `INSERT INTO restaurant_tickets(shop_id,table_id,ticket_no,status,note,opened_by) VALUES($1,$2,$3,'OPEN',$4,$5)
       RETURNING id,shop_id,table_id,ticket_no,status,note,version`,
      [actor.shopId,input.tableId,nextNo,input.note?.trim()||null,actor.id]
    );
    return row(r.rows[0]);
  });
}

export async function addRestaurantTicketItem(actor:Actor,ticketId:string,input:{productId?:string|null;nameSnapshot:string;qty:number;note?:string|null}){
  return scopedTx(actor.shopId, async tx=>{
    await authorizeWrite(tx,actor);
    const ticket=await tx.query(`SELECT id,status FROM restaurant_tickets WHERE shop_id=$1 AND id=$2 FOR UPDATE`,[actor.shopId,ticketId]);
    const tk=ticket.rows[0];
    if(!tk) fail(404,'TICKET_NOT_FOUND','টিকিট পাওয়া যায়নি');
    if(['BILLED','VOIDED','CANCELLED'].includes(String(tk.status))||(restaurantKitchenEnabled()&&String(tk.status)!=='OPEN')) fail(409,'TICKET_CLOSED','Kitchen-এ পাঠানো বা বন্ধ টিকিটে আর আইটেম যোগ করা যাবে না');
    if(input.productId){
      const p=await tx.query('SELECT id FROM catalog_products WHERE shop_id=$1 AND id=$2 AND active=true',[actor.shopId,input.productId]);
      if(!p.rows[0]) fail(404,'PRODUCT_NOT_FOUND','পণ্য পাওয়া যায়নি');
    }
    const r=await tx.query(
      `INSERT INTO restaurant_ticket_items(shop_id,ticket_id,product_id,name_snapshot,qty,note,created_by) VALUES($1,$2,$3,$4,$5,$6,$7)
       RETURNING id,ticket_id,product_id,name_snapshot,qty,note,status`,
      [actor.shopId,ticketId,input.productId??null,input.nameSnapshot.trim(),input.qty,input.note?.trim()||null,actor.id]
    );
    await tx.query(`UPDATE restaurant_tickets SET updated_at=clock_timestamp(), version=version+1 WHERE shop_id=$1 AND id=$2`,[actor.shopId,ticketId]);
    return itemRow(r.rows[0]);
  });
}

export async function updateRestaurantTicketStatus(actor:Actor,ticketId:string,status:string){
  return scopedTx(actor.shopId, async tx=>{
    await authorizeWrite(tx,actor);
    if(restaurantKitchenEnabled()){
      const current=await tx.query<{status:string}>(
        'SELECT status FROM restaurant_tickets WHERE shop_id=$1 AND id=$2 FOR UPDATE',
        [actor.shopId,ticketId]);
      if(!current.rowCount)fail(404,'TICKET_NOT_FOUND','টিকিট পাওয়া যায়নি');
      const state=String(current.rows[0].status);
      if(status==='SENT_TO_KITCHEN')
        fail(409,'KITCHEN_DISPATCH_REQUIRED','Kitchen-এ পাঠাতে Queue command ব্যবহার করুন');
      const next:Record<string,string>={
        OPEN:'CANCELLED',SENT_TO_KITCHEN:'READY',READY:'SERVED',SERVED:'BILL_REQUESTED'
      };
      if(next[state]!==status)
        fail(409,'KITCHEN_INVALID_TICKET_TRANSITION','টিকিটের এই অবস্থার পর নির্ধারিত ধাপ অনুসরণ করুন');
      if(state==='SENT_TO_KITCHEN'){
        const evidence=await tx.query<{id:string;snapshot_sha256:string;snapshot_json:unknown}>(`
          SELECT id,snapshot_sha256,snapshot_json FROM restaurant_kitchen_dispatches
          WHERE shop_id=$1 AND ticket_id=$2`,[actor.shopId,ticketId]);
        if(!evidence.rowCount)fail(409,'KITCHEN_DISPATCH_MISSING','প্রকাশিত Kitchen Order পাওয়া যায়নি');
        const source=evidence.rows[0].snapshot_json as {
          ingredientEvidence?:{plan?:{complete?:boolean;recipes?:Array<{ticketItemId:string;portions:number}>}}
        };
        const plan=source?.ingredientEvidence?.plan;
        if(plan && Array.isArray(plan.recipes)&&plan.recipes.length>0){
          if(plan.complete!==true)
            fail(409,'RESTAURANT_KOT_RECIPE_INCOMPLETE','অসম্পূর্ণ Recipe দিয়ে READY করা যাবে না');
          const complete=await tx.query<{missing_count:string}>(`
            SELECT count(*)::text AS missing_count
            FROM jsonb_array_elements($3::jsonb) recipe
            WHERE (SELECT COALESCE(sum(p.newly_prepared_portions),0)
                   FROM restaurant_preparation_portions p
                   JOIN restaurant_preparation_batches b
                     ON b.shop_id=p.shop_id AND b.id=p.batch_id
                   WHERE p.shop_id=$1 AND p.ticket_id=$2
                     AND p.ticket_item_id=(recipe->>'ticketItemId')::uuid
                     AND b.kitchen_dispatch_id=$4
                     AND b.original_kot_sha256=$5)
               <> (recipe->>'portions')::bigint`,
            [actor.shopId,ticketId,JSON.stringify(plan.recipes),
             evidence.rows[0].id,evidence.rows[0].snapshot_sha256]);
          if(complete.rows[0]?.missing_count!=='0')
            fail(409,'RESTAURANT_PREPARATION_INCOMPLETE','সব রান্না করা portion-এর প্রকৃত Stock posting না হওয়া পর্যন্ত READY নয়');
        }
      }
    }
    const r=await tx.query(
      `UPDATE restaurant_tickets SET status=$3, updated_at=clock_timestamp(), version=version+1,
        closed_at=CASE WHEN $3 IN ('BILLED','VOIDED','CANCELLED') THEN clock_timestamp() ELSE closed_at END,
        closed_by=CASE WHEN $3 IN ('BILLED','VOIDED','CANCELLED') THEN $2 ELSE closed_by END
       WHERE shop_id=$1 AND id=$4 AND status NOT IN ('BILLED','VOIDED','CANCELLED')
       RETURNING id,shop_id,table_id,ticket_no,status,note,version`,
      [actor.shopId,actor.id,status,ticketId]
    );
    if(!r.rows[0]) fail(409,'TICKET_NOT_UPDATABLE','টিকিট পাওয়া যায়নি বা বন্ধ হয়ে গেছে');
    return row(r.rows[0]);
  });
}

export async function getRestaurantTicket(shopId:string,ticketId:string){
  return scopedTx(shopId, async tx=>{
    const t=await tx.query(
      `SELECT rt.id,rt.shop_id,rt.table_id,rt.ticket_no,rt.status,rt.note,rt.version,
              tbl.name AS table_name, fl.name AS floor_name
         FROM restaurant_tickets rt
         JOIN restaurant_tables tbl ON tbl.shop_id=rt.shop_id AND tbl.id=rt.table_id
         JOIN restaurant_floors fl ON fl.shop_id=tbl.shop_id AND fl.id=tbl.floor_id
        WHERE rt.shop_id=$1 AND rt.id=$2`,[shopId,ticketId]);
    if(!t.rows[0]) fail(404,'TICKET_NOT_FOUND','টিকিট পাওয়া যায়নি');
    const items=await tx.query(`SELECT id,ticket_id,product_id,name_snapshot,qty,note,status FROM restaurant_ticket_items WHERE shop_id=$1 AND ticket_id=$2 ORDER BY created_at ASC,id ASC LIMIT 500`,[shopId,ticketId]);
    const tk=t.rows[0];
    return {ticket:{...row(tk), tableName:String(tk.table_name), floorName:String(tk.floor_name)}, items:items.rows.map(itemRow)};
  });
}

export async function updateRestaurantTicketItem(actor:Actor,ticketId:string,itemId:string,input:{nameSnapshot?:string;qty?:number;note?:string|null;status?:string}){
  return scopedTx(actor.shopId, async tx=>{
    await authorizeWrite(tx,actor);
    const ticket=await tx.query(`SELECT id,status FROM restaurant_tickets WHERE shop_id=$1 AND id=$2 FOR UPDATE`,[actor.shopId,ticketId]);
    const tk=ticket.rows[0];
    if(!tk) fail(404,'TICKET_NOT_FOUND','টিকিট পাওয়া যায়নি');
    if(['BILLED','VOIDED','CANCELLED'].includes(String(tk.status))||(restaurantKitchenEnabled()&&String(tk.status)!=='OPEN')) fail(409,'TICKET_CLOSED','Kitchen-এ পাঠানো বা বন্ধ টিকিটের আইটেম বদলানো যাবে না');
    const r=await tx.query(
      `UPDATE restaurant_ticket_items SET
        name_snapshot=COALESCE($4,name_snapshot),
        qty=COALESCE($5,qty),
        note=CASE WHEN $6::boolean THEN $7 ELSE note END,
        status=COALESCE($8,status),
        updated_at=clock_timestamp()
       WHERE shop_id=$1 AND ticket_id=$2 AND id=$3
       RETURNING id,ticket_id,product_id,name_snapshot,qty,note,status`,
      [actor.shopId,ticketId,itemId,input.nameSnapshot?.trim()??null,input.qty??null,input.note!==undefined,input.note?.trim()??null,input.status??null]
    );
    if(!r.rows[0]) fail(404,'TICKET_ITEM_NOT_FOUND','আইটেম পাওয়া যায়নি');
    await tx.query(`UPDATE restaurant_tickets SET updated_at=clock_timestamp(), version=version+1 WHERE shop_id=$1 AND id=$2`,[actor.shopId,ticketId]);
    return itemRow(r.rows[0]);
  });
}

export async function voidRestaurantTicketItem(actor:Actor,ticketId:string,itemId:string){
  return scopedTx(actor.shopId, async tx=>{
    await authorizeWrite(tx,actor);
    const ticket=await tx.query(`SELECT id,status FROM restaurant_tickets WHERE shop_id=$1 AND id=$2 FOR UPDATE`,[actor.shopId,ticketId]);
    const tk=ticket.rows[0];
    if(!tk) fail(404,'TICKET_NOT_FOUND','টিকিট পাওয়া যায়নি');
    if(['BILLED','VOIDED','CANCELLED'].includes(String(tk.status))||(restaurantKitchenEnabled()&&String(tk.status)!=='OPEN')) fail(409,'TICKET_CLOSED','Kitchen-এ পাঠানো বা বন্ধ টিকিটের আইটেম বদলানো যাবে না');
    const existing=await tx.query(`SELECT id,ticket_id,product_id,name_snapshot,qty,note,status FROM restaurant_ticket_items WHERE shop_id=$1 AND ticket_id=$2 AND id=$3 FOR UPDATE`,[actor.shopId,ticketId,itemId]);
    const cur=existing.rows[0];
    if(!cur) fail(404,'TICKET_ITEM_NOT_FOUND','আইটেম পাওয়া যায়নি');
    if(String(cur.status)==='VOIDED') return itemRow(cur);
    const r=await tx.query(
      `UPDATE restaurant_ticket_items SET status='VOIDED', updated_at=clock_timestamp()
       WHERE shop_id=$1 AND ticket_id=$2 AND id=$3
       RETURNING id,ticket_id,product_id,name_snapshot,qty,note,status`,
      [actor.shopId,ticketId,itemId]
    );
    await tx.query(`UPDATE restaurant_tickets SET updated_at=clock_timestamp(), version=version+1 WHERE shop_id=$1 AND id=$2`,[actor.shopId,ticketId]);
    return itemRow(r.rows[0]);
  });
}

export async function getRestaurantTicketBillHandoff(shopId:string,ticketId:string){
  return scopedTx(shopId, async tx=>{
    const t=await tx.query(
      `SELECT rt.id,rt.shop_id,rt.table_id,rt.ticket_no,rt.status,rt.note,rt.version,rt.opened_at,
              tbl.name AS table_name, fl.name AS floor_name
         FROM restaurant_tickets rt
         JOIN restaurant_tables tbl ON tbl.shop_id=rt.shop_id AND tbl.id=rt.table_id
         JOIN restaurant_floors fl ON fl.shop_id=tbl.shop_id AND fl.id=tbl.floor_id
        WHERE rt.shop_id=$1 AND rt.id=$2`,[shopId,ticketId]);
    if(!t.rows[0]) fail(404,'TICKET_NOT_FOUND','টিকিট পাওয়া যায়নি');
    const items=await tx.query(`SELECT id,product_id,name_snapshot,qty,note,status FROM restaurant_ticket_items WHERE shop_id=$1 AND ticket_id=$2 AND status <> 'VOIDED' ORDER BY created_at ASC,id ASC LIMIT 500`,[shopId,ticketId]);
    const tk=t.rows[0];
    return {
      kind:'RESTAURANT_BILL_HANDOFF_DRAFT',
      postingAllowed:false,
      canonicalCheckout:'/api/shops/:shopId/bills',
      ticket:{id:String(tk.id),ticketNo:Number(tk.ticket_no),status:String(tk.status),version:Number(tk.version),tableId:String(tk.table_id),tableName:String(tk.table_name),floorName:String(tk.floor_name)},
      cartLines:items.rows.map(r=>({
        productId:r.product_id==null?null:String(r.product_id),
        description:String(r.name_snapshot),
        name:String(r.name_snapshot),
        quantity:String(Number(r.qty)),
        qty:Number(r.qty),
        note:r.note==null?null:String(r.note)
      }))
    };
  }, {readOnly:true});
}

export async function getRestaurantTicketKot(shopId:string,ticketId:string){
  return scopedTx(shopId, async tx=>{
    const t=await tx.query(
      `SELECT rt.id,rt.shop_id,rt.table_id,rt.ticket_no,rt.status,rt.note,rt.version,rt.opened_at,
              tbl.name AS table_name, fl.name AS floor_name
         FROM restaurant_tickets rt
         JOIN restaurant_tables tbl ON tbl.shop_id=rt.shop_id AND tbl.id=rt.table_id
         JOIN restaurant_floors fl ON fl.shop_id=tbl.shop_id AND fl.id=tbl.floor_id
        WHERE rt.shop_id=$1 AND rt.id=$2`,[shopId,ticketId]);
    if(!t.rows[0]) fail(404,'TICKET_NOT_FOUND','টিকিট পাওয়া যায়নি');
    const items=await tx.query(`SELECT id,name_snapshot,qty,note,status FROM restaurant_ticket_items WHERE shop_id=$1 AND ticket_id=$2 ORDER BY created_at ASC,id ASC LIMIT 500`,[shopId,ticketId]);
    const tk=t.rows[0];
    return {
      kind:'RESTAURANT_KOT_DRAFT',
      postingAllowed:false,
      ticket:{id:String(tk.id),ticketNo:Number(tk.ticket_no),status:String(tk.status),note:tk.note==null?null:String(tk.note),openedAt:new Date(tk.opened_at).toISOString()},
      table:{id:String(tk.table_id),name:String(tk.table_name),floorName:String(tk.floor_name)},
      items:items.rows.map(r=>({id:String(r.id),name:String(r.name_snapshot),qty:Number(r.qty),note:r.note==null?null:String(r.note),status:String(r.status)}))
    };
  }, {readOnly:true});
}

export async function listOpenRestaurantTicketsByTable(shopId:string, tableId:string){
  return scopedTx(shopId, async tx=>{
    const t=await tx.query(`SELECT id FROM restaurant_tables WHERE shop_id=$1 AND id=$2`,[shopId,tableId]);
    if(!t.rows[0]) fail(404,'TABLE_NOT_FOUND','টেবিল পাওয়া যায়নি');
    const r=await tx.query(
      `SELECT id,shop_id,table_id,ticket_no,status,note,version,opened_at
         FROM restaurant_tickets
        WHERE shop_id=$1 AND table_id=$2 AND status IN ('DRAFT','OPEN','SENT_TO_KITCHEN','READY','SERVED','BILL_REQUESTED')
        ORDER BY opened_at ASC,id ASC LIMIT 100`,[shopId,tableId]);
    return r.rows.map(row);
  }, {readOnly:true});
}

export async function restaurantSummary(shopId:string){
  return scopedTx(shopId, async tx=>{
    const byStatus=await tx.query(`SELECT status, COUNT(*)::int AS count FROM restaurant_tickets WHERE shop_id=$1 GROUP BY status ORDER BY status`,[shopId]);
    const openByTable=await tx.query(`
      SELECT t.id AS table_id, t.name AS table_name, COUNT(rt.id)::int AS open_tickets
      FROM restaurant_tables t
      LEFT JOIN restaurant_tickets rt ON rt.shop_id=t.shop_id AND rt.table_id=t.id AND rt.status IN ('DRAFT','OPEN','SENT_TO_KITCHEN','READY','SERVED','BILL_REQUESTED')
      WHERE t.shop_id=$1 AND t.active=true
      GROUP BY t.id,t.name
      ORDER BY t.name ASC, t.id ASC
      LIMIT 500`,[shopId]);
    return {
      ticketsByStatus: byStatus.rows.map(r=>({status:String(r.status),count:Number(r.count)})),
      openTicketsByTable: openByTable.rows.map(r=>({tableId:String(r.table_id),tableName:String(r.table_name),openTickets:Number(r.open_tickets)}))
    };
  }, {readOnly:true});
}

