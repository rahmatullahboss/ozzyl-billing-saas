/** Reproducible QA-only additive correction. Never rewrite pinned proposed 232. */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {resolve} from 'node:path';

const root=resolve(new URL('..',import.meta.url).pathname);
const source=readFileSync(resolve(root,'sql/candidates/agent3_g16_same_tx_funded_cash_downgrade_UNNUMBERED.sql'),'utf8');
const sha=createHash('sha256').update(source).digest('hex');
assert.equal(sha,'e934fece1e4f104a68aa18c60382cc899bd935c048144c4fdf17216445950cb0',
  'pinned proposed 232 source changed; review upstream before generating an overlay');
const begin='CREATE OR REPLACE FUNCTION public.g16_apply_original_partial_return(';
const next='CREATE OR REPLACE FUNCTION public.g16_apply_approved_warranty_nonstock_return(';
const first=source.indexOf(begin),last=source.indexOf(next);
assert.ok(first>=0&&last>first,'function boundaries changed');
const prior=source.slice(first,last).trimEnd();
const selector="SELECT *,xmin::text AS xid INTO f FROM public.refund_records WHERE shop_id=p_shop AND invoice_id=p_invoice AND partial_return_id=p_return AND method='EXCHANGE_CREDIT';";
const replacement=`SELECT *,xmin::text AS xid INTO f FROM public.refund_records
   WHERE shop_id=p_shop AND invoice_id=p_invoice AND partial_return_id=p_return
   AND ((r.warranty_exchange_claim_id IS NOT NULL AND method='EXCHANGE_CREDIT')
        OR (r.warranty_exchange_claim_id IS NULL AND method IN('CASH','MANUAL_BANK','MANUAL_MOBILE')))
   ORDER BY id LIMIT 1;`;
const oldGuard="f.method IN('CASH','MANUAL_BANK','MANUAL_MOBILE') OR";
const newGuard=`(f.method IN('CASH','MANUAL_BANK','MANUAL_MOBILE')
          AND r.warranty_exchange_claim_id IS NULL
          AND f.amount_minor=r.refund_minor
          AND (SELECT count(*) FROM public.refund_records h
               WHERE h.shop_id=p_shop AND h.invoice_id=p_invoice AND h.partial_return_id=p_return)=1) OR`;
assert.equal(prior.split(selector).length,2,'expected exact EXCHANGE_CREDIT-only selector');
assert.equal(prior.split(oldGuard).length,2,'expected exact ordinary refund guard');
let corrected=prior.replace(selector,replacement).replace(oldGuard,newGuard);
// 232 also accidentally dropped the earlier canonical mixed damaged-pack extension.
// Restore that already-reviewed implementation verbatim, not a new stock writer.
const advancedPath='sql/candidates/agent_a_tracked_mixed_pack_return_UNNUMBERED.sql';
const advanced=readFileSync(resolve(root,advancedPath),'utf8');
const manifest=JSON.parse(readFileSync(resolve(root,'docs/coordination/tasks/AGENT6-FINAL-MIGRATION-FORWARD-MANIFEST-20261125.json'),'utf8'));
const advancedEntry=manifest.forward.find(x=>x.sourcePath===advancedPath);
assert.ok(advancedEntry,'existing mixed-pack source absent from immutable proposal');
assert.equal(createHash('sha256').update(advanced).digest('hex'),advancedEntry.sourceSha256,
 'pinned mixed-pack source changed; mandatory independent review');
