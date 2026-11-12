/**
 * Test-only authenticated Owner for browser finance journeys.
 *
 * Public signup is intentionally fail-closed in Auth064. This seeds a session
 * only in the disposable local QA PostgreSQL database already created by the
 * trusted POSNEXT03/04 runners. Never call from a persistent or production DB.
 */
import {randomUUID} from 'node:crypto';
import type {Page} from '@playwright/test';
import pg from 'pg';
import {config} from '../../src/config.js';
import {cookieName,sessionTokenHash} from '../../src/auth.js';

export async function createDisposableOwnerBrowserSession(page:Page,label:string){
  if(process.env.OZZYL_INTEGRATION_QA!=='1'||config.production||
     process.env.NODE_ENV==='production')
    throw Error('REFUSE_BROWSER_OWNER_SEED_OUTSIDE_ISOLATED_QA');
  const owner=new URL(config.ownerUrl),app=new URL(config.databaseUrl);
  for(const url of [owner,app]){
    if(url.hostname!=='127.0.0.1'||url.port!=='55492'||
       !/^\/ozzyl_r08_qa_[a-f0-9]{16}$/.test(url.pathname))
      throw Error('REFUSE_BROWSER_OWNER_SEED_NON_DISPOSABLE_DATABASE');
  }
  if(owner.pathname!==app.pathname||owner.username!=='ozzyl_owner'||
     app.username!=='ozzyl_app')
    throw Error('REFUSE_BROWSER_OWNER_SEED_WRONG_DATABASE_AUTHORITY');
  const origin=process.env.OZZYL_QA_APP_ORIGIN;
  if(!origin||!/^http:\/\/127\.0\.0\.1:\d+$/.test(origin))
    throw Error('REFUSE_BROWSER_OWNER_SEED_UNSAFE_ORIGIN');
  const tag=randomUUID().replaceAll('-','').slice(0,16);
  const userId=randomUUID(),shopId=randomUUID(),token=randomUUID()+randomUUID();
  const db=new pg.Client({connectionString:owner.toString()});
  await db.connect();
  try{
    await db.query('BEGIN');
    await db.query(
      "INSERT INTO users(id,email,display_name,password_hash,email_verified_at) VALUES($1,$2,$3,'!QA_ONLY!',now())",
      [userId,'issue11-'+tag+'@example.invalid',label]
    );
    await db.query(
      'INSERT INTO shops(id,slug,name,owner_user_id,active_until) VALUES($1,$2,$3,$4,now()+interval \'30 days\')',
      [shopId,'issue11-'+tag,'Issue11 '+label,userId]
    );
    await db.query(
      "INSERT INTO memberships(shop_id,user_id,role,active) VALUES($1,$2,'OWNER',true)",
      [shopId,userId]
    );
    await db.query(
      "INSERT INTO sessions(token_hash,user_id,expires_at) VALUES($1,$2,now()+interval '2 hours')",
      [sessionTokenHash(token),userId]
    );
    await db.query('COMMIT');
  }catch(error){
    await db.query('ROLLBACK').catch(()=>undefined);
    throw error;
  }finally{
    await db.end();
  }
  await page.context().addCookies([{url:origin,name:cookieName,value:token,
    httpOnly:true,secure:false,sameSite:'Lax'}]);
  await page.goto('/app/billing');
  return {shopId};
}
