import {test} from 'node:test';
import assert from 'node:assert/strict';
import {validateAndroidPackage,validateAndroidFileProvider} from '../scripts/mobile-release-preflight.mjs';

const safeManifest='<application android:allowBackup="false" android:usesCleartextTraffic="false">';
const safeConfig={appId:'com.ozzyl.billing',loggingBehavior:'none',android:{webContentsDebuggingEnabled:false}};
test('Android package requires local bundled assets and disabled backup/cleartext',()=>{
  assert.equal(validateAndroidPackage({...safeConfig,server:{hostname:'localhost',androidScheme:'https'},loggingBehavior:'none',android:{webContentsDebuggingEnabled:false}},safeManifest),true);
});
test('Android store release refuses remote live-preview WebView',()=>{
  assert.throws(()=>validateAndroidPackage({...safeConfig,server:{url:'https://billing.ozzyl.com'}},safeManifest),/remote WebView/);
});
test('Android store release refuses loose navigation, mixed content and cleartext',()=>{
  assert.throws(()=>validateAndroidPackage({...safeConfig,server:{allowNavigation:['evil.example']}},safeManifest),/allowNavigation/);
  assert.throws(()=>validateAndroidPackage({...safeConfig,server:{cleartext:true}},safeManifest),/cleartext WebView/);
  assert.throws(()=>validateAndroidPackage({...safeConfig,android:{allowMixedContent:true}},safeManifest),/mixed content/);
  assert.throws(()=>validateAndroidPackage(safeConfig,'<application android:allowBackup="true" android:usesCleartextTraffic="false">'),/backup/);
  assert.throws(()=>validateAndroidPackage(safeConfig,'<application android:allowBackup="false" android:usesCleartextTraffic="true">'),/cleartext Android/);
});
test('Android file sharing cannot read broad external paths',()=>{
  assert.equal(validateAndroidFileProvider('<paths><cache-path name="share" path="." /></paths>'),true);
  assert.throws(()=>validateAndroidFileProvider('<paths><external-path name="all" path="." /></paths>'),/broad Android FileProvider/);
  assert.throws(()=>validateAndroidFileProvider('<paths><root-path name="root" path="." /></paths>'),/broad Android FileProvider/);
  assert.throws(()=>validateAndroidFileProvider('<paths/>'),/private PDF sharing cache/);
});
test('Android package suppresses payload logs and WebView remote debugging',()=>{
  assert.throws(()=>validateAndroidPackage({...safeConfig,loggingBehavior:'debug'},safeManifest),/native\/JavaScript logging/);
  assert.throws(()=>validateAndroidPackage({...safeConfig,android:{webContentsDebuggingEnabled:true}},safeManifest),/WebView debugging/);
});
