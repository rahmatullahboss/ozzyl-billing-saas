import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import { resolve } from 'node:path';

const qaApiPort=Number(process.env.API_PORT??8788);
const qaWebPort=Number(process.env.WEB_PORT??5175);
export default defineConfig(({command,mode})=>{
  // npm run build and Capacitor share the system-wide production default.
  // Explicit false stays a kill switch; the API still decides tenant access.
  const flags=['VITE_ENABLE_G07_CYCLE_COUNT','VITE_ENABLE_G08_PRODUCT_VARIANTS'] as const;
  const env=command==='build'?loadEnv(mode,resolve('web'),'VITE_'):{};
  const define=command==='build'?Object.fromEntries(flags.map(key=>[
    'import.meta.env.'+key,JSON.stringify(env[key]??'true')
  ])):{};
  return {
    plugins: [react()],
    root: 'web',
    define,
    server: {
      port: qaWebPort,
      strictPort: true,
      host: '127.0.0.1',
      proxy: { '/api': { target: 'http://127.0.0.1:'+qaApiPort, changeOrigin: false } }
    },
    build: { outDir: '../dist/web', emptyOutDir: true }
  };
});
