import {defineConfig,devices} from '@playwright/test';

const port=Number(process.env.WEB_PORT??5175);
export default defineConfig({
  testDir:'.',testMatch:'expense-ui.spec.ts',
  timeout:45_000,expect:{timeout:10_000},retries:0,workers:1,
  reporter:[['list']],
  use:{baseURL:'http://127.0.0.1:'+port,trace:'retain-on-failure'},
  projects:[{name:'expense-chrome',use:{...devices['Desktop Chrome'],channel:'chrome'}}],
  webServer:{
    command:'WEB_PORT='+port+' npm run dev:web',
    url:'http://127.0.0.1:'+port+'/expense-ui-fixture.html',
    timeout:40_000,reuseExistingServer:false
  }
});
