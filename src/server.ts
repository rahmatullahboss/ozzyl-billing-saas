import { buildApp } from './app.js';
import { pool } from './db.js';
import { config } from './config.js';

const app = await buildApp();
const shutdown = async () => { await app.close(); await pool.end(); };
process.on('SIGINT', () => { shutdown().then(()=>process.exit(0)); });
process.on('SIGTERM', () => { shutdown().then(()=>process.exit(0)); });
try {
  await app.listen({host:config.host,port:config.port});
  console.log('Ozzyl Billing LOCAL QA API available on',config.host+':'+config.port);
} catch(error) {
  console.error(error);
  await shutdown();
  process.exitCode=1;
}
