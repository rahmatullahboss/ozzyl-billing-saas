/**
 * Seven excluded SQL alternatives: effective PostgreSQL 18 function/trigger
 * catalog evidence. Test-only helper; accepts an isolated PG client after 232
 * review-only migrations, never connects to Production or changes source SQL.
 *
 * Passing means effective definitions are present and their guarded contracts
 * are still the installed winners. It is NOT semantic equivalence certification.
 */
import assert from 'node:assert/strict';

const seven=[
 {id:'sealed-loose-full',name:'g16_restore_original_full_tracked_return',
  markers:['g16_restore_original_mixed_full_return'],definer:true},
 {id:'pharmacy-original-cogs',name:'cogs_record_stock_movement',
  markers:['MISSING_RECEIPT_PROVENANCE','NON_SALE_PURCHASE_ASSET']},
 {id:'exact-partial',name:'g16_serial_combined_partial_line_complete',
  markers:['SERIAL_PARTIAL_EXACT_EVIDENCE_REQUIRED','pg_current_xact_id'],definer:true},
 {id:'nonstock-disposition',name:'g16_serial_nonstock_disposition',
  markers:['G16_SERIAL_NONSTOCK_ORIGINAL_RECEIPT_REQUIRED',
    'G16_SERIAL_NONSTOCK_UNIT_INVALID'],definer:true},
 {id:'joint-nonstock-salvage',name:'g16_restore_nonstock_tracked_serial',
  markers:['G16_NONSTOCK_SALVAGE_ORIGINAL_EVIDENCE_REQUIRED',
    'g16_tracked_salvage_pending'],definer:true},
 {id:'joint-mixed-partial',name:'g16_partial_mixed_return_complete',
  markers:['SERIAL_PARTIAL_MIXED_INCOMPLETE','pg_current_xact_id']},
 {id:'sealed-custody',name:'electronics_pack_metadata_guard',
  markers:['SERIAL_PACK_DELETE_FORBIDDEN','SERIAL_PACK_PROVENANCE_IMMUTABLE',
    'SERIAL_PACK_NEW_EVENT_REQUIRED']}
];

export async function assertSevenEffectiveSqlCatalog(client){
 const names=seven.map(x=>x.name);
 const rows=(await client.query(`SELECT p.proname, p.prosecdef, p.proowner::regrole::text AS owner,
    pg_get_functiondef(p.oid) AS definition,
    has_function_privilege('ozzyl_app',p.oid,'EXECUTE') AS app_execute
    FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
    WHERE n.nspname='public' AND p.proname=ANY($1::text[])
    ORDER BY p.proname`,[names])).rows;
 const byName=new Map(rows.map(x=>[x.proname,x]));
 assert.equal(byName.size,seven.length,'Each final effective function must be installed exactly once');
 const verdict=[];
 for(const item of seven){
  const fn=byName.get(item.name);
  assert.ok(fn,'Missing final function for '+item.id);
  assert.equal(typeof fn.definition,'string');
  if(item.definer!==undefined)
   assert.equal(fn.prosecdef,item.definer,item.name+' SECURITY DEFINER identity drift');
  for(const marker of item.markers)
   assert.ok(fn.definition.includes(marker),item.id+' effective function missing '+marker);
  verdict.push({
   alternative:item.id,effectiveFunction:item.name,
   definer:fn.prosecdef,owner:fn.owner,
   appExecute:fn.app_execute,markers:item.markers.length
  });
 }
 const trigNames=[
  'g16_partial_mixed_return_complete',
  'g16_serial_combined_partial_line_complete'
 ];
 const triggers=(await client.query(`SELECT t.tgname,
   t.tgrelid::regclass::text AS relation,
   t.tgdeferrable,t.tginitdeferred,
   t.tgenabled,
   p.proname AS function_name
   FROM pg_trigger t JOIN pg_proc p ON p.oid=t.tgfoid
   WHERE NOT t.tgisinternal AND t.tgname=ANY($1::text[])
   ORDER BY t.tgname`,[trigNames])).rows;
 for(const name of trigNames){
  const found=triggers.filter(x=>x.tgname===name);
  assert.equal(found.length,1,'Missing/duplicate installed deferred trigger '+name);
  const trig=found[0];
  assert.equal(trig.relation,'invoice_order_partial_return_lines');
  assert.equal(trig.function_name,name);
  assert.equal(trig.tgdeferrable,true);
  assert.equal(trig.tginitdeferred,true);
  assert.equal(trig.tgenabled,'O');
 }
 const packGuard=(await client.query(`SELECT t.tgname,t.tgrelid::regclass::text AS relation,
    t.tgenabled,p.proname AS function_name
    FROM pg_trigger t JOIN pg_proc p ON p.oid=t.tgfoid
    WHERE NOT t.tgisinternal AND p.proname='electronics_pack_metadata_guard'`)).rows;
 for(const table of ['electronics_serial_pack_memberships','electronics_serial_pack_containers'])
  assert.ok(packGuard.some(x=>x.relation===table && x.tgenabled==='O'),
   'Final sealed metadata mutation guard not attached to '+table);
 const checks={
  sevenAlternatives:verdict,exactDeferredTriggers:triggers.length,
  sealedPackGuardAttachments:packGuard.length,
  sourceDisposition:'REVIEW_ONLY_NOT_ADMITTED',
  productionSqlAuthorized:false
 };
 return checks;
}
