import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomBytes,randomUUID,createHash} from 'node:crypto';
import {mkdtemp,rm,stat} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {readFile} from 'node:fs/promises';
import Fastify from 'fastify';
import cookie from '@fastify/cookie';
import pg from 'pg';
import {
  checkImageEnvelope, MediaError, MEDIA_MAX_UPLOAD_BYTES
} from '../src/retail/media-schema.js';
import {
  createLocalMediaStore,normalizeImage
} from '../src/retail/media-store.js';

const tinyPng=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y9dHvwAAAAASUVORK5CYII=','base64');

test('rejects unsupported MIME, spoofed content, empty and oversized images',()=>{
  assert.throws(()=>checkImageEnvelope(tinyPng,'image/svg+xml'),(e:unknown)=>e instanceof MediaError && e.statusCode===415);
  assert.throws(()=>checkImageEnvelope(Buffer.from('<svg/>'),'image/png'),(e:unknown)=>e instanceof MediaError && e.code==='IMAGE_CONTENT_MISMATCH');
  assert.throws(()=>checkImageEnvelope(Buffer.alloc(MEDIA_MAX_UPLOAD_BYTES+1),'image/png'),(e:unknown)=>e instanceof MediaError && e.statusCode===413);
  assert.throws(()=>checkImageEnvelope(Buffer.alloc(0),'image/png'),(e:unknown)=>e instanceof MediaError && e.statusCode===413);
  assert.throws(()=>checkImageEnvelope(tinyPng,'text/plain'),(e:unknown)=>e instanceof MediaError && e.statusCode===415);
});

test('private local media store rejects unsafe paths and traversal; uses random 256-bit keys',async()=>{
  await assert.rejects(createLocalMediaStore('/tmp/not-durable'),(e:unknown)=>e instanceof MediaError && e.statusCode===503);
  const directory=await mkdtemp(join(tmpdir(),'ozzyl-r02-store-'));
  try{
    const store=await createLocalMediaStore(directory,{allowEphemeralTestPath:true});
    const key=await store.write(Buffer.from('private QA file'));
    assert.match(key,/^[a-f0-9]{64}\.webp$/);
    assert.equal((await store.read(key)).toString(),'private QA file');
    await assert.rejects(store.read('../../etc/passwd'),(e:unknown)=>e instanceof MediaError && e.statusCode===422);
    assert.equal((await stat(join(directory,key))).mode&0o777,0o600);
    await store.remove(key);
    await store.remove(key); // idempotent physical cleanup
    await assert.rejects(store.read(key));
  }finally{await rm(directory,{recursive:true,force:true})}
});

test('real decoder rejects corrupt raster, oversized decoded dimensions and normalizes WebP',async()=>{
  const specifier='sharp';
  const sharp=(await import(specifier) as {default:(input:unknown,options?:object)=>any}).default;
  await assert.rejects(normalizeImage(Buffer.concat([Buffer.from([0xff,0xd8,0xff]),Buffer.from('bad')]),'image/jpeg'),
    (e:unknown)=>e instanceof MediaError && e.statusCode===422);
  const normal=await sharp({create:{width:1200,height:800,channels:3,background:'#44aaee'}}).png().toBuffer();
  const normalized=await normalizeImage(normal,'image/png');
  assert.equal(normalized.width,1024);
  assert.ok(normalized.height>0&&normalized.height<800);
  assert.ok(normalized.bytes.length<512*1024);
  assert.equal((await sharp(normalized.bytes).metadata()).format,'webp');
  const hugeDimensions=await sharp({create:{width:5100,height:4,channels:3,background:'#fff'}}).png().toBuffer();
  await assert.rejects(normalizeImage(hugeDimensions,'image/png'),
    (e:unknown)=>e instanceof MediaError && e.code==='UNSAFE_IMAGE');
  const wrongType=await sharp({create:{width:16,height:16,channels:3,background:'#fff'}}).png().toBuffer();
  await assert.rejects(normalizeImage(wrongType,'image/jpeg'),
    (e:unknown)=>e instanceof MediaError && e.code==='IMAGE_CONTENT_MISMATCH');
});

