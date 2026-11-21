/** Operator-admitted one-shot worker. Schedule externally, with its own restricted login. */
import pg from 'pg';
import {runAuthorizedReservationExpiry} from '../src/branch/g16-expiry-worker.js';
if(process.env.OZZYL_G16_AUTO_EXPIRY_ENABLED!=='true'||process.env.G16_AUTO_EXPIRY_RUN!=='YES')throw Error('G16_AUTO_EXPIRY_EXPLICIT_OPT_IN_REQUIRED');
const url=process.env.G16_AUTO_EXPIRY_DATABASE_URL,shopId=process.env.G16_AUTO_EXPIRY_SHOP_ID;
if(!url||!shopId||[process.env.DATABASE_URL,process.env.DATABASE_OWNER_URL,process.env.G16_DATABASE_URL].includes(url))throw Error('G16_AUTO_EXPIRY_DEDICATED_DATABASE_REQUIRED');
const limit=Number(process.env.G16_AUTO_EXPIRY_LIMIT??50);
const pool=new pg.Pool({connectionString:url,max:1,connectionTimeoutMillis:5000});
try{
 const results=await runAuthorizedReservationExpiry(pool,shopId,limit);
 console.log(JSON.stringify({shopId,scanned:results.length,results}));
 if(results.some(x=>x.result==='ERROR'||x.result==='MANUAL_REVIEW'))process.exitCode=2;
}finally{await pool.end();}
