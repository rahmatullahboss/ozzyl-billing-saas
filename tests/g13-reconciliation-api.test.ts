import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import pg from 'pg';

test('G13 PG18 API: owner/two-shop RLS, manual import, exact match/reversal, forged event, dates and no ledger writes',{
  // The G13 074 candidate is deliberately UNREGISTERED in canonical migrations.
  // Execute this API suite only when a dedicated disposable fixture has also
  // installed that schema and explicitly enabled the default-OFF G13 routes.
  skip:process.env.OZZYL_INTEGRATION_QA!=='1'||process.env.OZZYL_G13_EVIDENCE_ENABLED!=='1'
},async()=>{
  const {config}=await import('../src/config.js');
  assert.equal(config.production,false);
  const ownerURL=new URL(config.ownerUrl),appURL=new URL(config.databaseUrl);
  for(const url of [ownerURL,appURL]){
    assert.equal(url.hostname,'127.0.0.1');
    assert.equal(url.port,'55492');
    assert.match(url.pathname,/^\/ozzyl_r08_qa_[a-f0-9]{16}$/);
  }
  const {buildApp}=await import('../src/app.js');
  const {cookieName,sessionTokenHash}=await import('../src/auth.js');
  const app=await buildApp();await app.ready();
  const ownerDB=new pg.Client({connectionString:config.ownerUrl});
  const runtimeDB=new pg.Client({connectionString:config.databaseUrl});
  await ownerDB.connect();await runtimeDB.connect();
  const tag=randomUUID().replaceAll('-','').slice(0,12);
  let inTx=false;
  try{
    assert.match((await ownerDB.query('SHOW server_version')).rows[0].server_version,/^18\./);
    async function person(label:string){
      const id=randomUUID(),token=randomUUID()+randomUUID();
      await ownerDB.query(`INSERT INTO users(id,email,display_name,password_hash,email_verified_at)
        VALUES($1,$2,$3,'TEST',now())`,[id,'g13-'+tag+'-'+label+'@example.invalid',label]);
      await ownerDB.query(`INSERT INTO sessions(token_hash,user_id,expires_at)
        VALUES($1,$2,now()+interval '2 hours')`,[sessionTokenHash(token),id]);
      return {id,cookie:cookieName+'='+token};
    }
    async function shop(label:string,ownerId:string){
      const id=randomUUID();
      await ownerDB.query(`INSERT INTO shops(id,slug,name,owner_user_id,active_until)
        VALUES($1,$2,$3,$4,now()+interval '30 days')`,
        [id,'g13-'+tag+'-'+label,label,ownerId]);
      await ownerDB.query(`INSERT INTO memberships(shop_id,user_id,role,active)
        VALUES($1,$2,'OWNER',true)`,[id,ownerId]);
      return id;
    }
    const owner=await person('owner'),other=await person('foreign'),cashier=await person('cashier');
    const a=await shop('alpha',owner.id),b=await shop('beta',other.id);
    await ownerDB.query(`INSERT INTO memberships(shop_id,user_id,role,active)
      VALUES($1,$2,'CASHIER',true)`,[a,cashier.id]);
    const send=(who:{cookie:string},shopId:string,method:'GET'|'POST',route:string,
      payload?:unknown,key?:string)=>app.inject({method,url:'/api/shops/'+shopId+'/reconciliation'+route,
      headers:{cookie:who.cookie,'x-ozzyl-client':'1',...(key?{'idempotency-key':key}:{})},
      ...(payload===undefined?{}:{payload:payload as object})});
    const invoice=await ownerDB.query(`INSERT INTO invoices(
      shop_id,invoice_no,cashier_user_id,total_minor,paid_minor)
      VALUES($1,1,$2,10001,10001) RETURNING id`,[a,owner.id]);
    const invoiceB=await ownerDB.query(`INSERT INTO invoices(
      shop_id,invoice_no,cashier_user_id,total_minor,paid_minor)
      VALUES($1,1,$2,10001,10001) RETURNING id`,[b,other.id]);
    const ref='BANK-REF-'+tag;
    const p=await ownerDB.query(`INSERT INTO invoice_payments(
      shop_id,invoice_id,method,amount_minor,reference,received_on,received_at)
      VALUES($1,$2,'MANUAL_BANK',10001,$3,'2026-11-10','2026-11-10T06:00:00Z')
      RETURNING id`,[a,invoice.rows[0].id,ref]);
    const bp=await ownerDB.query(`INSERT INTO invoice_payments(
      shop_id,invoice_id,method,amount_minor,reference,received_on)
      VALUES($1,$2,'MANUAL_BANK',10001,$3,'2026-11-10')
      RETURNING id`,[b,invoiceB.rows[0].id,ref]);
    const refundRef='BANK-REFUND-'+tag;
    const refund=await ownerDB.query(`INSERT INTO refund_records(shop_id,invoice_id,
      actor_user_id,original_cashier_user_id,amount_minor,method,reason,reference,recorded_at)
      VALUES($1,$2,$3,$3,2501,'MANUAL_BANK','QA recorded refund',$4,
        '2026-11-10T23:30:00Z') RETURNING id`,[a,invoice.rows[0].id,owner.id,refundRef]);
    const before=await ownerDB.query(`SELECT
      (SELECT COUNT(*)::int FROM invoice_payments WHERE shop_id=$1) AS payments,
      (SELECT SUM(amount_minor)::text FROM invoice_payments WHERE shop_id=$1) AS paid,
      (SELECT COUNT(*)::int FROM refund_records WHERE shop_id=$1) AS refunds,
      (SELECT COUNT(*)::int FROM cash_drawer_events WHERE shop_id=$1) AS drawer`,[a]);
    const lines=[
      {reference:ref,direction:'IN',entryKind:'POSTED',reversesReference:null,amountMinor:'10001',settledOn:'2026-11-11'},
      {reference:refundRef,direction:'OUT',entryKind:'POSTED',reversesReference:null,amountMinor:'2501',settledOn:'2026-11-12'},
      {reference:'REV-'+tag,direction:'IN',entryKind:'REVERSAL',
        reversesReference:'ORIGINAL-'+tag,amountMinor:'1500',settledOn:'2026-11-13'}
    ];
    const body={providerCode:'QA_BANK',rail:'BANK',accountLabel:'QA Merchant Account',
      periodStart:'2026-11-01',periodEnd:'2026-11-30',lines};
    assert.equal((await app.inject({method:'GET',url:'/api/shops/'+a+'/reconciliation/statements'})).statusCode,401);
    assert.equal((await send(cashier,a,'GET','/statements')).statusCode,403);
    assert.equal((await send(cashier,a,'GET','/exceptions')).statusCode,403);
    assert.equal((await send(other,a,'GET','/statements')).statusCode,403);
    assert.equal((await send(other,a,'GET','/exceptions')).statusCode,403);
    assert.equal((await send(owner,b,'GET','/statements')).statusCode,403);
    assert.equal((await send(owner,a,'POST','/statements',body)).statusCode,422);
    const key=randomUUID();
    const pair=await Promise.all([send(owner,a,'POST','/statements',body,key),
      send(owner,a,'POST','/statements',body,key)]);
    assert.deepEqual(pair.map(x=>x.statusCode).sort(),[200,201],pair.map(x=>x.body).join('\n'));
    assert.equal(pair[0].json().importId,pair[1].json().importId);
    assert.equal(pair[0].json().providerVerified,false);
    assert.equal(pair[0].json().paymentPosted,false);
    const importId=pair[0].json().importId as string;
    assert.equal((await send(owner,a,'POST','/statements',{...body,accountLabel:'altered'},key)).statusCode,409);
    assert.equal((await send(owner,a,'POST','/statements',body,randomUUID())).statusCode,409);
    assert.equal((await send(other,b,'GET','/statements/'+importId)).statusCode,404);
    assert.equal((await send(cashier,a,'GET','/statements/'+importId)).statusCode,403);
    const detail=await send(owner,a,'GET','/statements/'+importId);
    assert.equal(detail.statusCode,200,detail.body);
    assert.equal(detail.json().lines.length,3);
    const pending=await send(owner,a,'GET','/exceptions?limit=2');
    assert.equal(pending.statusCode,200,pending.body);
    assert.equal(pending.json().exceptions.length,2);
    assert.equal(pending.json().hasMore,true);
    assert.equal(pending.json().providerVerified,false);
    assert.equal(pending.json().settlementConfirmed,false);
    assert.equal(pending.json().scope,'LATEST_50_IMPORTED_STATEMENTS');
    assert.equal(pending.json().exceptions[0].reconciliationStatus,'REPORTED_REVERSAL_LINE');
    assert.equal(pending.json().exceptions[0].amountMinor,'1500');
    assert.equal((await send(owner,a,'GET','/exceptions?limit=0')).statusCode,422);
    assert.equal((await send(owner,a,'GET','/exceptions?limit=51')).statusCode,422);
    assert.equal((await send(owner,a,'GET','/exceptions?offset=501')).statusCode,422);
    assert.equal((await send(owner,a,'GET','/exceptions?unexpected=yes')).statusCode,422);
    const rowA=detail.json().lines[0].id as string,rowRefund=detail.json().lines[1].id as string;
    const rowReverse=detail.json().lines[2].id as string;
    const confirm={statementLineId:rowA,sourceKind:'INVOICE_PAYMENT',sourceId:p.rows[0].id,
      amountMinor:'10001',reviewReason:'Manual statement source reviewed by owner'};
    const preview=await send(owner,a,'POST','/preview',confirm);
    assert.equal(preview.statusCode,200,preview.body);
    assert.equal(preview.json().eligible,true);
    assert.equal(preview.json().crossDate,true);
    assert.equal(preview.json().sourceEventOn,'2026-11-10');
    assert.equal(preview.json().settledOn,'2026-11-11');
    assert.equal(preview.json().providerVerified,false);
    assert.equal((await send(owner,a,'POST','/preview',{...confirm,sourceId:bp.rows[0].id})).statusCode,404);
    assert.equal((await send(owner,a,'POST','/preview',{...confirm,amountMinor:'10000'})).statusCode,409,
      'Owner input must match immutable statement poisha exactly');
    assert.equal((await send(owner,a,'POST','/matches',{...confirm,providerVerified:true},randomUUID())).statusCode,422);
    assert.equal((await send(owner,a,'POST','/matches',{...confirm,signature:'forged'},randomUUID())).statusCode,422);
    assert.equal((await app.inject({method:'POST',url:'/api/shops/'+a+'/reconciliation/webhooks/QA_BANK',
      payload:{event:'payment.settled',signature:'forged'}})).statusCode,403);
    const k2=randomUUID();
    const matchPair=await Promise.all([send(owner,a,'POST','/matches',confirm,k2),
      send(owner,a,'POST','/matches',confirm,k2)]);
    assert.deepEqual(matchPair.map(x=>x.statusCode).sort(),[200,201],matchPair.map(x=>x.body).join('\n'));
    assert.equal(matchPair[0].json().matchId,matchPair[1].json().matchId);
    assert.equal(matchPair[0].json().providerVerified,false);
    assert.equal(matchPair[0].json().crossDate,true);
    const matchedBeforeException=await send(owner,a,'GET','/statements/'+importId);
    assert.equal(matchedBeforeException.json().lines[0].activeManualMatch,true);
    assert.equal(matchedBeforeException.json().lines[0].reconciliationStatus,
      'MANUAL_MATCH_UNVERIFIED');
    // A later operator-uploaded duplicate makes the previous match ambiguous
    // without silently deleting the already-reviewed history.
    const duplicateImport=await send(owner,a,'POST','/statements',{
      ...body,lines:[{reference:ref,direction:'IN',entryKind:'POSTED',
        reversesReference:null,amountMinor:'10001',settledOn:'2026-11-15'}]
    },randomUUID());
    assert.equal(duplicateImport.statusCode,201,duplicateImport.body);
    const duplicateDetail=await send(owner,a,'GET','/statements/'+importId);
    assert.equal(duplicateDetail.json().lines[0].referenceOccurrenceCount,2);
    assert.equal(duplicateDetail.json().lines[0].activeManualMatch,false);
    assert.equal(duplicateDetail.json().lines[0].reconciliationStatus,
      'DUPLICATE_REFERENCE_EXCEPTION');
    const afterDuplicateQueue=await send(owner,a,'GET','/exceptions?limit=50');
    const duplicatedRows=afterDuplicateQueue.json().exceptions.filter(
      (x:{reference:string;reconciliationStatus:string})=>x.reference===ref);
    assert.equal(duplicatedRows.length,2);
    assert.ok(duplicatedRows.every((x:{reconciliationStatus:string})=>
      x.reconciliationStatus==='DUPLICATE_REFERENCE_EXCEPTION'));
    const ambiguousPreview=await send(owner,a,'POST','/preview',confirm);
    assert.equal(ambiguousPreview.json().eligible,false);
    assert.equal(ambiguousPreview.json().reason,'DUPLICATE_REFERENCE');
    // A partial provider amount must remain an unmatched exception; no guess
    // about fees or split deposits and no extra payment can be posted.
    const partialImport=await send(owner,a,'POST','/statements',{
      ...body,accountLabel:'Different payout account',
      lines:[
        {reference:ref,direction:'IN',entryKind:'POSTED',
          reversesReference:null,amountMinor:'8000',settledOn:'2026-11-16'},
        {...lines[0],reference:'FAILED-'+tag,entryKind:'FAILED',
          failureCode:'PROVIDER_TIMEOUT',amountMinor:'900'},
        {...lines[0],reference:'PARTIAL-'+tag,entryKind:'PARTIAL',amountMinor:'700'}
      ]
    },randomUUID());
    assert.equal(partialImport.statusCode,201,partialImport.body);
    const partialDetail=await send(owner,a,'GET',
      '/statements/'+partialImport.json().importId);
    const partialCandidate={...confirm,
      statementLineId:partialDetail.json().lines[0].id,amountMinor:'8000'};
    const partialPreview=await send(owner,a,'POST','/preview',partialCandidate);
    assert.equal(partialPreview.statusCode,200,partialPreview.body);
    assert.equal(partialPreview.json().eligible,false);
    assert.equal(partialPreview.json().reason,'AMOUNT_MISMATCH');
    assert.equal((await send(owner,a,'POST','/matches',
      partialCandidate,randomUUID())).statusCode,409);
    // Reported provider failures/partial settlements are standalone append-only
    // evidence; neither can acquire providerVerified or create a payment.
    const exceptionDetail=partialDetail;
    assert.equal(exceptionDetail.statusCode,200,exceptionDetail.body);
    assert.deepEqual(exceptionDetail.json().lines.map(
      (x:{reconciliationStatus:string})=>x.reconciliationStatus),
      ['UNMATCHED','OPERATOR_REPORTED_FAILURE','OPERATOR_REPORTED_PARTIAL']);
    assert.equal(exceptionDetail.json().lines[1].failureCode,'PROVIDER_TIMEOUT');
    assert.equal(exceptionDetail.json().providerVerified,false);
    const failureCandidate={...confirm,
      statementLineId:exceptionDetail.json().lines[1].id,amountMinor:'900'};
    const partialReportedCandidate={...confirm,
      statementLineId:exceptionDetail.json().lines[2].id,amountMinor:'700'};
    assert.equal((await send(owner,a,'POST','/preview',failureCandidate)).json().reason,
      'REPORTED_FAILURE');
    assert.equal((await send(owner,a,'POST','/preview',partialReportedCandidate)).json().reason,
      'PARTIAL_SETTLEMENT');
    assert.equal((await send(owner,a,'POST','/matches',
      failureCandidate,randomUUID())).statusCode,409);
    assert.equal((await send(owner,a,'POST','/matches',
      partialReportedCandidate,randomUUID())).statusCode,409);
    const queueWithFailures=await send(owner,a,'GET','/exceptions?limit=50');
    assert.ok(queueWithFailures.json().exceptions.some(
      (x:{reconciliationStatus:string})=>x.reconciliationStatus==='OPERATOR_REPORTED_FAILURE'));
    assert.ok(queueWithFailures.json().exceptions.some(
      (x:{reconciliationStatus:string})=>x.reconciliationStatus==='OPERATOR_REPORTED_PARTIAL'));
    // Operator-reported reversal is an exception, never an authenticated
    // provider settlement reversal or a mutation of original financial ledgers.
    const lateReversal=await send(owner,a,'POST','/statements',{
      ...body,lines:[{reference:'REVERSED-'+tag,direction:'OUT',entryKind:'REVERSAL',
        reversesReference:ref,amountMinor:'10001',settledOn:'2026-11-14'}]
    },randomUUID());
    assert.equal(lateReversal.statusCode,201,lateReversal.body);
    const afterProviderReversal=await send(owner,a,'GET','/statements/'+importId);
    assert.equal(afterProviderReversal.json().lines[0].operatorReportedReversal,true);
    assert.equal(afterProviderReversal.json().lines[0].reconciliationStatus,
      'REPORTED_REVERSAL_EXCEPTION');
    assert.equal(afterProviderReversal.json().lines[0].activeManualMatch,false,
      'Operator-reported reversal must surface as a pending exception');
    const reportedQueue=await send(owner,a,'GET','/exceptions?limit=50');
    assert.ok(reportedQueue.json().exceptions.some(
      (x:{reference:string;reconciliationStatus:string})=>
        x.reference===ref&&x.reconciliationStatus==='REPORTED_REVERSAL_EXCEPTION'));
    assert.equal((await send(owner,a,'POST','/matches',{...confirm,amountMinor:'1'},k2)).statusCode,409);
    assert.equal((await send(owner,a,'POST','/matches',confirm,randomUUID())).statusCode,409);
    const refundBody={statementLineId:rowRefund,sourceKind:'REFUND_RECORD',
      sourceId:refund.rows[0].id,amountMinor:'2501',reviewReason:'Manual refund-date statement reconciliation'};
    const refundPreview=await send(owner,a,'POST','/preview',refundBody);
    assert.equal(refundPreview.json().crossDate,true);
    assert.equal(refundPreview.json().sourceEventOn,'2026-11-11');
    const matchedRefund=await send(owner,a,'POST','/matches',refundBody,randomUUID());
    assert.equal(matchedRefund.statusCode,201,matchedRefund.body);
    assert.equal(matchedRefund.json().providerVerified,false);
    assert.equal((await send(owner,a,'POST','/preview',
      {...confirm,statementLineId:rowReverse,amountMinor:'1500'})).json().reason,'REVERSAL');
    assert.equal((await send(owner,a,'POST','/matches',
      {...confirm,statementLineId:rowReverse,amountMinor:'1500'},randomUUID())).statusCode,409);
    // SECURITY: bypassing the HTTP handler does not permit amount or foreign-shop source forgery.
    await assert.rejects(ownerDB.query(`INSERT INTO g13_match_events(shop_id,
      statement_line_id,source_kind,source_id,event_kind,amount_minor,reviewed_by,review_reason)
      VALUES($1,$2,'INVOICE_PAYMENT',$3,'MATCH',10000,$4,'Forged SQL amount')`,
      [a,rowA,p.rows[0].id,owner.id]),/G13|duplicate/i);
    await assert.rejects(ownerDB.query(`INSERT INTO g13_match_events(shop_id,
      statement_line_id,source_kind,source_id,event_kind,amount_minor,reviewed_by,review_reason)
      VALUES($1,$2,'INVOICE_PAYMENT',$3,'MATCH',10001,$4,'Forged foreign source')`,
      [a,rowA,bp.rows[0].id,owner.id]),/G13|duplicate/i);
    await assert.rejects(ownerDB.query(`UPDATE g13_statement_lines SET amount_minor=1
      WHERE shop_id=$1 AND id=$2`,[a,rowA]),/append-only/);
    await assert.rejects(ownerDB.query(`DELETE FROM g13_match_events WHERE shop_id=$1`,[a]),/append-only/);
    const matchId=matchPair[0].json().matchId as string;
    const reverse=await send(owner,a,'POST','/matches/'+matchId+'/reverse',
      {reviewReason:'Statement reference subsequently disputed'},randomUUID());
    assert.equal(reverse.statusCode,201,reverse.body);
    assert.equal(reverse.json().providerVerified,false);
    assert.equal((await send(owner,a,'POST','/matches',confirm,randomUUID())).statusCode,409,
      'Reversal is append-only and cannot silently reissue duplicate source match');
    const final=await send(owner,a,'GET','/statements/'+importId);
    assert.equal(final.json().lines[0].activeManualMatch,false);
    assert.equal(final.json().lines[1].activeManualMatch,true);
    const reversedQueue=await send(owner,a,'GET','/exceptions?limit=50');
    assert.ok(reversedQueue.json().exceptions.every(
      (x:{reference:string;reconciliationStatus:string})=>
        x.reference!==refundRef||x.reconciliationStatus!=='UNMATCHED'),
      'Reviewed refund must no longer appear as unmatched');
    // Direct SQL bypass attempts cannot attribute an import/review to a Cashier
    // or add an out-of-period row to an otherwise accepted statement.
    await assert.rejects(ownerDB.query(`INSERT INTO g13_statement_imports(
      shop_id,provider_code,rail,account_label,statement_sha256,
      period_start,period_end,imported_by)
      VALUES($1,'FAKEBANK','BANK','Cashier forgery',$2,
        '2026-11-01','2026-11-30',$3)`,
      [a,'f'.repeat(64),cashier.id]),/must be active shop owner/);
    await assert.rejects(ownerDB.query(`INSERT INTO g13_statement_lines(
      shop_id,import_id,row_no,provider_reference,direction,entry_kind,
      amount_minor,settled_on)
      VALUES($1,$2,40,'OUTSIDE-WINDOW','IN','POSTED',100,'2026-12-01')`,
      [a,importId]),/outside declared period/);
    await assert.rejects(ownerDB.query(`INSERT INTO g13_match_events(
      shop_id,statement_line_id,source_kind,source_id,event_kind,amount_minor,
      reviewed_by,review_reason)
      VALUES($1,$2,'REFUND_RECORD',$3,'MATCH',2501,$4,
        'Cashier cannot post finance reconciliation')`,
      [a,rowRefund,refund.rows[0].id,cashier.id]),/reviewer must be active shop owner/);
    // Runtime RLS: shop A cannot read or write shop B statement evidence.
    const otherImport=await send(other,b,'POST','/statements',
      {...body,accountLabel:'Foreign statement',providerCode:'FOREIGN_BANK'},randomUUID());
    assert.equal(otherImport.statusCode,201,otherImport.body);
    await runtimeDB.query('BEGIN');inTx=true;
    await runtimeDB.query("SELECT set_config('app.shop_id',$1,true)",[a]);
    const visible=await runtimeDB.query('SELECT id FROM g13_statement_imports');
    assert.deepEqual(new Set(visible.rows.map(x=>x.id)),
      new Set([importId,duplicateImport.json().importId,
        partialImport.json().importId,lateReversal.json().importId]));
    await assert.rejects(runtimeDB.query(`INSERT INTO g13_statement_imports(
      shop_id,provider_code,rail,account_label,statement_sha256,period_start,period_end,imported_by)
      VALUES($1,'OTHER','BANK','Forged Account',$2,'2026-11-01','2026-11-30',$3)`,
      [b,'a'.repeat(64),other.id]),/row-level security/i);
    await runtimeDB.query('ROLLBACK');inTx=false;
    const after=await ownerDB.query(`SELECT
      (SELECT COUNT(*)::int FROM invoice_payments WHERE shop_id=$1) AS payments,
      (SELECT SUM(amount_minor)::text FROM invoice_payments WHERE shop_id=$1) AS paid,
      (SELECT COUNT(*)::int FROM refund_records WHERE shop_id=$1) AS refunds,
      (SELECT COUNT(*)::int FROM cash_drawer_events WHERE shop_id=$1) AS drawer`,[a]);
    assert.deepEqual(after.rows[0],before.rows[0],'G13 import and match must not post cash or edit original ledgers');
    // CONCURRENCY: a second, uncommitted direct-SQL import must block the
    // Fastify manual-match trigger until the competing duplicate is committed.
    // After commit, the proposed match fails rather than creating stale proof.
    const racingRef='RACE-'+tag;
    const racingInvoice=await ownerDB.query(`INSERT INTO invoices(
      shop_id,invoice_no,cashier_user_id,total_minor,paid_minor)
      VALUES($1,2,$2,7001,7001) RETURNING id`,[a,owner.id]);
    const racingPayment=await ownerDB.query(`INSERT INTO invoice_payments(
      shop_id,invoice_id,method,amount_minor,reference,received_on)
      VALUES($1,$2,'MANUAL_BANK',7001,$3,'2026-11-13') RETURNING id`,
      [a,racingInvoice.rows[0].id,racingRef]);
    const raceBody={...body,lines:[{reference:racingRef,direction:'IN',entryKind:'POSTED',
      reversesReference:null,amountMinor:'7001',settledOn:'2026-11-17'}]};
    const firstRaceImport=await send(owner,a,'POST','/statements',raceBody,randomUUID());
    assert.equal(firstRaceImport.statusCode,201,firstRaceImport.body);
    const firstRaceDetail=await send(owner,a,'GET',
      '/statements/'+firstRaceImport.json().importId);
    const originalRaceLine=firstRaceDetail.json().lines[0].id as string;
    let raceTx=false;
    try{
      await ownerDB.query('BEGIN');raceTx=true;
      const racingImport=await ownerDB.query(`INSERT INTO g13_statement_imports(
        shop_id,provider_code,rail,account_label,statement_sha256,
        period_start,period_end,imported_by)
        VALUES($1,$2,$3,$4,$5,'2026-11-01','2026-11-30',$6)
        RETURNING id`,[a,body.providerCode,body.rail,body.accountLabel,
        'b'.repeat(64),owner.id]);
      await ownerDB.query(`INSERT INTO g13_statement_lines(
        shop_id,import_id,row_no,provider_reference,direction,entry_kind,
        amount_minor,settled_on)
        VALUES($1,$2,1,$3,'IN','POSTED',7001,'2026-11-18')`,
        [a,racingImport.rows[0].id,racingRef]);
      const racingMatch=send(owner,a,'POST','/matches',{
        statementLineId:originalRaceLine,sourceKind:'INVOICE_PAYMENT',
        sourceId:racingPayment.rows[0].id,amountMinor:'7001',
        reviewReason:'Concurrent uncommitted import must invalidate match'
      },randomUUID());
      let waitingForAccountLock=false;
      for(let attempt=0;attempt<80;attempt++){
        const locks=await runtimeDB.query(`SELECT count(*)::int AS n FROM pg_locks
          WHERE locktype='advisory' AND granted=false
            AND database=(SELECT oid FROM pg_database WHERE datname=current_database())`);
        if(locks.rows[0].n>0){waitingForAccountLock=true;break;}
        await new Promise(resolve=>setTimeout(resolve,50));
      }
      await ownerDB.query('COMMIT');raceTx=false;
      const raceResponse=await racingMatch;
      assert.equal(waitingForAccountLock,true,
        'Manual matching must wait on the competing account advisory lock');
      assert.equal(raceResponse.statusCode,409,raceResponse.body);
      assert.equal((await ownerDB.query(`SELECT count(*)::int AS n FROM g13_match_events
        WHERE shop_id=$1 AND statement_line_id=$2`,[a,originalRaceLine])).rows[0].n,0);
      assert.equal((await send(owner,a,'GET',
        '/statements/'+firstRaceImport.json().importId)).json().lines[0]
        .reconciliationStatus,'DUPLICATE_REFERENCE_EXCEPTION');
    }finally{
      if(raceTx)await ownerDB.query('ROLLBACK').catch(()=>undefined);
    }

    // Provider event evidence is unique, immutable, tenant-scoped under PG18.
    // The app role cannot INSERT and test callbacks never post money.
    const sampleId='G13-QA-EVENT-'+tag;
    const eventSQL=`INSERT INTO g13_provider_event_evidence
      (shop_id,provider_code,merchant_account_key,provider_event_id,provider_reference,
       transaction_kind,provider_status,gross_minor,fee_minor,occurred_at,event_sha256,
       approved_contract_id)
      VALUES($1,'QA_MOCK','TEST_ONLY',$2,'QA-REFERENCE',
       'PAYMENT','SUCCEEDED',10001,51,now(),repeat('a',64),'QA_TEST_CONTRACT') RETURNING id`;
    const concurrentIssuer1=new pg.Client({connectionString:config.ownerUrl});
    const concurrentIssuer2=new pg.Client({connectionString:config.ownerUrl});
    await concurrentIssuer1.connect();await concurrentIssuer2.connect();
    try{
      const concurrent=await Promise.allSettled([
        concurrentIssuer1.query(eventSQL,[a,sampleId]),
        concurrentIssuer2.query(eventSQL,[a,sampleId])
      ]);
      assert.equal(concurrent.filter(x=>x.status==='fulfilled').length,1);
      assert.equal(concurrent.filter(x=>x.status==='rejected'&&
        (x.reason as {code?:string})?.code==='23505').length,1);
    }finally{
      await concurrentIssuer1.end();await concurrentIssuer2.end();
    }
    const immutableEvent=await ownerDB.query(
      `SELECT id FROM g13_provider_event_evidence WHERE shop_id=$1 AND provider_event_id=$2`,
      [a,sampleId]);
    assert.equal(immutableEvent.rowCount,1);
    await assert.rejects(ownerDB.query(
      `UPDATE g13_provider_event_evidence SET provider_status='REVERSED' WHERE shop_id=$1 AND id=$2`,
      [a,immutableEvent.rows[0].id]),{code:'23514'});
    await runtimeDB.query('BEGIN');inTx=true;
    await runtimeDB.query("SELECT set_config('app.shop_id',$1,true)",[b]);
    assert.equal((await runtimeDB.query(
      'SELECT COUNT(*)::int AS n FROM g13_provider_event_evidence')).rows[0].n,0);
    await runtimeDB.query('ROLLBACK');inTx=false;
    const permissions=await ownerDB.query(`SELECT
      has_table_privilege('ozzyl_app','g13_statement_imports','DELETE') AS del_imports,
      has_table_privilege('ozzyl_app','g13_match_events','UPDATE') AS upd_events,
       has_table_privilege('ozzyl_app','g13_provider_event_evidence','INSERT') AS issuer_insert`);
    assert.equal(permissions.rows[0].del_imports,false);
    assert.equal(permissions.rows[0].upd_events,false);
    assert.equal(permissions.rows[0].issuer_insert,false);
    const force=await ownerDB.query(`SELECT relname,relforcerowsecurity FROM pg_class
      WHERE relname LIKE 'g13_%' AND relkind='r'`);
    assert.equal(force.rowCount,4);
    assert.ok(force.rows.every(x=>x.relforcerowsecurity));
  }finally{
    if(inTx)await runtimeDB.query('ROLLBACK').catch(()=>undefined);
    await runtimeDB.end().catch(()=>undefined);
    await ownerDB.end().catch(()=>undefined);
    await app.close().catch(()=>undefined);
  }
});
