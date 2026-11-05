/**
 * Restricted local/server platform-admin provisioning.
 * Usage: OZZYL_ALLOW_PLATFORM_GRANT=1 npm run platform:grant -- email@example.invalid "Operator-approved grant"
 * Never expose this or the database-owner credentials to web clients.
 */
import pg from 'pg';
import {config} from '../src/config.js';

if(config.production)throw new Error('Production platform grants are blocked until verified identity and MFA are implemented');
if(process.env.OZZYL_ALLOW_PLATFORM_GRANT!=='1'){
  throw new Error('Set OZZYL_ALLOW_PLATFORM_GRANT=1 deliberately to grant platform privileges');
}
const email=(process.argv[2]||'').trim().toLowerCase();
const note=process.argv.slice(3).join(' ').trim();
if(!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)||note.length<8){
  throw new Error('Usage: platform:grant -- valid-email "reason (min 8 chars)"');
}
const db=new pg.Client({connectionString:config.ownerUrl});
await db.connect();
try{
  await db.query('BEGIN');
  const existing=await db.query('SELECT id FROM users WHERE email=$1',[email]);
  if(!existing.rowCount)throw new Error('User must already exist and be confirmed by the operator');
  await db.query(
    'INSERT INTO platform_admins(user_id,enabled,note) VALUES($1,true,$2) '+
    'ON CONFLICT(user_id) DO UPDATE SET enabled=true,note=EXCLUDED.note,granted_at=now()',
    [existing.rows[0].id,note]
  );
  await db.query('COMMIT');
  console.log('Platform admin grant recorded for existing user. No password changed.');
}catch(e){
  await db.query('ROLLBACK').catch(()=>undefined);
  throw e;
}finally{
  await db.end();
}
