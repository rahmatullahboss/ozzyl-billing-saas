/**
 * Read-only historical sealed-pack readiness scan for a candidate PG18 schema.
 * This specifically detects pre-existing/imported incomplete sealed membership
 * that active DML triggers prevent NEW writers from creating. It is not a
 * repair script, and does not infer that detached loose units are invalid.
 *
 * For proving the diagnostic itself, the caller may pass a private pg_temp
 * schema containing tiny synthetic fixtures. No production triggers disabled.
 */
import assert from 'node:assert/strict';

function source(schema){
 assert.ok(schema==='public'||schema==='pg_temp','Only final or temporary QA schema supported');
 return table=>schema+'.'+table;
}
export function historicalPackScanSql(schema='public'){
 const t=source(schema);
 return `WITH sealed_box AS (
   SELECT b.shop_id,b.id,b.capacity,
     count(m.unit_id)::bigint members,
     count(m.unit_id) FILTER(WHERE
       m.product_id=b.product_id AND m.receipt_line_id=b.receipt_line_id
       AND m.location_id=b.location_id)::bigint valid_members
   FROM ${t('electronics_serial_pack_containers')} b
   LEFT JOIN ${t('electronics_serial_pack_memberships')} m
     ON m.shop_id=b.shop_id AND m.box_id=b.id
   WHERE b.kind='BOX' AND b.state='SEALED'
   GROUP BY b.shop_id,b.id,b.capacity
 ), sealed_carton AS (
   SELECT c.shop_id,c.id,c.capacity,
     count(b.id)::bigint children,
     count(b.id) FILTER(WHERE b.state='SEALED' AND b.kind='BOX'
       AND b.product_id=c.product_id AND b.receipt_line_id=c.receipt_line_id
       AND b.location_id=c.location_id)::bigint valid_children
   FROM ${t('electronics_serial_pack_containers')} c
   LEFT JOIN ${t('electronics_serial_pack_containers')} b
     ON b.shop_id=c.shop_id AND b.parent_carton_id=c.id
   WHERE c.kind='CARTON' AND c.state='SEALED'
   GROUP BY c.shop_id,c.id,c.capacity
 ), originals AS (
   SELECT e.shop_id,e.receipt_line_id,e.product_id,
     count(DISTINCT u.id)::bigint units,
     count(DISTINCT m.unit_id)::bigint original_members
   FROM ${t('electronics_serial_pack_events')} e
   LEFT JOIN ${t('electronics_serial_units')} u
     ON u.shop_id=e.shop_id AND u.product_id=e.product_id
       AND u.receipt_line_id=e.receipt_line_id
   LEFT JOIN ${t('electronics_serial_pack_memberships')} m
     ON m.shop_id=u.shop_id AND m.unit_id=u.id
       AND m.product_id=u.product_id AND m.receipt_line_id=u.receipt_line_id
   WHERE e.kind='GRN'
   GROUP BY e.shop_id,e.receipt_line_id,e.product_id
 ) SELECT
   (SELECT count(*)::int FROM sealed_box
     WHERE capacity IS NULL OR capacity NOT BETWEEN 1 AND 500
       OR members<>capacity OR valid_members<>capacity) AS "incompleteSealedBoxes",
   (SELECT count(*)::int FROM sealed_carton
     WHERE capacity IS NULL OR capacity NOT BETWEEN 1 AND 500
       OR children<>capacity OR valid_children<>capacity) AS "incompleteSealedCartons",
   (SELECT count(*)::int FROM originals
     WHERE units=0 OR original_members<>units) AS "missingOriginalMembers",
   (SELECT count(*)::int FROM (
     SELECT shop_id,unit_id FROM ${t('electronics_serial_pack_memberships')}
     GROUP BY shop_id,unit_id HAVING count(*)>1
   ) duplicated) AS "duplicateOriginalMembers",
   (SELECT count(*)::int FROM ${t('electronics_serial_pack_memberships')} m
     LEFT JOIN ${t('electronics_serial_pack_containers')} b
       ON b.shop_id=m.shop_id AND b.id=m.box_id
     WHERE m.box_id IS NOT NULL AND (b.id IS NULL
       OR b.kind<>'BOX' OR b.state<>'SEALED'
       OR b.product_id<>m.product_id
       OR b.receipt_line_id<>m.receipt_line_id
       OR b.location_id<>m.location_id)) AS "wrongBoxProvenance",
   (SELECT count(*)::int FROM (
     SELECT shop_id,id AS target_id,product_id,receipt_line_id,last_event_id,kind,state,
        'CONTAINER'::text AS target_kind
     FROM ${t('electronics_serial_pack_containers')}
     UNION ALL
     SELECT shop_id,unit_id AS target_id,product_id,receipt_line_id,last_event_id,
       NULL::text AS kind,NULL::text AS state,'UNIT'::text AS target_kind
     FROM ${t('electronics_serial_pack_memberships')}
   ) last_link
   LEFT JOIN ${t('electronics_serial_pack_events')} e
     ON e.shop_id=last_link.shop_id AND e.id=last_link.last_event_id
   WHERE e.id IS NULL
     OR e.product_id IS DISTINCT FROM last_link.product_id
     OR (e.kind='GRN' AND e.receipt_line_id IS DISTINCT FROM last_link.receipt_line_id)
     OR (last_link.state='OPEN' AND e.kind='GRN')
     OR (last_link.state='SEALED' AND e.kind IN ('OPEN_BOX','OPEN_CARTON'))
      OR (last_link.target_kind='CONTAINER' AND
        NOT coalesce(last_link.target_id=ANY(e.affected_container_ids),false))
      OR (last_link.target_kind='UNIT' AND
        NOT coalesce(last_link.target_id=ANY(e.affected_unit_ids),false))
   ) AS "wrongPackLastEventProvenance"`;
}
export async function historicalPackViolationCounts(client,schema='public'){
 const rows=(await client.query(historicalPackScanSql(schema))).rows;
 assert.equal(rows.length,1);
 const result=rows[0];
 for(const value of Object.values(result))
  assert.ok(Number.isInteger(value)&&value>=0,'Malformed historical count');
 return result;
}
export function assertHistoricalPackClean(counts){
 const bad=Object.entries(counts).filter(([,count])=>count!==0);
 assert.deepEqual(bad,[],'HISTORICAL_SEALED_PACK_MEMBERSHIP_REPAIR_REQUIRED');
}
export async function verifyHistoricalPackDetectorWithDisposableFixtures(client){
 // These temporary synthetic shadow tables intentionally have no historical
 // constraints; real public tables and their triggers remain intact.
 const tables={
  electronics_serial_pack_containers:
   'shop_id,id,product_id,receipt_line_id,location_id,kind,state,capacity,parent_carton_id,last_event_id',
  electronics_serial_pack_memberships:
   'shop_id,unit_id,product_id,receipt_line_id,location_id,box_id,last_event_id',
  electronics_serial_pack_events:
   'shop_id,id,product_id,receipt_line_id,kind,affected_container_ids,affected_unit_ids',
  electronics_serial_units:'shop_id,id,product_id,receipt_line_id'
 };
 for(const [name,cols] of Object.entries(tables)){
  await client.query(`CREATE TEMP TABLE ${name} AS
    SELECT ${cols} FROM public.${name} WHERE FALSE`);
 }
 const uuid=i=>'00000000-0000-4000-8000-'+String(i).padStart(12,'0');
 const [shop,product,receipt,location,carton,box,unit1,unit2,event]=
  [101,102,103,104,105,106,107,108,109].map(uuid);
 await client.query(`INSERT INTO pg_temp.electronics_serial_pack_containers
    (shop_id,id,product_id,receipt_line_id,location_id,kind,state,capacity,parent_carton_id,last_event_id)
    VALUES ($1,$5,$2,$3,$4,'CARTON','SEALED',1,NULL,$7),
           ($1,$6,$2,$3,$4,'BOX','SEALED',2,$5,$7)`,
    [shop,product,receipt,location,carton,box,event]);
 await client.query(`INSERT INTO pg_temp.electronics_serial_units
    (shop_id,id,product_id,receipt_line_id)
    VALUES ($1,$4,$2,$3),($1,$5,$2,$3)`,
    [shop,product,receipt,unit1,unit2]);
 await client.query(`INSERT INTO pg_temp.electronics_serial_pack_events
    (shop_id,id,product_id,receipt_line_id,kind,affected_container_ids,affected_unit_ids)
    VALUES ($1,$4,$2,$3,'GRN',ARRAY[$5::uuid,$6::uuid],ARRAY[$7::uuid,$8::uuid])`,[shop,product,receipt,event,carton,box,unit1,unit2]);
 await client.query(`INSERT INTO pg_temp.electronics_serial_pack_memberships
    (shop_id,unit_id,product_id,receipt_line_id,location_id,box_id,last_event_id)
    VALUES ($1,$5,$2,$3,$4,$7,$8),($1,$6,$2,$3,$4,$7,$8)`,
    [shop,product,receipt,location,unit1,unit2,box,event]);
 assertHistoricalPackClean(await historicalPackViolationCounts(client,'pg_temp'));
 const negative=[
  {
   sql:'DELETE FROM pg_temp.electronics_serial_pack_memberships WHERE unit_id=$1',
   args:[unit2],keys:['incompleteSealedBoxes','missingOriginalMembers']
  },
  {
   sql:'UPDATE pg_temp.electronics_serial_pack_memberships SET box_id=NULL WHERE unit_id=$1',
   args:[unit2],keys:['incompleteSealedBoxes']
  },
  {
   sql:'UPDATE pg_temp.electronics_serial_pack_memberships SET receipt_line_id=$2 WHERE unit_id=$1',
   args:[unit2,uuid(202)],keys:['incompleteSealedBoxes','missingOriginalMembers','wrongBoxProvenance']
  },
  {
   sql:'UPDATE pg_temp.electronics_serial_pack_containers SET capacity=0 WHERE id=$1',
   args:[box],keys:['incompleteSealedBoxes']
  },
  {
   sql:'INSERT INTO pg_temp.electronics_serial_pack_memberships (shop_id,unit_id,product_id,receipt_line_id,location_id,box_id) VALUES($1,$2,$3,$4,$5,$6)',
   args:[shop,unit1,product,receipt,location,box],keys:['incompleteSealedBoxes','duplicateOriginalMembers']
  },
  {
   sql:"UPDATE pg_temp.electronics_serial_pack_containers SET state='OPEN' WHERE id=$1",
   args:[box],keys:['incompleteSealedCartons','wrongBoxProvenance','wrongPackLastEventProvenance']
  },
  {
   sql:`WITH e AS (INSERT INTO pg_temp.electronics_serial_pack_events(
     shop_id,id,product_id,receipt_line_id,kind)
     VALUES($1,$3,$4,$5,'OPEN_BOX') RETURNING id)
     UPDATE pg_temp.electronics_serial_pack_memberships m
     SET last_event_id=e.id FROM e WHERE m.unit_id=$2`,
   args:[shop,unit1,uuid(340),uuid(341),receipt],
   keys:['wrongPackLastEventProvenance']
  },
  {
   sql:`WITH e AS (INSERT INTO pg_temp.electronics_serial_pack_events(
     shop_id,id,product_id,receipt_line_id,kind)
     VALUES($1,$3,$4,$5,'GRN') RETURNING id)
     UPDATE pg_temp.electronics_serial_pack_containers c
     SET last_event_id=e.id FROM e WHERE c.id=$2`,
   args:[shop,box,uuid(342),product,uuid(343)],
   keys:['wrongPackLastEventProvenance']
  }
 ];
 negative.push(
  {
    // Borrow a same-shop/product/receipt event from another container.
    sql:`WITH e AS (INSERT INTO pg_temp.electronics_serial_pack_events(
      shop_id,id,product_id,receipt_line_id,kind,affected_container_ids,affected_unit_ids)
      VALUES($1,$3,$4,$5,'TRANSFER_ACCEPT',ARRAY[$6::uuid],ARRAY[$7::uuid]) RETURNING id)
      UPDATE pg_temp.electronics_serial_pack_containers c
      SET last_event_id=e.id FROM e WHERE c.id=$2`,
    args:[shop,box,uuid(344),product,receipt,uuid(345),uuid(346)],
    keys:['wrongPackLastEventProvenance']
  },
  {
    // The original serial does not appear among that event's affected units.
    sql:`WITH e AS (INSERT INTO pg_temp.electronics_serial_pack_events(
      shop_id,id,product_id,receipt_line_id,kind,affected_container_ids,affected_unit_ids)
      VALUES($1,$3,$4,$5,'TRANSFER_ACCEPT',ARRAY[$6::uuid],ARRAY[$7::uuid]) RETURNING id)
      UPDATE pg_temp.electronics_serial_pack_memberships m
      SET last_event_id=e.id FROM e WHERE m.unit_id=$2`,
    args:[shop,unit1,uuid(347),product,receipt,box,uuid(348)],
    keys:['wrongPackLastEventProvenance']
  }
 );
 for(const attack of negative){
  await client.query('BEGIN');
  try{
   await client.query(attack.sql,attack.args);
   const counts=await historicalPackViolationCounts(client,'pg_temp');
   for(const key of attack.keys)
    assert.ok(counts[key]>0,'Detector missed imported legacy anomaly: '+key);
  }finally{
   await client.query('ROLLBACK');
  }
  assertHistoricalPackClean(await historicalPackViolationCounts(client,'pg_temp'));
 }
 return {fixture:'synthetic_original_sealed_2_piece_one_box_one_carton',
   importedCorruptionsDetected:negative.length,liveTablesWritten:false};
}
