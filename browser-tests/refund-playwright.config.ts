import {defineConfig,devices} from '@playwright/test';
const port=process.env.A02_REFUND_QA_PORT??'5187';
if(!/^\d{4,5}$/.test(port)||Number(port)>65535)throw Error('A02_REFUND_QA_PORT_INVALID');
const origin='http://127.0.0.1:'+port;
export default defineConfig({
  testDir:'.',testMatch:'refund-ux.spec.ts',timeout:30_000,
  expect:{timeout:5_000},retries:0,workers:1,reporter:[['list']],
  outputDir:'../test-results/a02-refund',
  use:{baseURL:origin,trace:'retain-on-failure'},
  projects:[{name:'a02-chrome',use:{...devices['Desktop Chrome'],channel:'chrome'}}],
  webServer:process.env.A02_STATIC_FIXTURE==='1'?undefined:{command:'npm run dev:web -- --port '+port,url:origin+'/',timeout:30_000,reuseExistingServer:false}
});
