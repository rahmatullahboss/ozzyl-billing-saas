#!/usr/bin/env node
// Verify one encrypted pilot backup by full restore into a disposable isolated PostgreSQL 18 container.
// Run: node --env-file=.env.pilot scripts/pilot-restore-check.mjs backups/pilot/FILE.pgc.gcm
import {randomBytes,createDecipheriv} from 'node:crypto';
import {readFile,stat} from 'node:fs/promises';
import {spawnSync} from 'node:child_process';

const filename=process.argv[2];
if(!filename||!filename.endsWith('.pgc.gcm'))throw new Error('Provide encrypted .pgc.gcm backup path');
const key=Buffer.from(process.env.BILLING_BACKUP_KEY_B64??process.env.PILOT_BACKUP_KEY_B64??'','base64');
if(key.length!==32)throw new Error('PILOT_BACKUP_KEY_B64 must be a separate 32-byte Base64 key');
if((await stat(filename)).size>256*1024*1024)throw new Error('Pilot restore check limit 256 MiB (use streaming restore for larger files)');
const payload=await readFile(filename);
if(payload.subarray(0,8).toString('ascii')!=='OZZYLB1!'||payload.length<40)throw new Error('Invalid encrypted backup header');
const decryptor=createDecipheriv('aes-256-gcm',key,payload.subarray(8,20));
decryptor.setAuthTag(payload.subarray(payload.length-16));
const sqlDump=Buffer.concat([decryptor.update(payload.subarray(20,payload.length-16)),decryptor.final()]);
if(sqlDump.length<100)throw new Error('Invalid dump length');
const name='ozzyl-billing-check-'+randomBytes(5).toString('hex');
const password=randomBytes(24).toString('hex');
function run(args,input){
  const out=spawnSync('docker',args,{encoding:'buffer',input,timeout:60000,maxBuffer:8*1024*1024});
  if(out.error||out.status!==0)throw new Error('Docker restore check failed: '+String(out.stderr||out.error).slice(0,550));
  return out.stdout?.toString('utf8').trim()??'';
}
let created=false;
try{
  run(['run','-d','--rm','--network','none','--name',name,
    '-e','POSTGRES_DB=ozzyl_billing','-e','POSTGRES_USER=ozzyl_owner',
    '-e','POSTGRES_PASSWORD='+password,'postgres:18']);
  created=true;
  let ready=false;
  for(let attempt=0;attempt<35;attempt++){
    const status=spawnSync('docker',['exec',name,'psql','-U','ozzyl_owner','-d','ozzyl_billing','-tA','-c','SELECT 1'],{timeout:3000,encoding:'utf8'});
    if(status.status===0){ready=true;break;}
    await new Promise(done=>setTimeout(done,300));
  }
  if(!ready)throw new Error('Disposable PostgreSQL did not become ready');
  run(['exec','-i',name,'pg_restore','-U','ozzyl_owner','-d','ozzyl_billing','--no-owner','--no-acl','--exit-on-error'],sqlDump);
  const integrity=run(['exec',name,'psql','-U','ozzyl_owner','-d','ozzyl_billing','-tA','-c',
    "SELECT (SELECT count(*) FROM invoices)::text||' invoices; '||(SELECT count(*) FROM invoice_payments)::text||' payments; '||(SELECT count(*) FROM shops)::text||' shops'"]);
  const expenseTableCount=run(['exec',name,'psql','-U','ozzyl_owner','-d','ozzyl_billing','-tA','-c',
    "SELECT count(*) FROM pg_class WHERE relname IN ('expense_categories','expenses','expense_payments') AND relkind='r'"]);
  if(expenseTableCount!=='0'&&expenseTableCount!=='3')throw new Error('Partial expense schema was restored');
  const handoverTableCount=run(['exec',name,'psql','-U','ozzyl_owner','-d','ozzyl_billing','-tA','-c',
    "SELECT count(*) FROM pg_class WHERE relname IN ('invoice_handovers','invoice_handover_lines') AND relkind='r'"]);
  if(!['0','2'].includes(handoverTableCount))throw new Error('Partial credit/delivery schema was restored');
  if(handoverTableCount==='2'&&expenseTableCount!=='3')throw new Error('Unexpected order schema without base expense schema');
  const expectedRls=(expenseTableCount==='3'?9:6)+(handoverTableCount==='2'?2:0);
  const rls=run(['exec',name,'psql','-U','ozzyl_owner','-d','ozzyl_billing','-tA','-c',
    "SELECT count(*) FILTER(WHERE relrowsecurity AND relforcerowsecurity) FROM pg_class WHERE relname IN ('invoices','invoice_lines','invoice_payments','idempotency_keys','audit_events','catalog_products','expense_categories','expenses','expense_payments','invoice_handovers','invoice_handover_lines')"]);
  if(rls!==String(expectedRls))throw new Error('Financial forced RLS policies not preserved');
  let expenseIntegrity='legacy pre-expense schema';
  if(expenseTableCount==='3'){
    expenseIntegrity=run(['exec',name,'psql','-U','ozzyl_owner','-d','ozzyl_billing','-tA','-c',
      "SELECT count(*)::text||' expenses; '||coalesce(sum(paid_minor),0)::text||' paid poisha' FROM expenses"]);
    const balanced=run(['exec',name,'psql','-U','ozzyl_owner','-d','ozzyl_billing','-tA','-c',
      "SELECT NOT EXISTS(SELECT 1 FROM expenses e WHERE e.paid_minor<>(SELECT coalesce(sum(p.amount_minor),0) FROM expense_payments p WHERE p.shop_id=e.shop_id AND p.expense_id=e.id))"]);
    if(balanced!=='t')throw new Error('Restored expense and payment balances disagree');
  }
  let orderIntegrity='legacy pre-order schema';
  if(handoverTableCount==='2'){
    const integrityChecks=run(['exec',name,'psql','-U','ozzyl_owner','-d','ozzyl_billing','-tA','-c',
      "SELECT NOT EXISTS(SELECT 1 FROM catalog_products WHERE reserved_pieces<0 OR reserved_pieces>stock_on_hand) AND NOT EXISTS(SELECT 1 FROM invoices i WHERE i.tracked_order AND i.paid_minor<>(SELECT coalesce(sum(p.amount_minor),0) FROM invoice_payments p WHERE p.shop_id=i.shop_id AND p.invoice_id=i.id)) AND NOT EXISTS(SELECT 1 FROM invoice_lines l JOIN invoices i ON i.shop_id=l.shop_id AND i.id=l.invoice_id WHERE i.tracked_order AND l.delivered_quantity<>(SELECT coalesce(sum(h.quantity),0) FROM invoice_handover_lines h WHERE h.shop_id=l.shop_id AND h.invoice_line_id=l.id))"]);
    if(integrityChecks!=='t')throw new Error('Restored order payment / stock reservation / handover balances disagree');
    orderIntegrity=run(['exec',name,'psql','-U','ozzyl_owner','-d','ozzyl_billing','-tA','-c',
      "SELECT (SELECT count(*) FROM invoices WHERE tracked_order)::text||' tracked orders; '||(SELECT count(*) FROM invoice_handovers)::text||' handovers; '||(SELECT coalesce(sum(reserved_pieces),0) FROM catalog_products)::text||' reserved pieces'"]);
  }
  console.log('RESTORE PASS in fresh network-isolated PostgreSQL 18:',integrity,'RLS '+expectedRls+'/'+expectedRls,expenseIntegrity,orderIntegrity);
}finally{
  if(created){
    const stop=spawnSync('docker',['rm','-f',name],{encoding:'utf8',timeout:15000});
    if(stop.status!==0)console.error('Could not remove isolated restore container; inspect manually:',name);
  }
}
