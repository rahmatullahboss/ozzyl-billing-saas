import {test} from 'node:test';
import assert from 'node:assert/strict';
import {validateAndroidPackage} from '../scripts/mobile-release-preflight.mjs';

const safeManifest='<application android:allowBackup="false" android:usesCleartextTraffic="false">';
test('Android package requires local bundled assets and disabled backup/cleartext',()=>{
  assert.equal(validateAndroidPackage({appId:'com.ozzyl.billing',server:{hostname:'localhost',androidScheme:'https'}},safeManifest),true);
});
test('Android store release refuses remote live-preview WebView',()=>{
  assert.throws(()=>validateAndroidPackage({appId:'com.ozzyl.billing',server:{url:'https://billing.ozzyl.com'}},safeManifest),/remote WebView/);
});
test('Android store release refuses loose navigation, mixed content and cleartext',()=>{
  assert.throws(()=>validateAndroidPackage({appId:'com.ozzyl.billing',server:{allowNavigation:['evil.example']}},safeManifest),/allowNavigation/);
  assert.throws(()=>validateAndroidPackage({appId:'com.ozzyl.billing',server:{cleartext:true}},safeManifest),/cleartext WebView/);
  assert.throws(()=>validateAndroidPackage({appId:'com.ozzyl.billing',android:{allowMixedContent:true}},safeManifest),/mixed content/);
  assert.throws(()=>validateAndroidPackage({appId:'com.ozzyl.billing'},'<application android:allowBackup="true" android:usesCleartextTraffic="false">'),/backup/);
  assert.throws(()=>validateAndroidPackage({appId:'com.ozzyl.billing'},'<application android:allowBackup="false" android:usesCleartextTraffic="true">'),/cleartext Android/);
});