const damageNames='v_damaged_ids uuid[]; v_damaged_keys text[]; v_group_keys text[]; v_selected_roots uuid[];';
const declarations='v_serial boolean; v_cross boolean;';
assert.equal(corrected.split(declarations).length,2);
corrected=corrected.replace(declarations,declarations+' '+damageNames);
const movement="rel:=unhanded*factor;restore:=CASE WHEN x->'restockable'='true'::jsonb THEN received*factor ELSE 0 END;";
const stockLock='SELECT * INTO s FROM public.location_stock WHERE shop_id=p_shop AND product_id=p.id AND location_id=l.source_location_id FOR UPDATE;';
const advancedStart=advanced.indexOf(movement),advancedEnd=advanced.indexOf(stockLock,advancedStart);
assert.ok(advancedStart>=0&&advancedEnd>advancedStart);
const damagedBlock=advanced.slice(advancedStart+movement.length,advancedEnd);
assert.ok(damagedBlock.includes('v_damaged_ids')&&damagedBlock.includes('SERIAL_PARTIAL_MIXED_PARTITION_INVALID'));
const stockStart=corrected.indexOf(movement),stockEnd=corrected.indexOf(stockLock,stockStart);
assert.ok(stockStart>=0&&stockEnd>stockStart);
assert.equal(corrected.slice(stockStart+movement.length,stockEnd).trim(),'','232 has altered original stock-lock interval');
corrected=corrected.slice(0,stockStart+movement.length)+damagedBlock+corrected.slice(stockEnd);
const oldFields='restocked_pieces,credit_minor,inspected,restockable)';
const oldValues='VALUES(p_shop,p_return,p_invoice,l.id,qty,unhanded,received,rel,restore,line_credit,received>0,restore>0);';
assert.equal(corrected.split(oldFields).length,2,'partial return line column insert changed');
assert.equal(corrected.split(oldValues).length,2,'partial return line value insert changed');
corrected=corrected.replace(oldFields,'restocked_pieces,credit_minor,inspected,restockable,damaged_unit_ids)')
 .replace(oldValues,'VALUES(p_shop,p_return,p_invoice,l.id,qty,unhanded,received,rel,restore,line_credit,received>0,restore>0,v_damaged_ids);');
assert.ok(corrected.includes('v_damaged_ids:=NULL'));
assert.ok(corrected.includes('v_damaged_ids);'));
assert.ok(corrected.includes("AND r.warranty_exchange_claim_id IS NULL"));
assert.ok(corrected.includes('f.amount_minor=r.refund_minor'));
assert.ok(corrected.includes('AND cash.amount_minor=r.refund_minor-f.amount_minor'));
assert.ok(corrected.includes("f.xid<>pg_current_xact_id()::text"));
assert.ok(corrected.includes("PERFORM public.g16_lock_active_branch"));
assert.ok(corrected.includes("G16_PARTIAL_RETURN_SHIFT_INVALID"));
const filename=resolve(root,'sql/candidates/agent3_g16_partial_refund_method_repair_UNNUMBERED.sql');
const output=`-- Agent3 independent additive compatibility overlay, QA ONLY / NOT ADMITTED.
-- Must follow proposed 232; preserve all 87 historical and 134 proposed hashes.
-- Compatible with original CASH/MANUAL_BANK/MANUAL_MOBILE and G10 exchange split.
-- Exact same function signature, SECURITY DEFINER, RLS/actor/epoch and money gates.
-- No new grants; A00 and Agent6 must review registration and numbering.
BEGIN;
DO $gate$ BEGIN
 IF to_regprocedure('public.g16_apply_original_partial_return(uuid,uuid,uuid,uuid,text,bigint,uuid,jsonb)') IS NULL
 THEN RAISE EXCEPTION 'AGENT3_PARTIAL_REFUND_232_PREREQUISITE_MISSING'; END IF;
END $gate$;

${corrected}

COMMIT;
`;
writeFileSync(filename,output);
console.log('AGENT3_ADDITIVE_SQL_GENERATED',JSON.stringify({
 sourceSha256:sha,sqlSha256:createHash('sha256').update(output).digest('hex'),
 sourceFunctionReused:true,selectorFixed:true,ordinarySingleExactRefundRequired:true,
 exchangeSplitRequired:true,file:'sql/candidates/agent3_g16_partial_refund_method_repair_UNNUMBERED.sql'}));
