/**
 * Dealer/Manual SaaS control-plane database identity.
 *
 * Separate PostgreSQL LOGIN and independent pool: NOT the POS app pool,
 * NOT the migration owner and NOT the cash-refund executor. Feature OFF
 * without BOTH explicit environment gates. No credentials leave the server.
 * The NOLOGIN ozzyl_dealer_platform group is created in forward SQL 052;
 * a real restricted LOGIN/member is provisioned out-of-band only after QA.
 *
 * Caller must derive actorId/tokenHash from a verified live session, not
 * request JSON/headers. Transaction-local SECURITY DEFINER authority check
 * locks the current session/administrative or dealer membership evidence.
 */
import pg,{type PoolClient} from 'pg';
import {config} from '../config.js';

export type DealerAuthority=
  | {kind:'PLATFORM_ADMIN';actorId:string;tokenHash:string}
  | {kind:'DEALER_MEMBER';actorId:string;tokenHash:string;dealerId:string};
type DbTarget={databaseUrl:string;ownerUrl:string|null;cashRefundDatabaseUrl:string|null};

export class DealerDatabaseUnavailable extends Error{
  readonly code='DEALER_PLATFORM_DB_UNAVAILABLE';
  constructor(){super('Dedicated Dealer platform database is unavailable');}
}
export class DealerAuthorityRevoked extends Error{
  readonly code='DEALER_PLATFORM_AUTH_REVOKED';
  constructor(){super('Dealer platform authorization is unavailable');}
}
const sameDatabase=(a:URL,b:URL)=>
  a.protocol===b.protocol&&a.hostname===b.hostname&&
  a.port===b.port&&a.pathname===b.pathname;

/** No accidental connection to a different DB or reuse of privileged/merchant logins. */
export function isSeparateDealerDatabaseTarget(dealerUrl:string|null,targets:DbTarget):boolean{
  if(!dealerUrl)return false;
  try{
    const dealer=new URL(dealerUrl),app=new URL(targets.databaseUrl),
      owner=targets.ownerUrl?new URL(targets.ownerUrl):null;
    const cash=targets.cashRefundDatabaseUrl?new URL(targets.cashRefundDatabaseUrl):null;
    if(!['postgres:','postgresql:'].includes(dealer.protocol)||!dealer.password||
      !dealer.username||!sameDatabase(dealer,app)||(owner&&!sameDatabase(dealer,owner))||
      dealer.username===app.username||(owner&&dealer.username===owner.username)||dealer.username==='ozzyl_owner'||
      dealer.username==='ozzyl_dealer_platform'||dealer.username==='ozzyl_app'||
      (cash&&dealer.username===cash.username)||dealerUrl===targets.databaseUrl||
      dealerUrl===targets.ownerUrl||dealerUrl===targets.cashRefundDatabaseUrl)
      return false;
    return true;
  }catch{return false;}
}

const uuidPattern=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const hashPattern=/^[0-9a-f]{64}$/i;
export function isDealerAuthorityEvidence(e:DealerAuthority):boolean{
  return !!e&&uuidPattern.test(e.actorId)&&hashPattern.test(e.tokenHash)&&
    (e.kind==='PLATFORM_ADMIN'||
      (e.kind==='DEALER_MEMBER'&&uuidPattern.test(e.dealerId)));
}

let dealerPool:pg.Pool|null=null;
function connection():pg.Pool{
  if(!config.dealerPlatformEnabled||
    !isSeparateDealerDatabaseTarget(config.dealerDatabaseUrl,{
      databaseUrl:config.databaseUrl,ownerUrl:process.env.DATABASE_OWNER_URL?config.ownerUrl:null,
      cashRefundDatabaseUrl:config.cashRefundDatabaseUrl
    }))throw new DealerDatabaseUnavailable();
  // Construct only on first authenticated Dealer request; never on POS boot.
  dealerPool??=new pg.Pool({
    connectionString:config.dealerDatabaseUrl!,
    max:2,connectionTimeoutMillis:3000,idleTimeoutMillis:15000,
    statement_timeout:6000
  });
  return dealerPool;
}

