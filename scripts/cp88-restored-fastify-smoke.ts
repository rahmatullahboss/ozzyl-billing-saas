/** CP88 read-only HTTP checks against an owned, disposable, production-derived PostgreSQL copy. */
import assert from 'node:assert/strict';
import {randomBytes,createHash,randomUUID} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import pg from 'pg';

assert.equal(process.env.NODE_ENV,'test');
const review232=process.env.CP88_REVIEW_232_QA==='YES';
const review234=process.env.CP88_REVIEW_234_QA==='YES';
assert.notEqual(review232,review234,'Choose exactly one CP88 review mode');
const reviewCount=review234?234:232;
assert.equal(process.env.CP88_R2_QA_READONLY,'YES');
assert.ok(!process.env.CI&&!process.env.CODESPACES&&!process.env.GITHUB_ACTIONS);
const name=process.env.CP88_DISPOSABLE_CONTAINER??'';
assert.match(name,/^ozzyl-prodcopy-preflight-[a-f0-9]{12}$/);
const appUrl=new URL(process.env.DATABASE_URL??'');
const ownerUrl=new URL(process.env.DATABASE_OWNER_URL??'');
assert.equal(appUrl.hostname,'127.0.0.1');
assert.equal(ownerUrl.hostname,'127.0.0.1');
assert.equal(appUrl.username,'ozzyl_app');
assert.equal(ownerUrl.username,'ozzyl_owner');
assert.equal(appUrl.pathname,'/ozzyl_billing');
assert.equal(ownerUrl.pathname,appUrl.pathname);
assert.equal(appUrl.port,ownerUrl.port);
assert.ok(appUrl.port&&appUrl.password&&ownerUrl.password);
const info=JSON.parse(execFileSync('docker',['inspect',name],{encoding:'utf8'}))[0];
assert.equal(info.Config.Labels['ozzyl.qa'],'cp88-owned-restore');
assert.deepEqual(info.NetworkSettings.Ports['5432/tcp'],[{HostIp:'127.0.0.1',HostPort:appUrl.port}]);
assert.equal(process.env.OZZYL_MEDIA_STORAGE,'local');
assert.match(process.env.OZZYL_MEDIA_DIR??'',/^\/tmp\/ozzyl-cp88-join-[^/]+\/verified-restored-media$/);
const admin=new pg.Client({connectionString:ownerUrl.toString()});
const digest=(x:string|Buffer)=>createHash('sha256').update(x).digest('hex');
let app:Awaited<ReturnType<typeof import('../src/app.js')['buildApp']>>|undefined;
let pool:typeof import('../src/db.js')['pool']|undefined;
try{
 await admin.connect();
 const proof=(await admin.query("SELECT current_database() AS db,current_setting('server_version_num')::int AS version,(SELECT count(*)::int FROM schema_migrations) AS ledger")).rows[0];
 assert.deepEqual([proof.db,Math.floor(proof.version/10000),proof.ledger],['ozzyl_billing',18,reviewCount]);
 const original=(await admin.query(`SELECT i.id,i.shop_id,i.total_minor::text,i.paid_minor::text,m.user_id
  FROM invoices i JOIN memberships m ON m.shop_id=i.shop_id AND m.role='OWNER' AND m.active AND m.invite_revoked_at IS NULL
  JOIN users u ON u.id=m.user_id AND u.email_verified_at IS NOT NULL ORDER BY i.id LIMIT 1`)).rows[0];
 assert.ok(original,'No authentic original invoice with verified active owner');
 const tokens=new Map<string,string>();
 async function headers(user:string){
  let token=tokens.get(user);
  if(!token){token=randomBytes(32).toString('base64url');
   await admin.query("INSERT INTO sessions(token_hash,user_id,expires_at) VALUES($1,$2,now()+interval '10 minutes')",[digest(token),user]);tokens.set(user,token);}
  return {cookie:'ozzyl_session='+token,'x-ozzyl-client':'1'};
 }
 ({pool}=await import('../src/db.js'));
 app=await (await import('../src/app.js')).buildApp();
 const receiptUrl='/api/shops/'+original.shop_id+'/bills/'+original.id+'/receipt';
 const ownerHeaders=await headers(original.user_id);
 const receipt=await app.inject({method:'GET',url:receiptUrl,headers:ownerHeaders});
 assert.equal(receipt.statusCode,200,'Restored authenticated receipt failed');
 assert.equal(receipt.headers['cache-control'],'private, no-store');
 const bill=receipt.json();
 assert.equal(bill.id,original.id);
 assert.equal(String(bill.totalMinor),original.total_minor);
 assert.equal(String(bill.paidMinor),original.paid_minor);
 assert.equal((await app.inject({method:'GET',url:receiptUrl})).statusCode,401);
 const foreignShop=randomUUID();
 assert.equal((await app.inject({method:'GET',url:'/api/shops/'+foreignShop+'/bills/'+original.id+'/receipt',headers:ownerHeaders})).statusCode,403);
 const media=(await admin.query(`SELECT p.shop_id,p.product_id,p.content_sha256,p.byte_size,
  (SELECT m.user_id FROM memberships m JOIN users u ON u.id=m.user_id AND u.email_verified_at IS NOT NULL
  WHERE m.shop_id=p.shop_id AND m.role='OWNER' AND m.active AND m.invite_revoked_at IS NULL ORDER BY m.user_id LIMIT 1) AS user_id
  FROM product_media p ORDER BY p.object_key`)).rows;
 assert.ok(media.length>0,'No original restored private-media references');
 for(const row of media){
  assert.ok(row.user_id,'No authenticated owner for original restored media');
  const url='/api/shops/'+row.shop_id+'/products/'+row.product_id+'/image';
  const image=await app.inject({method:'GET',url,headers:await headers(row.user_id)});
  assert.equal(image.statusCode,200,'Original restored media reference failed');
  assert.equal(image.headers['cache-control'],'private, no-store');
  assert.equal(image.headers['content-type'],'image/webp');
  assert.equal(image.rawPayload.length,Number(row.byte_size));
  assert.equal(digest(image.rawPayload),row.content_sha256);
  assert.equal((await app.inject({method:'GET',url})).statusCode,401);
 }
 console.log(JSON.stringify({status:'CP88_AUTHENTICATED_RESTORED_FASTIFY_PASS',originalReceiptReadback:true,privateMediaReferencesResolved:media.length,productionDatabaseMutated:false}));
}finally{
 await app?.close();
 await pool?.end();
 await admin.end();
}
