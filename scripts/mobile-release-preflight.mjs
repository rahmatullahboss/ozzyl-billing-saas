/**
 * Prevent accidentally publishing an Android APK/AAB that remotely executes
 * live website JS in a privileged Capacitor WebView.
 *
 * This is a source/packaging guard only, NOT a merchant acceptance certificate.
 */
import {readFileSync,existsSync} from 'node:fs';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

export function validateAndroidPackage(config,manifest){
  if(config.appId!=='com.ozzyl.billing')throw Error('Unexpected Android app ID');
  if(config.server?.url)throw Error('Release forbidden: remote WebView server.url configured');
  if(config.server?.allowNavigation?.length)throw Error('Release forbidden: WebView allowNavigation overrides');
  if(config.server?.cleartext===true)throw Error('Release forbidden: cleartext WebView');
  if(config.android?.allowMixedContent===true)throw Error('Release forbidden: mixed content');
  if(config.loggingBehavior!=='none' || (config.android?.loggingBehavior && config.android.loggingBehavior!=='none'))
    throw Error('Release forbidden: Android native/JavaScript logging');
  if(config.android?.webContentsDebuggingEnabled!==false)
    throw Error('Release forbidden: Android WebView debugging');
  if(!manifest.includes('android:allowBackup="false"'))throw Error('Release forbidden: Android data backup is enabled');
  if(!manifest.includes('android:usesCleartextTraffic="false"'))throw Error('Release forbidden: cleartext Android network');
  return true;
}

export function validateAndroidFileProvider(xml){
  if(/<(?:external-path|external-files-path|root-path)\b/.test(xml))
    throw Error('Release forbidden: broad Android FileProvider path');
  if(!/<cache-path\b[^>]*path="\."/.test(xml))
    throw Error('Release forbidden: private PDF sharing cache not configured');
  return true;
}

export function releasePreflight(projectRoot){
  const configPath=resolve(projectRoot,'android/app/src/main/assets/capacitor.config.json');
  const manifestPath=resolve(projectRoot,'android/app/src/main/AndroidManifest.xml');
  const indexPath=resolve(projectRoot,'android/app/src/main/assets/public/index.html');
  const sharePaths=resolve(projectRoot,'android/app/src/main/res/xml/file_paths.xml');
  for(const path of [configPath,manifestPath,indexPath,sharePaths]){
    if(!existsSync(path))throw Error('Release asset missing: '+path);
  }
  validateAndroidPackage(
    JSON.parse(readFileSync(configPath,'utf8')),
    readFileSync(manifestPath,'utf8')
  );
  validateAndroidFileProvider(readFileSync(sharePaths,'utf8'));
  if(!readFileSync(indexPath,'utf8').includes('<div id="root"></div>')){
    throw Error('Release asset missing React root');
  }
  return {status:'PACKAGE_CONFIG_PASS',note:'This does not certify native authentication, printers or merchant UAT'};
}
if(process.argv[1] && resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  try{console.log(JSON.stringify(releasePreflight(process.cwd())));}
  catch(error){console.error(error.message);process.exitCode=1;}
}
