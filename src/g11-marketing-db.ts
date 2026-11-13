/** G11 optional marketing writer: no fallback to ordinary POS DB, ever. */
import pg,{type PoolClient} from 'pg';
import {config} from './config.js';

export class G11MarketingNotReady extends Error {
  constructor(readonly code='G11_MARKETING_WRITER_NOT_READY') {
    super('Marketing writer is not certified. Ordinary Billing remains available.');
    this.name='G11MarketingNotReady';
  }
}
function checkedWriterUrl():string{
  const source=process.env.G11_MARKETING_WRITER_DATABASE_URL;
  if(!source)throw new G11MarketingNotReady();
  try{
    const writer=new URL(source),app=new URL(config.databaseUrl);
    const ownerUrl=process.env.DATABASE_OWNER_URL;
    const owner=ownerUrl?new URL(ownerUrl):null;
    if(writer.protocol!==app.protocol||writer.hostname!==app.hostname||
      writer.port!==app.port||writer.pathname!==app.pathname||
      !writer.username||writer.username===app.username||
      (owner&&writer.username===owner.username)||
      source===config.databaseUrl||(ownerUrl&&source===ownerUrl))
      throw new G11MarketingNotReady('G11_MARKETING_WRITER_UNSAFE');
    return source;
  }catch(error){
    if(error instanceof G11MarketingNotReady)throw error;
    throw new G11MarketingNotReady('G11_MARKETING_WRITER_UNSAFE');
  }
}
let writerPool:pg.Pool|null=null;
export async function withG11MarketingWriteTx<T>(
  shopId:string,handler:(tx:PoolClient)=>Promise<T>
):Promise<T>{
  const url=checkedWriterUrl();
  if(!writerPool)writerPool=new pg.Pool({connectionString:url,max:2,idleTimeoutMillis:10000});
  const client=await writerPool.connect();
  try{
    await client.query('BEGIN ISOLATION LEVEL SERIALIZABLE');
    const role=await client.query<{permitted:boolean}>(`
      SELECT current_user=session_user AND session_user<>'ozzyl_app'
        AND pg_has_role(session_user,'ozzyl_marketing_writer','USAGE')
        AND NOT r.rolsuper AND NOT r.rolbypassrls
        AND NOT r.rolcreaterole AND NOT r.rolcreatedb AS permitted
      FROM pg_roles r WHERE r.rolname=session_user`);
    if(role.rows[0]?.permitted!==true)
      throw new G11MarketingNotReady('G11_MARKETING_WRITER_ROLE_DENIED');
    await client.query("SELECT set_config('app.shop_id',$1,true)",[shopId]);
    const result=await handler(client);
    await client.query('COMMIT');
    return result;
  }catch(error){
    await client.query('ROLLBACK').catch(()=>undefined);
    throw error;
  }finally{client.release();}
}
