import type {CapacitorConfig} from '@capacitor/cli';

/**
 * The Android app normally uses its signed, bundled Vite assets.
 * Online same-origin testing is explicitly opt-in for INTERNAL debug builds
 * while native session / API compatibility is being certified.
 *
 * DO NOT ship an APK/AAB built with OZZYL_ANDROID_LIVE_PREVIEW enabled.
 * Capacitor's server.url is intended for development, not store releases.
 */
const internalPreview=process.env.OZZYL_ANDROID_LIVE_PREVIEW==='INTERNAL_ONLY';
if(internalPreview && process.env.NODE_ENV==='production'){
  throw new Error('Remote WebView preview is forbidden for a production Capacitor build');
}
const config:CapacitorConfig={
  appId:'com.ozzyl.billing',
  appName:'Ozzyl Billing',
  webDir:'dist/web',
  // Keep API payloads and customer data out of Android Logcat, including debug APKs.
  loggingBehavior:'none',
  server:{
    androidScheme:'https',
    hostname:'localhost',
    ...(internalPreview?{url:'https://billing.ozzyl.com'}:{})
  },
  android:{allowMixedContent:false,webContentsDebuggingEnabled:false}
};
export default config;
