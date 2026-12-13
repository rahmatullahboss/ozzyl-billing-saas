import {commerceDeploymentEnabled} from '../../shared/commerce-capability-policy.js';
/**
 * Browser URL contract for the authenticated billing app.
 * Keep these URLs client-side; Fastify serves the same SPA index for /app/*.
 * No session, cart or personal data is ever encoded into browser history.
 */
export const appViews=[
  'dashboard','billing','orders','branch-pickup','today','shifts','reports','expenses','purchases',
  'customers','staff','catalog','online-store','warranty','emi','stock','branches','audit','branding','instant-print','settings','restaurant','platform'
] as const;
export type AppView=typeof appViews[number];

export function appPath(view:AppView):string{return '/app/'+view;}

export function appViewFromPath(pathname:string):AppView|null{
  // Platform Admin canonical routes live outside /app. Preserve them after
  // authenticated refresh instead of redirecting mixed Owner/Admin to Billing.
  if(/^\/platform(?:\/(?:dealers|medicines))?\/?$/.test(pathname))return 'platform';
  const match=/^\/app\/([a-z-]+)\/?$/.exec(pathname);
  return match&&appViews.includes(match[1] as AppView)?match[1] as AppView:null;
}

const ownerViews=new Set<AppView>([
  'dashboard','orders','reports','expenses','purchases','staff',
  'catalog','online-store','warranty','emi','stock','audit','branding','restaurant'
]);
export function canOpenAppView(view:AppView,role:'OWNER'|'CASHIER'|null,isPlatformAdmin:boolean):boolean{
  if(view==='emi'&&!commerceDeploymentEnabled('INSTALLMENTS','web',import.meta.env))return false;
  if(view==='platform')return isPlatformAdmin;
  if((view==='branches'||view==='branch-pickup')&&import.meta.env.VITE_G16_BRANCH_UI_ENABLED!=='true')return false;
  if(view==='branch-pickup')return role==='CASHIER';
  if(!role)return false;
  if(ownerViews.has(view))return role==='OWNER';
  return true;
}
