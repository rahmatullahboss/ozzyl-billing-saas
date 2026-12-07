/** Verify owner-extensible Android release signing with a disposable QA key.
 * No real signing material, no merchant claims, no lasting release APK.
 */
import assert from 'node:assert/strict';
import {mkdtempSync,existsSync,statSync,rmSync,readdirSync} from 'node:fs';
import {tmpdir,hostname} from 'node:os';
import {join,resolve} from 'node:path';
import {randomBytes} from 'node:crypto';
import {spawnSync} from 'node:child_process';

assert.equal(process.env.A00_ANDROID_SIGNING_DISPOSABLE_QA,'YES');
assert.equal(process.env.NODE_ENV,'test');
// The managed pcare terminal sets CI=1 even for local-only QA.
assert.equal(hostname(),'pcare');
assert.ok(!process.env.CODESPACES&&!process.env.GITHUB_ACTIONS);
for(const name of ['OZZYL_ANDROID_RELEASE_KEYSTORE_PATH','OZZYL_ANDROID_RELEASE_STORE_PASSWORD',
 'OZZYL_ANDROID_RELEASE_KEY_ALIAS','OZZYL_ANDROID_RELEASE_KEY_PASSWORD'])
 assert.ok(!process.env[name],'Owner signing environment must not be used in disposable QA');
const root=resolve(new URL('..',import.meta.url).pathname);
const android=join(root,'android');
const apk=join(android,'app/build/outputs/apk/release/app-release.apk');
assert.equal(existsSync(apk),false,'Refuse to overwrite an existing release artifact');
const java=process.env.JAVA_HOME??'/usr/lib/jvm/java-21-openjdk-amd64';
const sdk=process.env.ANDROID_HOME??'/opt/android-sdk';
const keytool=join(java,'bin','keytool');
const versions=readdirSync(join(sdk,'build-tools')).sort().reverse();
const apksigner=versions.map(v=>join(sdk,'build-tools',v,'apksigner')).find(existsSync);
assert.ok(existsSync(keytool)&&apksigner,'Local QA Java keytool/apksigner missing');
const tmp=mkdtempSync(join(tmpdir(),'ozzyl-android-signing-qa-'));
const keystore=join(tmp,'disposable-qa-only.jks');
const password=randomBytes(22).toString('hex');
const alias='ozzyl-disposable-qa';
let createdApk=false;
function run(file,args,options={}){
 const result=spawnSync(file,args,{cwd:options.cwd??root,env:options.env??process.env,
  encoding:'utf8',timeout:options.timeout??40000,maxBuffer:4*1024*1024});
 if(result.status!==0||result.error)
  throw Error('ANDROID_SIGNING_QA_COMMAND_FAILED '+(options.label??'step')+' status '+result.status+
   ' '+String(result.stderr??result.stdout??result.error).replaceAll(tmp,'[DISPOSABLE_KEY_DIR]').slice(-2200));
}
try {
 run(keytool,['-genkeypair','-alias',alias,'-keyalg','RSA','-keysize','2048',
  '-validity','1','-dname','CN=Disposable QA,OU=Ozzyl Test,O=No Production,C=BD',
  '-keystore',keystore,'-storetype','PKCS12','-storepass',password,'-keypass',password,'-noprompt'],
  {label:'create ephemeral QA key'});
 const env={...process.env,ANDROID_HOME:sdk,JAVA_HOME:java,
  OZZYL_ANDROID_RELEASE_KEYSTORE_PATH:keystore,
  OZZYL_ANDROID_RELEASE_STORE_PASSWORD:password,
  OZZYL_ANDROID_RELEASE_KEY_ALIAS:alias,
  OZZYL_ANDROID_RELEASE_KEY_PASSWORD:password};
 run('./gradlew',[':app:assembleRelease','--offline','--no-daemon','--max-workers=2'],{cwd:android,env,timeout:105000,label:'signed QA release compile'});
 createdApk=existsSync(apk);
 assert.ok(createdApk&&statSync(apk).size>100000,'QA signed release APK missing');
 run(apksigner,['verify','--verbose','--print-certs',apk],{label:'actual signed APK verification'});
 console.log('A00_ANDROID_DISPOSABLE_RELEASE_SIGNER_PASS '+JSON.stringify({
  ephemeralKeystore:true,apkSignatureVerified:true,appId:'com.ozzyl.billing',
  deviceCertified:false,productionSigningKeyUsed:false,
  productionArtifactRetained:false}));
}finally{
 if(existsSync(apk))rmSync(apk);
 rmSync(tmp,{recursive:true,force:true});
}