test('noisy real WebP re-encode adapts output quality/size rather than rejecting',async()=>{
  const {default:sharp}=await import('sharp');
  const random= randomBytes(2000*1500*3);
  const source=await sharp(random,{raw:{width:2000,height:1500,channels:3}})
    .webp({quality:82,effort:2}).toBuffer();
  assert.ok(source.length<MEDIA_MAX_UPLOAD_BYTES,'noisy source remains inside upload policy');
  const saved=await normalizeImage(source,'image/webp');
  assert.ok(saved.bytes.length<=512*1024,'stored output must remain at most 512 KiB');
  assert.ok(saved.width<=1024&&saved.height<=1024);
  assert.equal((await sharp(saved.bytes).metadata()).format,'webp');
});

test('isolated QA PostgreSQL: owner mutations, tenant reads, RLS, retry, replace, remove, failure',async t=>{
  const ownerUrl=process.env.R02_QA_OWNER_URL;
  const appUrl=process.env.R02_QA_APP_URL;
  if (!ownerUrl||!appUrl) {
    t.skip('Isolated database only: specify R02_QA_OWNER_URL and R02_QA_APP_URL (NEVER shared DB)');
    return;
  }
  if(!ownerUrl.includes('ozzyl_r02_qa')||!appUrl.includes('ozzyl_r02_qa')){
    throw new Error('R02 tests refuse non-isolated database URL');
  }
  process.env.DATABASE_OWNER_URL=ownerUrl;
  process.env.DATABASE_URL=appUrl;
  process.env.DATABASE_APP_PASSWORD=process.env.R02_QA_APP_PASSWORD || 'r02_local_qa_app_password';
  process.env.NODE_ENV='test';
  // Never import db/auth/routes until isolated URLs are installed in process.env.
  const {migrate}=await import('../src/migrate.js');
  const {registerProductMediaRoutes}=await import('../src/retail/media-routes.js');
  const {pool,scopedTx}=await import('../src/db.js');
  const sharp=(await import('sharp' as string) as {default:(input:unknown,options?:object)=>any}).default;
  await migrate();
  const owner=new pg.Client({connectionString:ownerUrl});
  await owner.connect();
  await owner.query(await readFile(new URL('../sql/012_product_media.sql',import.meta.url),'utf8'));
  const dir=await mkdtemp(join(tmpdir(),'ozzyl-r02-api-'));
  const store=await createLocalMediaStore(dir,{allowEphemeralTestPath:true});
  const app=Fastify({bodyLimit:256*1024});
  await app.register(cookie);
  app.addHook('onRequest',async request=>{
    if(['PUT','POST','PATCH','DELETE'].includes(request.method)&&request.headers['x-ozzyl-client']!=='1'){
      throw new MediaError(403,'CSRF','CSRF');
    }
  });
  await registerProductMediaRoutes(app,{store});
  t.after(async()=>{await app.close();await pool.end();await owner.end();await rm(dir,{recursive:true,force:true});});
  const tag=randomUUID().replaceAll('-','');
  async function fixture(role:'OWNER'|'CASHIER',shopId?:string) {
    const userId=randomUUID(),shop=shopId??randomUUID();
    await owner.query(
      `INSERT INTO users(id,email,display_name,password_hash,email_verified_at)
       VALUES($1,$2,$3,'!TEST_ONLY!',now())`,
      [userId,'r02-'+randomUUID()+'@example.invalid',role+' QA']);
    if(!shopId) await owner.query(
      `INSERT INTO shops(id,slug,name,owner_user_id,active_until)
       VALUES($1,$2,$3,$4,now()+interval '30 days')`,
      [shop,'r02-'+randomUUID().replaceAll('-',''),role+' synthetic shop',userId]);
    await owner.query('INSERT INTO memberships(shop_id,user_id,role) VALUES($1,$2,$3)',[shop,userId,role]);
    const token=randomBytes(32).toString('base64url');
    await owner.query(`INSERT INTO sessions(token_hash,user_id,expires_at)
      VALUES($1,$2,now()+interval '30 minutes')`,[createHash('sha256').update(token).digest('hex'),userId]);
    return {shop,userId,cookie:'ozzyl_session='+token};
  }
  const a=await fixture('OWNER'),b=await fixture('OWNER'),cashier=await fixture('CASHIER',a.shop);
  const product=randomUUID(),failedProduct=randomUUID(),mediumProduct=randomUUID();
  await owner.query(`INSERT INTO catalog_products(id,shop_id,name,unit_price_minor) VALUES($1,$2,$3,100),($4,$2,$5,200),($6,$2,$7,300)`,
    [product,a.shop,'Synthetic R02 '+tag,failedProduct,'Synthetic R02 failed '+tag,mediumProduct,'Synthetic R02 medium '+tag]);
  const base='/api/shops/'+a.shop+'/products/'+product+'/image';
  async function send(method:'GET'|'PUT'|'DELETE',url:string,cookieValue:string,payload?:Buffer,extra:Record<string,string>={}){
    return app.inject({method,url,headers:{cookie:cookieValue,'x-ozzyl-client':'1',...extra},payload});
  }
  const png=await sharp({create:{width:48,height:48,channels:3,background:'#aabbcc'}}).png().toBuffer();
  const other=await sharp({create:{width:48,height:48,channels:3,background:'#ff9900'}}).png().toBuffer();
  const content={'content-type':'image/png'};
  const key=randomUUID();
  const noStorage=Fastify();
  await noStorage.register(cookie);
  const originalStorage=process.env.OZZYL_MEDIA_STORAGE;
  const originalDir=process.env.OZZYL_MEDIA_DIR;
  delete process.env.OZZYL_MEDIA_STORAGE;
  delete process.env.OZZYL_MEDIA_DIR;
  await registerProductMediaRoutes(noStorage);
  const missing=await noStorage.inject({method:'PUT',url:base,payload:png,headers:{cookie:a.cookie,'x-ozzyl-client':'1','content-type':'image/png','idempotency-key':randomUUID()}});
  assert.equal(missing.statusCode,503,missing.body);
  await noStorage.close();
  if(originalStorage!==undefined)process.env.OZZYL_MEDIA_STORAGE=originalStorage;
  if(originalDir!==undefined)process.env.OZZYL_MEDIA_DIR=originalDir;

  const unauthorized=await send('GET',base,'');
  assert.equal(unauthorized.statusCode,401,unauthorized.body);
  const foreign=await send('GET',base,b.cookie);
  assert.equal(foreign.statusCode,403,foreign.body);
  const foreignMeta=await send('GET',base+'/meta',b.cookie);
  assert.equal(foreignMeta.statusCode,403,foreignMeta.body);
  const foreignMutation=await send('PUT',base,b.cookie,png,{...content,'idempotency-key':randomUUID()});
  assert.equal(foreignMutation.statusCode,403,foreignMutation.body);
  const denyCashier=await send('PUT',base,cashier.cookie,png,{...content,'idempotency-key':randomUUID()});
  assert.equal(denyCashier.statusCode,403,denyCashier.body);
  const unsupported=await send('PUT',base,a.cookie,Buffer.from('<svg/>'),{'content-type':'image/svg+xml','idempotency-key':randomUUID()});
  assert.equal(unsupported.statusCode,415,unsupported.body);
  const invalid=await send('PUT',base,a.cookie,Buffer.from('not a png'),{...content,'idempotency-key':randomUUID()});
  assert.equal(invalid.statusCode,422,invalid.body);
  const malformed=await send('PUT',base,a.cookie,Buffer.concat([Buffer.from([0xff,0xd8,0xff]),Buffer.from('broken')]),
    {'content-type':'image/jpeg','idempotency-key':randomUUID()});
  assert.equal(malformed.statusCode,422,malformed.body);
  const oversized=await send('PUT',base,a.cookie,Buffer.alloc(MEDIA_MAX_UPLOAD_BYTES+1),{...content,'idempotency-key':randomUUID()});
  assert.equal(oversized.statusCode,413,oversized.body);

  // A valid upload larger than the legacy 256 KiB JSON body limit must work.
  const noisy=await sharp(randomBytes(512*512*3),{raw:{width:512,height:512,channels:3}}).png().toBuffer();
  assert.ok(noisy.length>256*1024 && noisy.length<MEDIA_MAX_UPLOAD_BYTES);
  const mediumUrl='/api/shops/'+a.shop+'/products/'+mediumProduct+'/image';
  const mediumResponse=await send('PUT',mediumUrl,a.cookie,noisy,{...content,'idempotency-key':randomUUID()});
  assert.equal(mediumResponse.statusCode,201,mediumResponse.body);

  const uploaded=await send('PUT',base,a.cookie,png,{...content,'idempotency-key':key});
  assert.equal(uploaded.statusCode,201,uploaded.body);
  assert.equal(uploaded.json().image.mimeType,'image/webp');
  const meta=await send('GET',base+'/meta',cashier.cookie);
  assert.equal(meta.statusCode,200,meta.body);
  assert.ok(meta.json().image.url.endsWith('/image'));
  const image=await send('GET',base,cashier.cookie);
  assert.equal(image.statusCode,200,image.body.slice(0,200));
  assert.equal(image.headers['content-type'],'image/webp');
  assert.equal((await sharp(image.rawPayload).metadata()).format,'webp');

  const replay=await send('PUT',base,a.cookie,png,{...content,'idempotency-key':key});
  assert.equal(replay.statusCode,200,replay.body);
  assert.equal(replay.json().replayed,true);
  const mismatch=await send('PUT',base,a.cookie,other,{...content,'idempotency-key':key});
  assert.equal(mismatch.statusCode,409,mismatch.body);
  const previous=(await scopedTx(a.shop,tx=>tx.query('SELECT object_key FROM product_media WHERE shop_id=$1 AND product_id=$2',[a.shop,product]))).rows[0].object_key as string;
  const replace=await send('PUT',base,a.cookie,other,{...content,'idempotency-key':randomUUID()});
  assert.equal(replace.statusCode,201,replace.body);
  assert.notEqual(replace.json().image.version,uploaded.json().image.version);
  // Backup-safe retention: no active URL exposes the superseded object, but a
  // recent database snapshot can still restore it from the private media archive.
  assert.ok((await store.read(previous)).byteLength>0);
  const ownerOnlyRows=await pool.query('SELECT * FROM product_media');
  assert.equal(ownerOnlyRows.rowCount,0,'forced RLS must hide rows outside scopedTx');
  const otherTenant=await scopedTx(b.shop,tx=>tx.query('SELECT * FROM product_media WHERE product_id=$1',[product]));
  assert.equal(otherTenant.rowCount,0);

  // Synthetic media-write failure must not create a metadata row.
  const failStore={...store,write:async (_bytes:Buffer):Promise<string>=>{throw new Error('synthetic disk full')}};
  const failedApp=Fastify();
  await failedApp.register(cookie);
  await registerProductMediaRoutes(failedApp,{store:failStore});
  const failUrl='/api/shops/'+a.shop+'/products/'+failedProduct+'/image';
  const diskFailure=await failedApp.inject({method:'PUT',url:failUrl,payload:png,
    headers:{cookie:a.cookie,'content-type':'image/png','idempotency-key':randomUUID()}});
  assert.equal(diskFailure.statusCode,500,diskFailure.body);
  await failedApp.close();
  const noFailedRow=await scopedTx(a.shop,tx=>tx.query('SELECT 1 FROM product_media WHERE product_id=$1',[failedProduct]));
  assert.equal(noFailedRow.rowCount,0);

  const deleteKey=randomUUID();
  const deleted=await send('DELETE',base,a.cookie,undefined,{'idempotency-key':deleteKey});
  assert.equal(deleted.statusCode,200,deleted.body);
  const deletedAgain=await send('DELETE',base,a.cookie,undefined,{'idempotency-key':deleteKey});
  assert.equal(deletedAgain.statusCode,200,deletedAgain.body);
  assert.equal(deletedAgain.json().replayed,true);
  assert.equal((await send('GET',base,cashier.cookie)).statusCode,404);
  const events=await scopedTx(a.shop,tx=>tx.query('SELECT action,request_key FROM product_media_events WHERE shop_id=$1 AND product_id=$2',[a.shop,product]));
  assert.equal(events.rowCount,3,'only upload, replacement and removal; retries add no audit');
});
