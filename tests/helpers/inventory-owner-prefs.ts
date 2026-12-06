/** Disposable G07/G08 fixtures only, never a production activation path.
 * Tests of Owner Settings itself must use the restricted writer instead.
 */
import type pg from 'pg';
import {config} from '../../src/config.js';
export async function seedDisposableInventoryOwnerPrefs(
  db:Pick<pg.Client,'query'>,shopId:string,actorId:string,
  modules:readonly ('G07'|'G08')[]=['G07','G08']
):Promise<void>{
  if(process.env.NODE_ENV!=='test'||process.env.OZZYL_INTEGRATION_QA!=='1'||
    process.env.AGENT05_DISPOSABLE_PG18!=='YES'||config.production)
    throw Error('REFUSE_INVENTORY_PREF_SEED_OUTSIDE_DISPOSABLE_QA');
  const owner=new URL(config.ownerUrl),app=new URL(config.databaseUrl);
  if(owner.hostname!=='127.0.0.1'||app.hostname!==owner.hostname||
    owner.port!=='55498'||app.port!=='55498'||owner.username!=='ozzyl_owner'||
    app.username!=='ozzyl_app'||owner.pathname!==app.pathname||
    !/^\/ozzyl_r08_qa_[a-f0-9]{16}$/.test(owner.pathname))
    throw Error('REFUSE_INVENTORY_PREF_SEED_UNSAFE_DATABASE');
  for(const module of modules){
    await db.query(`INSERT INTO inventory_shop_module_preferences
      (shop_id,module,enabled,version,changed_by,change_reason)
      VALUES($1,$2,true,1,$3,'Disposable QA Owner opted in')`,
      [shopId,module,actorId]);
    await db.query(`INSERT INTO inventory_shop_module_events
      (shop_id,module,version,enabled,actor_id,reason)
      VALUES($1,$2,1,true,$3,'Disposable QA Owner opted in')`,
      [shopId,module,actorId]);
  }
}
