/**
 * Historical data admission after upgrading a network-isolated real
 * Production-derived 72->232 PostgreSQL18 clone. Query bytes shared with
 * synthetic A2 tests, not a second hand-maintained SQL copy. No credentials,
 * customer values, writes, admission flags or external connectivity.
 */
import assert from 'node:assert/strict';
import {historicalPackScanSql} from './a2-historical-pack-admission-preflight.mjs';
import {historicalGrnCostScanSql} from './a2-historical-grn-cost-admission-preflight.mjs';

const expected={
 pack:['incompleteSealedBoxes','incompleteSealedCartons','missingOriginalMembers',
  'duplicateOriginalMembers','wrongBoxProvenance','wrongPackLastEventProvenance'],
 grn:['activeBatchesWithoutOriginalGrn','inactiveLegacyLotsWithoutOriginalGrn',
  'invalidOriginalAcquisitionEvidence','invalidOriginalPoLineage','duplicatedOriginalGrnSources',
   'unknownPharmacyRecognizedCogs','unreconciledPharmacyOpeningBase',
   'pharmacyPurchaseCogsWithoutOriginalGrn','pharmacyPurchaseSidecarMalformed']
};
const mode=process.argv[2];
if(mode==='--sql'){
 assert.equal(process.argv.length,3);
 const sql=`BEGIN TRANSACTION READ ONLY;
  WITH pack AS (${historicalPackScanSql('public')}),
       grn AS (${historicalGrnCostScanSql('public')})
  SELECT jsonb_build_object('pack',to_jsonb(pack),'grn',to_jsonb(grn))::text
  FROM pack CROSS JOIN grn;
  COMMIT;`;
 process.stdout.write(sql+'\n');
}else if(mode==='--verify'){
 assert.equal(process.argv.length,4);
 const data=JSON.parse(process.argv[3]);
 assert.deepEqual(Object.keys(data).sort(),Object.keys(expected).sort());
 const found={};
 for(const [group,names] of Object.entries(expected)){
  assert.deepEqual(Object.keys(data[group]).sort(),[...names].sort(),
   'Missing historical source category '+group);
  for(const [name,value] of Object.entries(data[group])){
   assert.ok(Number.isInteger(value)&&value>=0,
    'Invalid production-derived historical count '+name);
   if(value!==0)found[group+'.'+name]=value;
  }
 }
 assert.deepEqual(found,{},'A00_REAL_PRODUCTION_COPY_HISTORICAL_SOURCE_INTEGRITY_HOLD');
 console.log('A1_REAL_COPY_ORIGINAL_PACK_GRN_IMPORT_INTEGRITY_PASS '+JSON.stringify({
  packChecks:expected.pack.length,pharmacyChecks:expected.grn.length,
  originalDataDerived:true,customerValuesPrinted:false,
  productionSqlChanged:false,releaseApproved:false
 }));
}else throw Error('A00_HISTORICAL_COPY_MODE_REQUIRED');
