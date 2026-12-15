import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const file=new URL('../sql/candidates/gl05at_zx_g16_vat_partial_source_writer_UNNUMBERED.sql',import.meta.url);
const source=readFileSync(file,'utf8');
const original=readFileSync(new URL('../sql/236_agent6_forward_agent6_g16_manual_partial_refund_select_successor.sql',import.meta.url),'utf8');

test('GL05AT-ZX is a NEW isolated private G16 candidate, not original SQL236 replacement',()=>{
 assert.match(original,/CREATE OR REPLACE FUNCTION public\.g16_apply_original_partial_return\(/);
 assert.match(source,/CREATE FUNCTION public\.g16_apply_original_vat_partial_return_candidate\(/);
 assert.doesNotMatch(source,/CREATE OR REPLACE FUNCTION public\.g16_apply_original_partial_return\(/);
 assert.match(source,/PHARMACY_G16_RETURN_ORIGINAL_HANDOVER_REQUIRED/);
 assert.match(source,/SERIAL_PARTIAL_MIXED_PARTITION_INVALID/);
 assert.match(source,/ORDER BY CASE WHEN method/);
 assert.match(source,/REVOKE ALL ON FUNCTION public\.g16_apply_original_vat_partial_return_candidate\(/);
 assert.match(source,/FROM PUBLIC,ozzyl_app;/);
 assert.match(source,/OWNER TO ozzyl_g16_bill_poster;/);
 assert.doesNotMatch(source,/GRANT EXECUTE ON FUNCTION public\.g16_apply_original_vat_partial_return_candidate/);
});
test('GL05AT-ZX signed VAT source: default OFF, immutable, tenant RLS, restricted poster',()=>{
 assert.match(source,/enabled boolean NOT NULL DEFAULT false/);
 assert.match(source,/R09_EXCLUSIVE_G16_CUMULATIVE_V1/);
 assert.match(source,/G16_VAT_RETURN_POLICY_NOT_ADOPTED/);
 assert.match(source,/RLS\b|ROW LEVEL SECURITY/);
 assert.equal((source.match(/FORCE ROW LEVEL SECURITY/g)||[]).length,2);
 assert.match(source,/USING\(shop_id=NULLIF\(current_setting\('app\.shop_id',true\),''\)::uuid\)/);
 assert.match(source,/WITH CHECK\(shop_id=NULLIF\(current_setting\('app\.shop_id',true\),''\)::uuid\)/);
 assert.match(source,/G16_VAT_RETURN_SOURCE_IMMUTABLE/);
 assert.match(source,/BEFORE UPDATE OR DELETE/);
 assert.match(source,/GRANT SELECT,INSERT ON public\.g16_vat_partial_return_allocations_candidate/);
 assert.match(source,/TO ozzyl_g16_bill_poster/);
 assert.match(source,/pg_has_role\('ozzyl_app','ozzyl_g16_bill_poster','MEMBER'\)/);
});
test('GL05AT-ZX fiscal split cannot use client-supplied VAT or omit original source',()=>{
 assert.match(source,/invoice_tax_snapshots t/);
 assert.match(source,/v_tax\.subtotal_minor\+v_tax\.tax_minor<>v_tax\.total_minor/);
 assert.match(source,/floor\(\(v_tax\.subtotal_minor::numeric\*v_tax\.rate_bps\+5000\)\/10000\)/);
 assert.match(source,/line_net:=CASE WHEN l\.rn=l\.n THEN v_tax\.subtotal_minor-allocated/);
 assert.match(source,/line_vat:=CASE WHEN l\.rn=l\.n THEN v_tax\.tax_minor-vat_allocated/);
 assert.match(source,/prior_credit<>prior_net\+prior_vat/);
 assert.match(source,/line_credit_net:=floor\(line_net\*\(prior_qty\+qty\)\/l\.quantity\)-prior_net/);
 assert.match(source,/line_credit_vat:=floor\(line_vat\*\(prior_qty\+qty\)\/l\.quantity\)-prior_vat/);
 assert.match(source,/IF line_credit IS DISTINCT FROM \(x->>'creditMinor'\)::numeric/);
 assert.match(source,/INSERT INTO public\.g16_vat_partial_return_allocations_candidate/);
 assert.match(source,/tax_snapshot_digest/);
 assert.match(source,/original_tax_policy_version/);
 assert.match(source,/q\.credit_minor=a\.total_credit_minor/);
 assert.match(source,/a\.total_credit_minor=q\.credit_minor/);
});
test('GL05AT-ZX excludes unsupported refunds, damaged, undelivered, serial and pharmacy',()=>{
 assert.match(source,/G16_VAT_RETURN_REFUND_BEARING_NOT_SUPPORTED/);
 assert.match(source,/r\.refund_minor IS DISTINCT FROM 0/);
 assert.match(source,/r\.recorded_only IS DISTINCT FROM true/);
 assert.match(source,/G16_VAT_RETURN_FULL_INSPECTED_RESTOCK_ONLY/);
 assert.match(source,/G16_VAT_RETURN_CLIENT_TAX_OVERRIDE_FORBIDDEN/);
 assert.match(source,/G16_VAT_RETURN_SIMPLE_PCS_ONLY/);
 assert.match(source,/li\.delivered_quantity IS DISTINCT FROM li\.quantity/);
 assert.match(source,/li\.reserved_pieces IS DISTINCT FROM 0/);
 assert.match(source,/electronics_product_profiles/);
 assert.match(source,/serial_tracking_enabled/);
 assert.match(source,/pharmacy_product_controls/);
 assert.match(source,/canPostJournal',false/);
 assert.match(source,/independentRefundSettlementVerified',false/);
 assert.match(source,/taxAdjustmentPosted',false/);
});
