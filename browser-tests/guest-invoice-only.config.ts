import {defineConfig,devices} from '@playwright/test';

/** Public guest invoices use no shop API and require no database service. */
const port=Number(process.env.GUEST_WEB_PORT??5189);
export default defineConfig({
  testDir:'.',
  testMatch:'guest-invoice-maker.spec.ts',
  timeout:120_000,
  expect:{timeout:12_000},
  workers:1,
  retries:0,
  reporter:[['list']],
  use:{baseURL:'http://127.0.0.1:'+port,acceptDownloads:true},
  projects:[{name:'guest-chrome',use:{...devices['Desktop Chrome'],channel:'chrome'}}],
  webServer:[{
    command:'npm run dev:web -- --port '+port,
    url:'http://127.0.0.1:'+port+'/invoice-maker',
    reuseExistingServer:false,
    timeout:45_000
  }]
});
