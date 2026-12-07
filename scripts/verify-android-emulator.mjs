/**
 * Isolated Android emulator smoke. Never targets a real phone or production DB.
 * Requires the app's normal bundled Vite assets (run mobile:android:sync first).
 * Android instrumentation can exit 0 while reporting FAILURES, so parse test output.
 */
import {spawnSync} from 'node:child_process';
import {existsSync} from 'node:fs';
import {join} from 'node:path';

const cwd=process.cwd();
const device=process.env.OZZYL_ANDROID_QA_EMULATOR??'emulator-5560';
if(!/^emulator-[0-9]{4}$/.test(device))throw Error('Only an Android emulator ID is allowed');
const sdk=process.env.ANDROID_HOME??'/opt/android-sdk';
const adb=existsSync(join(sdk,'platform-tools','adb'))?join(sdk,'platform-tools','adb'):'adb';
const gradle=process.platform==='win32'?'gradlew.bat':'./gradlew';
const android=join(cwd,'android');
const appApk=join(android,'app/build/outputs/apk/debug/app-debug.apk');
const testApk=join(android,'app/build/outputs/apk/androidTest/debug/app-debug-androidTest.apk');

function command(file,args,options={}){
  const result=spawnSync(file,args,{cwd:options.cwd??cwd,encoding:'utf8',
    timeout:options.timeout??120000,maxBuffer:2*1024*1024,
    env:{...process.env,ANDROID_HOME:sdk,
      JAVA_HOME:process.env.JAVA_HOME??'/usr/lib/jvm/java-21-openjdk-amd64'}});
  if(result.error || result.status!==0)throw Error(
    'Android QA command failed: '+file+' '+args.join(' ')+'\n'+
    String(result.stderr??'').slice(-1000)+'\n'+String(result.stdout??'').slice(-1600)
  );
  return result.stdout??'';
}
function checkedInstrumentation(method){
  const name='com.ozzyl.billing.'+method;
  const output=command(adb,['-s',device,'shell','am','instrument','-w','-e','class',
    name,'com.ozzyl.billing.test/androidx.test.runner.AndroidJUnitRunner'],{timeout:60000});
  // ADB can return status 0 even when AndroidJUnitRunner reports FAILURES.
  if(!/\bOK \(1 test\)/.test(output) || /FAILURES!!!|There was [0-9]+ failure/.test(output))
    throw Error('Android instrumentation failed: '+name+'\n'+output.slice(-2200));
  console.log('PASS '+method);
}
const installed=command(adb,['devices','-l']);
if(!installed.split('\n').some(line=>line.startsWith(device+' ')&&/\sdevice\s/.test(line)))
  throw Error('Requested emulator is not connected: '+device);
command('node',['scripts/mobile-release-preflight.mjs']);
command(gradle,[':app:testDebugUnitTest','--tests','com.ozzyl.billing.OzzylApiPolicyTest',
  ':app:assembleDebug',':app:assembleDebugAndroidTest','--no-daemon'],{cwd:android,timeout:120000});
if(!existsSync(appApk)||!existsSync(testApk))throw Error('Android QA APKs are missing');
command(adb,['-s',device,'install','-r',appApk],{timeout:60000});
command(adb,['-s',device,'install','-r',testApk],{timeout:60000});
checkedInstrumentation('OzzylCookiePersistenceTest#storeFixture');
command(adb,['-s',device,'shell','am','force-stop','com.ozzyl.billing']);
command(adb,['-s',device,'shell','am','force-stop','com.ozzyl.billing.test']);
checkedInstrumentation('OzzylCookiePersistenceTest#persistedAfterRestart');
checkedInstrumentation('OzzylNativeSessionTransportTest#loginCookieMeLogoutAndExpiredSessionDoNotLeakTokens');
checkedInstrumentation('OzzylNativeShareTest#privateCachePdfHasGrantableUri');
checkedInstrumentation('OzzylUsbHostSmokeTest#usbHostManifestAndTransportAreAvailable');
checkedInstrumentation('OzzylUsbHostSmokeTest#bundledWebviewCallsNativeUsbDiscoveryWithoutAnAttachedPrinter');
checkedInstrumentation('OzzylCameraActivityTest#nativeCameraIsAboveProductListWithoutSoftwareKeyboard');
checkedInstrumentation('OzzylStartupUiTest#renderedLoginScreenAndPublicApiAreUsable');
checkedInstrumentation('OzzylStartupUiTest#bundledSystemwideInventoryHonorsOwnerAvailability');
checkedInstrumentation('OzzylGuestInvoiceUiTest#guestEditorDraftSurvivesWebviewRestartWithoutLogin');
checkedInstrumentation('OzzylGuestInvoiceUiTest#guestPrintAndShareRejectCallsOutsidePublicInvoiceRoute');
checkedInstrumentation('OzzylGuestInvoiceUiTest#savedPdfShareRequiresExplicitAndroidDocumentPicker');
console.log(JSON.stringify({status:'ANDROID_QA_PASS',device,policy:'JVM policy PASS',
  cookie:'2/2 restart instrumentation PASS',syntheticLogin:'1/1 native HTTPS round-trip PASS',
  webview:'1/1 login screen + read-only API PASS',inventory:'1/1 installed bundled catalog with synthetic API PASS',
  guestInvoice:'3/3 guest draft, route guard and SAF picker instrumentation PASS',
  note:'No merchant/real Fastify Android authentication, billing write, or physical printer was tested'}));
