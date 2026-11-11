/** CP82 Dealer route classification — explicit only, never a permission grant.
 * The merchant app, billing, barcode listener and signed-in POS /app paths stay
 * unchanged; private Dealer information always needs /api/dealer/me.
 */
export type DealerRouteKind='public'|'login'|'portal'|null;
const publicPages=new Set([
  '/dealers','/dealers/apply','/dealers/terms',
  '/about','/security','/contact','/privacy','/terms','/refund-policy'
]);
export function dealerRouteKind(pathname:string):DealerRouteKind {
  // Do not canonicalize %2f, query, dot-segments or backslashes to privileged
  // paths. The browser-supplied pathname is already URL-decoded only by the host.
  if(!pathname.startsWith('/')||pathname.includes('\\')||pathname.includes('%')||
     pathname.includes('?')||pathname.includes('#'))return null;
  const path=pathname.replace(/\/+$/,'')||'/';
  if(publicPages.has(path))return 'public';
  if(path==='/dealer/login')return 'login';
  if(path==='/dealer'||path.startsWith('/dealer/'))return 'portal';
  return null;
}
