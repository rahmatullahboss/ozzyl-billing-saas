/** One explicitly selected shop, both inventory modules, no preference writes. */
const uuid=/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/;
export const buildArgs=['--build-arg','VITE_ENABLE_G07_CYCLE_COUNT=true',
 '--build-arg','VITE_ENABLE_G08_PRODUCT_VARIANTS=true'];
export function selectedPilot(env){
 const shopId=env.OZZYL_OPS01_PILOT_SHOP_UUID;
 const slug=env.OZZYL_OPS01_PILOT_SHOP_SLUG;
 if(!shopId&&!slug)return null;
 if(typeof shopId!=='string'||!uuid.test(shopId)||
    typeof slug!=='string'||!/^[a-z0-9][a-z0-9-]{0,119}$/.test(slug))
  throw Error('PILOT_REQUIRES_ONE_EXACT_SHOP_UUID_AND_SLUG');
 if(env.OZZYL_OPS01_PILOT_OWNER_APPROVED!=='YES')
  throw Error('PILOT_SHOP_OWNER_SELECTION_NOT_CONFIRMED');
 return {shopId,slug};
}
export function pilotEnvironment(shopId){
 if(typeof shopId!=='string'||!uuid.test(shopId))throw Error('INVALID_PILOT_SHOP_UUID');
 return {ENABLE_G07_CYCLE_COUNT:'true',ENABLE_G08_PRODUCT_VARIANTS:'true',
   OZZYL_G07_PILOT_SHOPS:shopId,OZZYL_G08_PILOT_SHOPS:shopId};
}
export function expectedCompose(previous,image,shopId){
 if(previous?.name!=='ozzyl-billing'||!previous?.services?.app?.environment||
    !/^ozzyl-billing:ops01-g07g08-pilot-[a-f0-9]{12}$/.test(image))
  throw Error('INVALID_BASE_COMPOSE_OR_IMAGE');
 const result=structuredClone(previous);
 result.services.app.image=image;
 Object.assign(result.services.app.environment,pilotEnvironment(shopId));
 return result;
}
export function pilotOverlay(image,shopId){
 if(!/^ozzyl-billing:ops01-g07g08-pilot-[a-f0-9]{12}$/.test(image))
  throw Error('INVALID_PILOT_IMAGE');
 const flags=pilotEnvironment(shopId);
 return '# Bounded OPS01 pilot. Owner preference stays OFF until explicit authenticated opt-in.\n'+
 'services:\n  app:\n    image: '+JSON.stringify(image)+'\n    environment:\n'+
 Object.entries(flags).map(([k,v])=>'      '+k+': '+JSON.stringify(v)+'\n').join('');
}
export function qaEligible(row){
 return row?.activeOwner===true&&row?.activeCashier===true&&row?.activeSubscription===true&&
    row?.invoiceCount===0&&row?.productCount===0&&row?.stockMovementCount===0&&
    row?.preferenceCount===0;
}
