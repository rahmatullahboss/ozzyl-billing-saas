import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import pg from 'pg';

test('F3: read-only repeatable-read tenant report holds one snapshot across concurrent catalog writes', {timeout:45000}, async t=>{
  const {config}=await import('../src/config.js');
  const appUrl=new URL(config.databaseUrl);
  const ownerUrl=new URL(config.ownerUrl);
  if(process.env.NODE_ENV!=='test'||config.production||
     appUrl.hostname!=='127.0.0.1'||ownerUrl.hostname!=='127.0.0.1'||
     appUrl.port!=='55492'||ownerUrl.port!=='55492'||
     appUrl.username!=='ozzyl_app'||ownerUrl.username!=='ozzyl_owner'||
     !/^\/ozzyl_r08_qa_[a-f0-9]+$/.test(appUrl.pathname)||
     appUrl.pathname!==ownerUrl.pathname){
    t.skip('Only an isolated disposable local PostgreSQL release database is allowed');
    return;
  }
  const owner=new pg.Client({connectionString:config.ownerUrl});
  const {scopedTx,pool}=await import('../src/db.js');
  await owner.connect();
  t.after(async()=>{await owner.end();await pool.end();});
  const userId=randomUUID(),shopA=randomUUID(),shopB=randomUUID();
  const tag=randomUUID().slice(0,10);
  await owner.query(
    'INSERT INTO users(id,email,display_name,password_hash,email_verified_at) VALUES($1,$2,$3,$4,now())',
    [userId,'f3-'+tag+'@example.invalid','Snapshot QA','synthetic-hash']
  );
  for(const [shopId,suffix] of [[shopA,'a'],[shopB,'b']]){
    await owner.query(
      'INSERT INTO shops(id,slug,name,owner_user_id,active_until) VALUES($1,$2,$3,$4,now()+interval \'365 days\')',
      [shopId,'f3-'+suffix+'-'+tag,'F3 QA '+suffix,userId]
    );
  }

  // One response must not combine a catalog/product result from before a
  // concurrent commit with a valuation from after the same commit.
  const observed=await scopedTx(shopA,async tx=>{
    const mode=await tx.query("SELECT current_setting('transaction_isolation') AS level, current_setting('transaction_read_only') AS read_only");
    assert.equal(mode.rows[0].level,'repeatable read');
    assert.equal(mode.rows[0].read_only,'on');
    const first=await tx.query('SELECT count(*)::int AS count FROM catalog_categories WHERE shop_id=$1',[shopA]);
    assert.equal(first.rows[0].count,0);
    // Simulates a concurrent owner catalog/category creation after the report's
    // first statement; both commits are outside the read-only report.
    await owner.query('INSERT INTO catalog_categories(shop_id,name) VALUES($1,$2)',[shopA,'Concurrent category']);
    await owner.query('INSERT INTO catalog_categories(shop_id,name) VALUES($1,$2)',[shopB,'Foreign category']);
    const second=await tx.query('SELECT count(*)::int AS count FROM catalog_categories WHERE shop_id=$1',[shopA]);
    const foreign=await tx.query('SELECT count(*)::int AS count FROM catalog_categories WHERE shop_id=$1',[shopB]);
    return {first:first.rows[0].count,second:second.rows[0].count,foreign:foreign.rows[0].count};
  },{isolation:'REPEATABLE READ',readOnly:true});
  assert.deepEqual(observed,{first:0,second:0,foreign:0});
  const after=await scopedTx(shopA,async tx=>{
    const r=await tx.query('SELECT count(*)::int AS count FROM catalog_categories WHERE shop_id=$1',[shopA]);
    return r.rows[0].count;
  },{isolation:'REPEATABLE READ',readOnly:true});
  assert.equal(after,1,'next report observes previously committed catalog writes');

  await assert.rejects(
    scopedTx(shopA,tx=>tx.query('INSERT INTO catalog_categories(shop_id,name) VALUES($1,$2)',[shopA,'Must reject']),{
      isolation:'REPEATABLE READ',readOnly:true
    }),
    error=>(error as {code?:string}).code==='25006',
    'REPORT transaction must reject writes at PostgreSQL level'
  );
  const ordinary=await scopedTx(shopA,async tx=>{
    const status=await tx.query("SELECT current_setting('transaction_read_only') AS read_only");
    assert.equal(status.rows[0].read_only,'off');
    return tx.query('INSERT INTO catalog_categories(shop_id,name) VALUES($1,$2) RETURNING id',[shopA,'Normal transaction']);
  });
  assert.equal(ordinary.rowCount,1,'normal checkout write transactions remain writable');
});
