import type {PoolClient} from 'pg';
import {scopedTx} from './db.js';
import {requireRestaurantTransactionalActivation,type RestaurantTxActor} from './restaurant-transactional-access.js';
import type {FloorRow, TableRow} from './restaurant-floor-schema.js';

export class RestaurantFloorError extends Error {
  constructor(public readonly statusCode:number, public readonly code:string, message:string){super(message); this.name='RestaurantFloorError';}
}
const fail = (status:number, code:string, message:string): never => { throw new RestaurantFloorError(status, code, message); };
export interface RestaurantActor extends RestaurantTxActor { role:string; active?:boolean }

export async function authorizeOwnerWrite(tx:PoolClient, actor:RestaurantActor){
  const r = await tx.query(
    'SELECT m.role,m.active,m.invite_revoked_at,s.active_until,s.subscription_mode,s.subscription_disabled_at FROM memberships m JOIN shops s ON s.id=m.shop_id WHERE m.shop_id=$1 AND m.user_id=$2 FOR SHARE',
    [actor.shopId, actor.id]
  );
  const m = r.rows[0];
  if (!m || m.role !== 'OWNER' || !m.active || m.invite_revoked_at) fail(403,'FORBIDDEN','দোকানের মালিকের অনুমতি প্রয়োজন');
  if (m.subscription_disabled_at || (m.subscription_mode !== 'ONGOING' && new Date(m.active_until).getTime() <= Date.now()))
    fail(403,'SUBSCRIPTION_EXPIRED','দোকানের সাবস্ক্রিপশন শেষ হয়েছে');
  await requireRestaurantTransactionalActivation(tx,actor,true);
}
function floorRow(r:Record<string,unknown>):FloorRow{
  return {id:String(r.id), shopId:String(r.shop_id), name:String(r.name), sortOrder:Number(r.sort_order), active:Boolean(r.active)};
}
function tableRow(r:Record<string,unknown>):TableRow{
  return {id:String(r.id), shopId:String(r.shop_id), floorId:String(r.floor_id), name:String(r.name), seats:Number(r.seats), status:String(r.status) as TableRow['status'], active:Boolean(r.active), version:Number(r.version)};
}

export async function listFloorsWithTables(shopId:string){
  return scopedTx(shopId, async tx => {
    const floors = (await tx.query('SELECT id,shop_id,name,sort_order,active FROM restaurant_floors WHERE shop_id=$1 ORDER BY active DESC, sort_order ASC, lower(name) ASC, id ASC LIMIT 200',[shopId])).rows.map(floorRow);
    const tables = (await tx.query('SELECT id,shop_id,floor_id,name,seats,status,active,version FROM restaurant_tables WHERE shop_id=$1 ORDER BY active DESC, lower(name) ASC, id ASC LIMIT 1000',[shopId])).rows.map(tableRow);
    return {floors, tables};
  });
}

export async function createFloor(actor:RestaurantActor, input:{name:string; sortOrder?:number}){
  return scopedTx(actor.shopId, async tx => {
    await authorizeOwnerWrite(tx, actor);
    const r = await tx.query(
      'INSERT INTO restaurant_floors(shop_id,name,sort_order,created_by,updated_by) VALUES($1,$2,$3,$4,$4) RETURNING id,shop_id,name,sort_order,active',
      [actor.shopId, input.name.trim(), input.sortOrder ?? 0, actor.id]
    );
    return floorRow(r.rows[0]);
  });
}

export async function updateFloor(actor:RestaurantActor, floorId:string, input:{name?:string; sortOrder?:number; active?:boolean}){
  return scopedTx(actor.shopId, async tx => {
    await authorizeOwnerWrite(tx, actor);
    const r = await tx.query(
      `UPDATE restaurant_floors SET
        name=COALESCE($3,name),
        sort_order=COALESCE($4,sort_order),
        active=COALESCE($5,active),
        updated_by=$2,
        updated_at=clock_timestamp()
       WHERE shop_id=$1 AND id=$6
       RETURNING id,shop_id,name,sort_order,active`,
      [actor.shopId, actor.id, input.name?.trim() ?? null, input.sortOrder ?? null, input.active ?? null, floorId]
    );
    if (!r.rows[0]) fail(404,'FLOOR_NOT_FOUND','ফ্লোর পাওয়া যায়নি');
    return floorRow(r.rows[0]);
  });
}

export async function createTable(actor:RestaurantActor, floorId:string, input:{name:string; seats?:number}){
  return scopedTx(actor.shopId, async tx => {
    await authorizeOwnerWrite(tx, actor);
    const floor = await tx.query('SELECT id FROM restaurant_floors WHERE shop_id=$1 AND id=$2 AND active=true',[actor.shopId, floorId]);
    if (!floor.rows[0]) fail(404,'FLOOR_NOT_FOUND','সক্রিয় ফ্লোর পাওয়া যায়নি');
    const r = await tx.query(
      'INSERT INTO restaurant_tables(shop_id,floor_id,name,seats,created_by,updated_by) VALUES($1,$2,$3,$4,$5,$5) RETURNING id,shop_id,floor_id,name,seats,status,active,version',
      [actor.shopId, floorId, input.name.trim(), input.seats ?? 4, actor.id]
    );
    return tableRow(r.rows[0]);
  });
}

export async function updateTable(actor:RestaurantActor, tableId:string, input:{name?:string; seats?:number; status?:TableRow['status']; active?:boolean}){
  return scopedTx(actor.shopId, async tx => {
    await authorizeOwnerWrite(tx, actor);
    const r = await tx.query(
      `UPDATE restaurant_tables SET
        name=COALESCE($3,name),
        seats=COALESCE($4,seats),
        status=COALESCE($5,status),
        active=COALESCE($6,active),
        updated_by=$2,
        updated_at=clock_timestamp(),
        version=version+1
       WHERE shop_id=$1 AND id=$7
       RETURNING id,shop_id,floor_id,name,seats,status,active,version`,
      [actor.shopId, actor.id, input.name?.trim() ?? null, input.seats ?? null, input.status ?? null, input.active ?? null, tableId]
    );
    if (!r.rows[0]) fail(404,'TABLE_NOT_FOUND','টেবিল পাওয়া যায়নি');
    return tableRow(r.rows[0]);
  });
}
