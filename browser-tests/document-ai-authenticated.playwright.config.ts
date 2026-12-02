import {defineConfig,devices} from '@playwright/test';
import {randomBytes} from 'node:crypto';

if(process.env.NODE_ENV!=='test') throw new Error('Document AI browser QA requires NODE_ENV=test');
// The API server gets its own shell marker below; the browser test worker must also
// receive the explicit marker before it can seed synthetic users in the disposable DB.
process.env.OZZYL_OCR_AUTH_QA='isolated-pg18';

export default defineConfig({
  testDir:'.',testMatch:'document-ai-authenticated.spec.ts',
  timeout:75000,expect:{timeout:15000},workers:1,retries:0,
  reporter:[['list']],
  use:{baseURL:'http://127.0.0.1:15866',trace:'retain-on-failure'},
  projects:[{name:'authenticated-original-app',use:{...devices['Desktop Chrome'],channel:'chrome'}}],
  webServer:[
    {cwd:process.cwd(),command:'OZZYL_OCR_AUTH_QA=isolated-pg18 API_PORT=18868 API_HOST=127.0.0.1 APP_ORIGIN=http://127.0.0.1:15866 POS_DOCUMENT_AI_URL=http://127.0.0.1:8798 node --import tsx browser-tests/document-ai-authenticated-server.ts',
      env:{POS_DOCUMENT_AI_TOKEN:randomBytes(32).toString('hex')},
      url:'http://127.0.0.1:18868/api/health',timeout:60000,reuseExistingServer:false},
    {cwd:process.cwd(),command:'WEB_PORT=15866 API_PORT=18868 npm run dev:web',
      url:'http://127.0.0.1:15866/',timeout:45000,reuseExistingServer:false}
  ]
});
