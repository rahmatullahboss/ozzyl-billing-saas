import {defineConfig} from '@playwright/test';
process.env.MUS_A00_PG18??='1';
const db={...process.env,
  DATABASE_OWNER_URL:process.env.DATABASE_OWNER_URL??'postgres://ozzyl_owner@127.0.0.1:55499/postgres',
  DATABASE_URL:process.env.DATABASE_URL??'postgres://ozzyl_app@127.0.0.1:55499/postgres',
  NODE_ENV:'test',MUS_A00_PG18:'1',APP_ORIGIN:'http://127.0.0.1:5178'};
export default defineConfig({
  testDir:'.',testMatch:'mus-a00-actual.spec.ts',
  workers:1,fullyParallel:false,timeout:60000,
  use:{baseURL:'http://127.0.0.1:5178',headless:true,channel:'chrome',viewport:{width:390,height:800}},
  webServer:[
    {command:'node --import tsx src/server.ts',url:'http://127.0.0.1:18798/api/health',
      cwd:process.cwd(),env:{...db,API_PORT:'18798'},timeout:40000,reuseExistingServer:false},
    {command:'./node_modules/.bin/vite --host 127.0.0.1 --port 5178',url:'http://127.0.0.1:5178/',
      cwd:process.cwd(),env:{...db,API_PORT:'18798',WEB_PORT:'5178',
        VITE_ENABLE_MUS01_SELLING_UNITS:'true'},timeout:40000,reuseExistingServer:false}
  ],
  reporter:'list'
});
