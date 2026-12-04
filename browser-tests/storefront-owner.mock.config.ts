import {defineConfig} from '@playwright/test';
export default defineConfig({
  testDir:'.',testMatch:'storefront-owner.mock.spec.ts',workers:1,timeout:30000,
  use:{baseURL:'http://127.0.0.1:5197',channel:'chrome'},
  webServer:{command:'npm run dev:web -- --port 5197',url:'http://127.0.0.1:5197',reuseExistingServer:false,timeout:30000}
});
