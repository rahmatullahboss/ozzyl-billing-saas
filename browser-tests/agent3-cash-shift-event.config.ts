import {defineConfig,devices} from '@playwright/test';
export default defineConfig({testDir:'.',testMatch:'agent3-cash-shift-event.spec.ts',workers:1,timeout:30000,
 reporter:[['list']],use:{baseURL:'http://127.0.0.1:5297',trace:'retain-on-failure'},
 projects:[{name:'chrome',use:{...devices['Desktop Chrome'],channel:'chrome'}}],
 webServer:{command:'node ../node_modules/vite/bin/vite.js .. --host 127.0.0.1 --port 5297 --strictPort',
  url:'http://127.0.0.1:5297/browser-tests/agent3-cash-shift-event-harness.html',timeout:45000,reuseExistingServer:false}});
