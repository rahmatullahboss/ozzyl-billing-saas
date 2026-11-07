import pg, { type PoolClient } from 'pg';
import { config } from './config.js';

export const pool = new pg.Pool({ connectionString: config.databaseUrl, max: 8, idleTimeoutMillis: 15_000 });

export async function scopedTx<T>(shopId: string, handler: (tx: PoolClient) => Promise<T>, options:{isolation?:'REPEATABLE READ';readOnly?:boolean}={}): Promise<T> {
  const client = await pool.connect();
  try {
    const begin=options.isolation==='REPEATABLE READ'?'BEGIN ISOLATION LEVEL REPEATABLE READ':'BEGIN';
    await client.query(begin+(options.readOnly?' READ ONLY':''));
    await client.query("SELECT set_config('app.shop_id', $1, true)", [shopId]);
    const value = await handler(client);
    await client.query('COMMIT');
    return value;
  } catch (error) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}