/** No generic transaction API: every transaction demands locked live authority. */
export async function withDealerAuthorityTx<T>(
  evidence:DealerAuthority,
  handler:(tx:PoolClient)=>Promise<T>
):Promise<T>{
  if(!isDealerAuthorityEvidence(evidence))throw new DealerAuthorityRevoked();
  const client=await connection().connect();
  let began=false;
  try{
    await client.query('BEGIN');began=true;
    // Both credential isolation AND role attributes: fail if a superuser, owner,
    // generic POS role, CASH executor or SET ROLE impersonation is used.
    const role=await client.query<{allowed:boolean}>(`
      SELECT current_user=session_user AND
        current_user NOT IN ('ozzyl_app','ozzyl_owner','ozzyl_dealer_platform')
        AND r.rolcanlogin AND NOT r.rolsuper AND NOT r.rolbypassrls
        AND NOT r.rolcreaterole AND NOT r.rolcreatedb
        AND pg_has_role(current_user,'ozzyl_dealer_platform','USAGE') AS allowed
      FROM pg_roles r WHERE r.rolname=current_user`);
    if(role.rows[0]?.allowed!==true)throw new DealerDatabaseUnavailable();
    const locked=evidence.kind==='PLATFORM_ADMIN'
      ?await client.query<{authorized:boolean}>(
        'SELECT public.dealer_lock_admin_authority($1::uuid,$2::text) AS authorized',
        [evidence.actorId,evidence.tokenHash])
      :await client.query<{authorized:boolean}>(
        'SELECT public.dealer_lock_member_authority($1::uuid,$2::text,$3::uuid) AS authorized',
        [evidence.actorId,evidence.tokenHash,evidence.dealerId]);
    if(locked.rows[0]?.authorized!==true)throw new DealerAuthorityRevoked();
    const result=await handler(client);
    await client.query('COMMIT');began=false;
    return result;
  }catch(error){
    if(began)await client.query('ROLLBACK').catch(()=>undefined);
    throw error;
  }finally{client.release();}
}

/**
 * Bootstrap only: disclose the user's own active dealer choices after the
 * current HttpOnly cookie session has been verified again inside PostgreSQL.
 * Never accepts a dealer ID or turns a choice into authority for other reads.
 */
export async function verifiedDealerMembershipChoices(
  actorId:string,tokenHash:string
):Promise<{dealerId:string;name:string}[]>{
  if(!uuidPattern.test(actorId)||!hashPattern.test(tokenHash))
    throw new DealerAuthorityRevoked();
  const client=await connection().connect();
  let began=false;
  try{
    await client.query('BEGIN');began=true;
    const role=await client.query<{allowed:boolean}>(`
      SELECT current_user=session_user AND
       current_user NOT IN ('ozzyl_app','ozzyl_owner','ozzyl_dealer_platform')
       AND r.rolcanlogin AND NOT r.rolsuper AND NOT r.rolbypassrls
       AND NOT r.rolcreaterole AND NOT r.rolcreatedb
       AND pg_has_role(current_user,'ozzyl_dealer_platform','USAGE') AS allowed
      FROM pg_roles r WHERE r.rolname=current_user`);
    if(role.rows[0]?.allowed!==true)throw new DealerDatabaseUnavailable();
    const result=await client.query<{dealer_id:string;dealer_name:string}>(
      'SELECT dealer_id::text,dealer_name FROM public.dealer_portal_member_choices($1,$2)',
      [actorId,tokenHash]);
    if(result.rows.length>20)throw new DealerAuthorityRevoked();
    const rows=result.rows.map(r=>({dealerId:r.dealer_id,name:r.dealer_name}));
    await client.query('COMMIT');began=false;
    return rows;
  }catch(error){
    if(began)await client.query('ROLLBACK').catch(()=>undefined);
    if((error as {code?:string})?.code==='42501')throw new DealerAuthorityRevoked();
    throw error;
  }finally{client.release();}
}

/** Explicit cleanup for local tests and clean process shutdown. */
export async function closeDealerPool():Promise<void>{
  const existing=dealerPool;
  dealerPool=null;
  if(existing)await existing.end();
}
