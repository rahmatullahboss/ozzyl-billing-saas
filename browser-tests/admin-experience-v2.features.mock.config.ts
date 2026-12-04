import {defineConfig,devices} from '@playwright/test';
export default defineConfig({
  testDir:'.',testMatch:'admin-experience-v2.features.mock.spec.ts',
  timeout:70_000,expect:{timeout:10_000},workers:1,retries:0,reporter:[['list']],
  use:{baseURL:'http://127.0.0.1:5221',trace:'retain-on-failure',screenshot:'only-on-failure'},
  projects:[{name:'admin-v2-feature-chrome',use:{...devices['Desktop Chrome'],channel:'chrome'}}],
  webServer:{command:'WEB_PORT=5221 VITE_G16_BRANCH_UI_ENABLED=true VITE_SHOWROOM_EMI_ENABLED=true npm run dev:web',
    url:'http://127.0.0.1:5221/',reuseExistingServer:false,timeout:30000}
});
