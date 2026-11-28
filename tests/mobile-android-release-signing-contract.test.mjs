import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const gradle=readFileSync(new URL('../android/app/build.gradle',import.meta.url),'utf8');
const ignored=readFileSync(new URL('../android/.gitignore',import.meta.url),'utf8');
const rootIgnored=readFileSync(new URL('../.gitignore',import.meta.url),'utf8');
const qa=readFileSync(new URL('../scripts/mobile-android-signing-disposable-qa.mjs',import.meta.url),'utf8');
test('Android release signs only with external keystore, not debug key or incomplete credentials',()=>{
 for(const field of [
  'OZZYL_ANDROID_RELEASE_KEYSTORE_PATH',
  'OZZYL_ANDROID_RELEASE_STORE_PASSWORD',
  'OZZYL_ANDROID_RELEASE_KEY_ALIAS',
  'OZZYL_ANDROID_RELEASE_KEY_PASSWORD'
 ])assert.ok(gradle.includes(field),'Required release signing input missing: '+field);
 assert.match(gradle,/verifyOzzylReleaseSigning/);
 assert.match(gradle,/OZZYL_RELEASE_SIGNING_INCOMPLETE/);
 assert.match(gradle,/OZZYL_RELEASE_SIGNING_KEYSTORE_MISSING/);
 assert.match(gradle,/signingConfig signingConfigs\.ozzylRelease/);
 assert.doesNotMatch(gradle,/signingConfig signingConfigs\.debug/);
 assert.match(ignored,/^\*\.jks$/m);
 assert.match(ignored,/^\*\.keystore$/m);
 assert.match(rootIgnored,/^\*\.jks$/m);
 assert.match(rootIgnored,/^\*\.keystore$/m);
 assert.match(gradle,/rootProject\.projectDir\.parentFile\.canonicalPath/);
 for(const marker of ['A00_ANDROID_SIGNING_DISPOSABLE_QA','productionSigningKeyUsed:false','apksigner','rmSync(tmp','if(existsSync(apk))rmSync(apk)'])
  assert.ok(qa.includes(marker),'Disposable signing QA cleanup/identity guard missing: '+marker);
});
