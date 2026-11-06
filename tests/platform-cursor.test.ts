import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID,createHash} from 'node:crypto';
import pg from 'pg';

test('platform cursor pagination stays stable when new shops join between requests', {timeout:40000},async t=>{
  const {config}=await import('../src/config.js');
  const db=new URL(config.databaseUrl),own=new URL(config.ownerUrl);
  if(config.production||process.env.OZZYL_INTEGRATION_QA!=='1'||
    db.hostname!=='127.0.0.1'||own.hostname!=='127.0.0.1'||
    db.port!=='55492'||!/^ozzyl_r08_qa_[0-9a-f]{16}$/.test(db.pathname.slice(1))){
    t.skip('Requires Agent00 disposable local PostgreSQL QA');return;
  }
  const {buildApp}=await import('../src/app.js');
  const {pool}=await import('../src/db.js');
  const app=await buildApp();
  const dbOwner=new pg.Client({connectionString:config.ownerUrl});
  await dbOwner.connect();
  t.after(async()=>{await app.close();await pool.end();await dbOwner.end();});
  const tag=randomUUID().replaceAll('-','').slice(0,12);
  const ownerId=randomUUID(),shopTag='cursor-'+tag;
  const token=randomUUID()+randomUUID();
  await dbOwner.query("INSERT INTO users(id,email,display_name,password_hash,email_verified_at) VALUES($1,$2,'Cursor QA','!QA_ONLY!',now())",
    [ownerId,shopTag+'@example.invalid']);
  await dbOwner.query('INSERT INTO platform_admins(user_id,note) VALUES($1,$2)',[ownerId,'Isolated pagination QA']);
  await dbOwner.query("INSERT INTO sessions(token_hash,user_id,expires_at) VALUES($1,$2,now()+interval '1 day')",
    [createHash('sha256').update(token).digest('hex'),ownerId]);
  const headers={cookie:'ozzyl_session='+token,'x-ozzyl-client':'1'};
  const get=(suffix:string,authenticated=true)=>app.inject({method:'GET',
    url:'/api/platform/shops'+suffix,headers:authenticated?headers:{'x-ozzyl-client':'1'}});
  async function shop(hoursAgo:number){
    const id=randomUUID(),suffix=String(hoursAgo).replace('-','m');
    await dbOwner.query(
      "INSERT INTO shops(id,slug,name,owner_user_id,created_at,active_until) VALUES($1,$2,$3,$4,now()-($5::numeric*interval '1 hour'),now()+interval '15 days')",
      [id,shopTag+'-'+suffix,shopTag+' '+suffix,ownerId,hoursAgo]
    );
    return id;
  }
  const oldest=await shop(3),middle=await shop(2),newest=await shop(1);
  const search='?limit=1&search='+encodeURIComponent(shopTag);
  const page1=await get(search);
  assert.equal(page1.statusCode,200,page1.body);
  assert.equal(page1.json().shops[0].id,newest);
  assert.equal(page1.json().hasNext,true);
  assert.ok(page1.json().nextCursor);
  const concurrentNew=await shop(-1);
  const page2=await get(search+'&page=2&cursor='+encodeURIComponent(page1.json().nextCursor));
  assert.equal(page2.statusCode,200,page2.body);
  assert.equal(page2.json().shops[0].id,middle);
  const page3=await get(search+'&page=3&cursor='+encodeURIComponent(page2.json().nextCursor));
  assert.equal(page3.statusCode,200,page3.body);
  assert.equal(page3.json().shops[0].id,oldest);
  assert.equal(page3.json().hasNext,false);
  assert.equal(page3.json().nextCursor,null);
  assert.equal((await get(search+'&cursor=malformed')).statusCode,422);
  assert.equal((await get(search,false)).statusCode,401);
  assert.notEqual(concurrentNew,newest);
});
