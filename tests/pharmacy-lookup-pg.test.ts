import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID,createHash} from 'node:crypto';
import {mkdtemp,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';
import pg from 'pg';
import {makeSyntheticHmsRightsReview} from './helpers/hms-rights-fixture.mjs';

test('Pharmacy HMS master: import dry-run/apply/replay, readonly lookup, tenant auth and no dispense',
  {timeout:60_000},async t=>{
    const {config}=await import('../src/config.js');
    const appUrl=new URL(config.databaseUrl),ownerUrl=new URL(config.ownerUrl);
    if(config.production||process.env.OZZYL_INTEGRATION_QA!=='1'||
      !/^ozzyl_r08_qa_[0-9a-f]{16}$/.test(appUrl.pathname.slice(1))||
      appUrl.hostname!=='127.0.0.1'||ownerUrl.hostname!=='127.0.0.1'||
      appUrl.port!=='55492'||ownerUrl.port!=='55492'){
      t.skip('Requires isolated disposable local PostgreSQL QA, never production');return;
    }
    const {buildApp}=await import('../src/app.js');
    const {pool}=await import('../src/db.js');
    const admin=new pg.Client({connectionString:config.ownerUrl});
    await admin.connect();
    const app=await buildApp();
    const temporary=await mkdtemp(join(tmpdir(),'ozzyl-hms-master-'));
    t.after(async()=>{
      await app.close();await pool.end();await admin.end();await rm(temporary,{recursive:true,force:true});
    });
    const tag=randomUUID().slice(0,12);
    async function setupShop(label:string){
      const sid=randomUUID(),user=randomUUID(),token=randomUUID()+randomUUID();
      await admin.query(
        "INSERT INTO users(id,email,display_name,password_hash,email_verified_at) VALUES($1,$2,$3,'!QA_ONLY!',now())",
        [user,'pharmacy-'+label+'-'+tag+'@example.invalid',label]);
      await admin.query(
        "INSERT INTO shops(id,slug,name,owner_user_id,active_until) VALUES($1,$2,$3,$4,now()+interval '7 days')",
        [sid,'pharmacy-'+label+'-'+tag,label,user]);
      await admin.query(
        "INSERT INTO memberships(shop_id,user_id,role,active) VALUES($1,$2,'OWNER',true)",[sid,user]);
      await admin.query(
        "INSERT INTO sessions(token_hash,user_id,expires_at) VALUES($1,$2,now()+interval '1 day')",
        [createHash('sha256').update(token).digest('hex'),user]);
      return {sid,cookie:'ozzyl_session='+token};
    }
    const a=await setupShop('one'),b=await setupShop('two');
    function lookup(shopId:string,cookie:string,q:string){
      return app.inject({method:'GET',
        url:'/api/shops/'+shopId+'/pharmacy/medicines?q='+encodeURIComponent(q),
        headers:{cookie,'x-ozzyl-client':'1'}});
    }
    const installed=await lookup(a.sid,a.cookie,'Ace');
    assert.equal(installed.statusCode,200,installed.body);
    assert.equal(installed.json().saleAllowed,false);
    assert.equal((await admin.query("SELECT count(*)::int n FROM schema_migrations WHERE filename='311_pharmacy_reference_price_publication.sql'")).rows[0].n,1);
    const privileges=await admin.query(`
      SELECT has_table_privilege('ozzyl_app','medicine_reference_catalog','SELECT') AS can_read,
        has_table_privilege('ozzyl_app','medicine_reference_catalog','INSERT') AS can_insert,
        has_table_privilege('ozzyl_app','medicine_reference_catalog','UPDATE') AS can_update,
        has_table_privilege('ozzyl_app','medicine_reference_catalog','DELETE') AS can_delete`);
    assert.deepEqual(privileges.rows[0],{
      can_read:true,can_insert:false,can_update:false,can_delete:false
    });
    const original=[
      {id:'HMS-QA-0001',brand_name:'Acemo QA',form:'Tablet',
        strength:'500 mg',price:'4.50',pack_size:'10 tablets',
        generic_name:'Paracetamol QA',company_name:'Example Pharma'},
      {id:'HMS-QA-0002',brand_name:'Betasol QA',form:'Capsule',
        strength:'250 mg',price:'8.25',pack_size:'6 capsules',
        generic_name:'Beta Generic QA',company_name:'Example Pharma'}
    ];
    const exportFile=join(temporary,'hms-reference.ndjson');
    await writeFile(exportFile,original.map(row=>JSON.stringify(row)).join('\n')+'\n');
    function importer(file:string,flags:string[],env:Record<string,string>={}){
      return spawnSync(process.execPath,['scripts/import-hms-medicines.mjs',file,...flags],{
        cwd:process.cwd(),encoding:'utf8',timeout:20000,
        env:{...process.env,DATABASE_OWNER_URL:config.ownerUrl,...env}
      });
    }
    const preview=importer(exportFile,['--dry-run']);
    assert.equal(preview.status,0,preview.stderr);
    const dry=JSON.parse(preview.stdout.trim()) as {
      exportRows:number;uniqueApprovedRows:number;rejectedRows:number;exportSha256:string
    };
    assert.equal(dry.exportRows,2);
    assert.equal(dry.uniqueApprovedRows,2);
    assert.equal(dry.rejectedRows,0);
    const rights=makeSyntheticHmsRightsReview(dry.exportSha256,2);
    const reviewFile=join(temporary,'signed-review.json');
    await writeFile(reviewFile,JSON.stringify(rights.manifest),{mode:0o600});
    const rowFile=join(temporary,'row-provenance.json');
    await writeFile(rowFile,JSON.stringify(rights.signRowProvenance(original)),{mode:0o600});
    const trustFile=join(temporary,'rights-reviewer-trust.json');
    await writeFile(trustFile,JSON.stringify(rights.trustRegistry.manifest),{mode:0o600});
    const applyFlags=['--apply','--expect-source-rows=2','--approved-export-sha256='+dry.exportSha256,
      '--signed-rights-manifest='+reviewFile,'--signed-row-provenance='+rowFile,
      '--signed-reviewer-registry='+trustFile];
    const signedEnv={OZZYL_HMS_MEDICINE_IMPORT_APPROVED:'yes',
      OZZYL_HMS_REVIEWER_TRUST_ROOT_SPKI_B64:rights.trustRegistry.rootSpkiBase64,
      OZZYL_HMS_REVIEWER_TRUST_SHA256:rights.trustRegistry.sha256};
    const apply=importer(exportFile,applyFlags,signedEnv);
    assert.equal(apply.status,0,apply.stderr);
    const again=importer(exportFile,applyFlags,signedEnv);
    assert.equal(again.status,0,again.stderr);
    const matched=await lookup(a.sid,a.cookie,'Ace');
    assert.equal(matched.statusCode,200,matched.body);
    assert.equal(matched.json().medicines.length,1);
    assert.equal(matched.json().medicines[0].brandName,'Acemo QA');
    assert.equal(matched.json().medicines[0].mrpMinor,'450');
    assert.equal(matched.json().medicines[0].sourceVerified,false);
    assert.equal(matched.json().saleAllowed,false);
    assert.deepEqual(matched.json().externalCandidates,[]);
    const generic=await lookup(a.sid,a.cookie,'Beta Generic');
    assert.equal(generic.statusCode,200,generic.body);
    assert.equal(generic.json().medicines[0].brandName,'Betasol QA');
    const injectedWildCard=await lookup(a.sid,a.cookie,'%');
    assert.equal(injectedWildCard.statusCode,422);
    const escaped=await lookup(a.sid,a.cookie,'A%');
    assert.equal(escaped.statusCode,200,escaped.body);
    assert.equal(escaped.json().medicines.length,0);
    const foreign=await lookup(a.sid,b.cookie,'Ace');
    assert.equal(foreign.statusCode,403);
    const secondShop=await lookup(b.sid,b.cookie,'Ace');
    assert.equal(secondShop.statusCode,200,'Global NON-PHI medicine master is reusable across shops');
    assert.equal(secondShop.json().saleAllowed,false);
    const unauth=await lookup(a.sid,'ozzyl_session=invalid','Ace');
    assert.equal(unauth.statusCode,403);
    const changed=[{...original[0],price:'12.00'},original[1]];
    const drift=join(temporary,'changed-reference.ndjson');
    await writeFile(drift,changed.map(row=>JSON.stringify(row)).join('\n')+'\n');
    const driftPreview=importer(drift,['--dry-run']);
    assert.equal(driftPreview.status,0,driftPreview.stderr);
    const digest=JSON.parse(driftPreview.stdout.trim()).exportSha256 as string;
    const changedRights=makeSyntheticHmsRightsReview(digest,2);
    const changedReviewFile=join(temporary,'changed-signed-review.json');
    await writeFile(changedReviewFile,JSON.stringify(changedRights.manifest),{mode:0o600});
    const changedRowFile=join(temporary,'changed-row-provenance.json');
    await writeFile(changedRowFile,JSON.stringify(changedRights.signRowProvenance(changed)),{mode:0o600});
    const changedTrustFile=join(temporary,'changed-reviewer-trust.json');
    await writeFile(changedTrustFile,JSON.stringify(changedRights.trustRegistry.manifest),{mode:0o600});
    const blocked=importer(drift,[
      '--apply','--expect-source-rows=2','--approved-export-sha256='+digest,
      '--signed-rights-manifest='+changedReviewFile,'--signed-row-provenance='+changedRowFile,
       '--signed-reviewer-registry='+changedTrustFile
    ],{OZZYL_HMS_MEDICINE_IMPORT_APPROVED:'yes',
      OZZYL_HMS_REVIEWER_TRUST_ROOT_SPKI_B64:changedRights.trustRegistry.rootSpkiBase64,
       OZZYL_HMS_REVIEWER_TRUST_SHA256:changedRights.trustRegistry.sha256});
    assert.notEqual(blocked.status,0,'Changed HMS master may not overwrite verified catalog rows');
    const unchanged=await admin.query(
      "SELECT mrp_minor::text AS minor FROM medicine_reference_catalog WHERE source='HMS' AND source_key=$1",
      ['HMS-QA-0001']);
    assert.equal(unchanged.rows[0].minor,'450');
    assert.equal((await admin.query("SELECT count(*)::int AS count FROM medicine_reference_catalog")).rows[0].count,2);
  });
