import {Capacitor,registerPlugin} from '@capacitor/core';
import {desktopBridge,isTauriDesktopRuntime} from './offline/tauri-bridge.js';
const OzzylNativeApi=registerPlugin<NativeRequestPlugin>('OzzylNativeApi');

/**
 * Android bundled-app API transport.
 * The production web app uses same-origin requests unchanged. Capacitor's
 * https://localhost cannot use their HttpOnly SameSite=Lax cookies across
 * origins, so Android uses native HTTP and Android's system cookie manager.
 *
 * No session token is read from document.cookie, localStorage or JavaScript.
 * Never change Fastify's Origin/CSRF or tenant restrictions to make mobile work.
 */
export const NATIVE_BILLING_API_ORIGIN='https://billing.ozzyl.com';
export function nativeApiUrl(input:string,webOrigin:string):string|null{
  if(!input.startsWith('/api/')||input.startsWith('//')||input.includes('\\'))return null;
  const local=new URL(input,webOrigin);
  if(local.origin!==webOrigin||!local.pathname.startsWith('/api/'))return null;
  return NATIVE_BILLING_API_ORIGIN+local.pathname+local.search;
}

type NativeRequestPlugin={request:NativeRequest};
type NativeRequest=(options:{
  url:string;method:string;headers:Record<string,string>;data?:unknown;
  responseType:'text';disableRedirects:true;
})=>Promise<{status:number;data:unknown;headers:Record<string,string>}>;

export async function nativeJsonApiFetch(
  input:string,options:RequestInit,webOrigin:string,
  send:NativeRequest
):Promise<Response>{
  const url=nativeApiUrl(input,webOrigin);
  if(!url)throw new Error('Unsupported native API URL');
  const method=(options.method??'GET').toUpperCase();
  if(!['GET','POST','PUT','PATCH','DELETE'].includes(method))throw new Error('Unsupported native HTTP method');
  const headers:Record<string,string>={};
  new Headers(options.headers).forEach((value,key)=>{headers[key]=value;});
  if(options.body!==undefined && options.body!==null && typeof options.body!=='string'){
    throw new Error('Native API supports JSON/text bodies only; use the web app for file uploads');
  }
  if(options.signal?.aborted)throw new DOMException('Request aborted','AbortError');
  const response=await send({
    url,method,headers,
    ...(options.body!==undefined&&options.body!==null?{data:options.body}:{}),
    responseType:'text',disableRedirects:true
  });
  if(options.signal?.aborted)throw new DOMException('Request aborted','AbortError');
  const kind=Object.entries(response.headers).find(([key])=>key.toLowerCase()==='content-type')?.[1]??'';
  // A native bridge must not reinterpret financial CSV/PDF/blob bytes as JSON.
  if(!kind.includes('json')&&!kind.startsWith('text/')){
    throw new Error('Native binary download is not supported yet. Use the web version for export.');
  }
  if(!Number.isInteger(response.status)||response.status<200||response.status>599){
    throw new Error('Invalid native API response status');
  }
  const text=[204,205,304].includes(response.status)?null:(typeof response.data==='string'?response.data:JSON.stringify(response.data??null));
  // Never forward Set-Cookie or any other potentially sensitive native header to web JS.
  return new Response(text,{status:response.status,headers:{'content-type':kind}});
}

/** Native app launches into login, while public website routes remain unchanged. */
export function nativeLaunchPath(pathname:string,hash:string,native:boolean):string|null{
  return native && !hash && (pathname==='/' || pathname==='/index.html')?'/login':null;
}
export function prepareNativeLaunchRoute():void{
  if(typeof window==='undefined')return;
  const native=Capacitor.isNativePlatform() || isTauriDesktopRuntime();
  const next=nativeLaunchPath(window.location.pathname,window.location.hash,native);
  if(next)window.history.replaceState(null,'',next);
}

let installed=false;
export function installNativeApiBridge():boolean{
  if(installed||typeof window==='undefined')return false;
  const isCapacitor=Capacitor.isNativePlatform()&&window.location.origin==='https://localhost';
  const isTauri=isTauriDesktopRuntime()&&(window.location.origin==='http://tauri.localhost'||window.location.origin==='https://tauri.localhost'||window.location.protocol==='tauri:');
  if(!isCapacitor&&!isTauri)return false;
  const priorFetch=window.fetch.bind(window);
  window.fetch=((input:RequestInfo|URL,options:RequestInit={})=>{
    if(typeof input!=='string'||!nativeApiUrl(input,window.location.origin)){
      return priorFetch(input,options);
    }
    return nativeJsonApiFetch(input,options,window.location.origin,
      args=>isTauri
        ? desktopBridge.apiRequest({
            url:args.url,
            method:args.method,
            headers:args.headers,
            ...(typeof args.data==='string'?{data:args.data}:{}),
          })
        : OzzylNativeApi.request(args));
  }) as typeof window.fetch;
  installed=true;
  return true;
}
