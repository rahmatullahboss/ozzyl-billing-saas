import {defineConfig,devices} from '@playwright/test';
export default defineConfig({testDir:'.',testMatch:'agent3-retail-correction.spec.ts',workers:1,timeout:30000,
 reporter:[['list']],use:{baseURL:'http://127.0.0.1:5298',trace:'retain-on-failure'},
 projects:[{name:'chrome',use:{...devices['Desktop Chrome'],channel:'chrome'}}],
 webServer:{command:'node ../node_modules/vite/bin/vite.js .. --host 127.0.0.1 --port 5298 --strictPort',
 url:'http://127.0.0.1:5298/browser-tests/agent3-retail-correction-harness.html',timeout:45000,reuseExistingServer:false}});