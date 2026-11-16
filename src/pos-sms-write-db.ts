/** POS-SMS-04 database authority.
 * No fallback to ordinary ozzyl_app or G11 marketing credentials.
 * This module never calls a provider or begins a background scheduler.
 */
import pg,{type PoolClient} from 'pg';
import {config} from './config.js';

type Kind='dispatch'|'admin';
export class PosSmsAuthorityUnavailable extends Error{
  constructor(readonly code:string){super('Transactional SMS authority unavailable');}
}
const pools:Partial<Record<Kind,pg.Pool>>={};
function connection(kind:Kind):string{
  const source=kind==='dispatch'?process.env.POS_SMS_DISPATCH_DATABASE_URL:
    process.env.POS_SMS_ADMIN_DATABASE_URL;
  if(!source)throw new PosSmsAuthorityUnavailable('POS_SMS_WRITER_UNCONFIGURED');
  try{
    const writer=new URL(source),app=new URL(config.databaseUrl),owner=new URL(config.ownerUrl);
    if(writer.protocol!==app.protocol||writer.hostname!==app.hostname||
       writer.port!==app.port||writer.pathname!==app.pathname||
       !writer.username||writer.username===app.username||
       writer.username===owner.username||
       writer.username!==(kind==='dispatch'?'ozzyl_pos_sms_dispatcher':'ozzyl_pos_sms_admin')||
       source===config.databaseUrl||source===config.ownerUrl)
      throw new Error('unsafe');
    return source;
  }catch{
    throw new PosSmsAuthorityUnavailable('POS_SMS_WRITER_UNSAFE');
  }
}
async function withAuthority<T>(kind:Kind,shopId:string,
  handler:(tx:PoolClient)=>Promise<T>):Promise<T>{
  if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(shopId))
    throw new PosSmsAuthorityUnavailable('POS_SMS_SHOP_INVALID');
  const url=connection(kind);
  let pool=pools[kind];
  if(!pool){
    pool=new pg.Pool({connectionString:url,max:2,connectionTimeoutMillis:2500,
      idleTimeoutMillis:10000});
    pool.on('error',()=>{/* never leak SQL credentials */});
    pools[kind]=pool;
  }
  const tx=await pool.connect();
  let inCommit=false,broken=false;
  try{
    await tx.query('BEGIN');
    await tx.query("SELECT set_config('statement_timeout','7000ms',true),"+
      "set_config('lock_timeout','1000ms',true),"+
      "set_config('idle_in_transaction_session_timeout','8000ms',true)");
    const identity=await tx.query<{role_name:string;allowed:boolean}>(`
      SELECT session_user::text AS role_name,
        session_user=current_user
        AND NOT r.rolsuper AND NOT r.rolbypassrls
        AND NOT r.rolcreaterole AND NOT r.rolcreatedb
        AND session_user=$1 AS allowed
      FROM pg_roles r WHERE r.rolname=session_user
    `,[kind==='dispatch'?'ozzyl_pos_sms_dispatcher':'ozzyl_pos_sms_admin']);
    if(identity.rows[0]?.allowed!==true)
      throw new PosSmsAuthorityUnavailable('POS_SMS_WRITER_ROLE_DENIED');
    await tx.query("SELECT set_config('app.shop_id',$1,true)",[shopId]);
    const data=await handler(tx);
    inCommit=true;
    await tx.query('COMMIT');
    inCommit=false;
    return data;
  }catch(e){
    // COMMIT response lost does NOT prove rollback; do not replay SMS.
    if(inCommit){broken=true;throw new PosSmsAuthorityUnavailable('POS_SMS_COMMIT_UNKNOWN');}
    try{await tx.query('ROLLBACK');}catch{broken=true;}
    throw e;
  }finally{
    if(broken)tx.release(new Error('POS_SMS_UNCERTAIN_DB_CONNECTION'));
    else tx.release();
  }
}
export function withPosSmsDispatchTx<T>(shopId:string,fn:(tx:PoolClient)=>Promise<T>){
  return withAuthority('dispatch',shopId,fn);
}
export function withPosSmsAdminTx<T>(shopId:string,fn:(tx:PoolClient)=>Promise<T>){
  return withAuthority('admin',shopId,fn);
}
