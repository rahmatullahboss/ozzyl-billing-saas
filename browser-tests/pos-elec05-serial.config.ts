import {defineConfig,devices} from '@playwright/test';
export default defineConfig({
 testDir:'.',testMatch:'pos-elec05-serial.spec.ts',
 timeout:45000,expect:{timeout:12000},workers:1,retries:0,reporter:[['list']],
 use:{baseURL:'http://127.0.0.1:5195',trace:'retain-on-failure',screenshot:'only-on-failure'},
 projects:[{name:'elec05-chrome',use:{...devices['Desktop Chrome'],channel:'chrome'}}],
 webServer:{
  command:'node ../node_modules/vite/bin/vite.js .. --host 127.0.0.1 --port 5195 --strictPort',
  url:'http://127.0.0.1:5195/browser-tests/pos-elec05-serial-harness.html',
  timeout:45000,reuseExistingServer:false
 }
});
