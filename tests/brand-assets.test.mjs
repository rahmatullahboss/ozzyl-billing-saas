import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,existsSync} from 'node:fs';
import sharp from 'sharp';

const root=new URL('../',import.meta.url);
const read=path=>readFileSync(new URL(path,root));
test('Ozzyl brand references exactly one canonical mark and wordmark',()=>{
  const page=read('web/index.html').toString();
  for(const href of ['/branding/ozzyl-icon.svg','/favicon.ico','/apple-touch-icon.png','/site.webmanifest','ozzyl-billing-social-v2.png']){
    assert.ok(page.includes(href),href);
  }
  const landing=read('web/LandingPage.tsx').toString();
  // Header, in-page product preview, and footer all use the approved wordmark.
  assert.equal((landing.match(/branding\/ozzyl-wordmark\.svg/g)||[]).length,3);
  assert.match(landing,/className="lp-demo-logo"><img[^>]+src="\/branding\/ozzyl-wordmark\.svg"/);
  for(const path of ['web/GuestInvoiceMaker.tsx','web/PlatformOnlyApp.tsx','web/SecureAuth.tsx','web/main.tsx']){
    assert.match(read(path).toString(),/className="ozzyl-wordmark" src="\/branding\/ozzyl-wordmark\.svg"/,path);
  }
});
test('favicon, iOS, PWA and share image have correct intrinsic dimensions',async()=>{
  const sizes={
    'web/public/favicon-16x16.png':[16,16],
    'web/public/favicon-32x32.png':[32,32],
    'web/public/apple-touch-icon.png':[180,180],
    'web/public/pwa-icon-192.png':[192,192],
    'web/public/pwa-icon-512.png':[512,512],
    'web/public/pwa-maskable-512.png':[512,512],
    'web/public/images/ozzyl-billing-social-v2.png':[1200,630]
  };
  for(const [path,expected] of Object.entries(sizes)){
    const {width,height}=await sharp(read(path)).metadata();
    assert.deepEqual([width,height],expected,path);
  }
});
test('PWA manifest uses brand icons and same-origin launch',()=>{
  const manifest=JSON.parse(read('web/public/site.webmanifest').toString());
  assert.equal(manifest.name,'Ozzyl Billing');
  assert.equal(manifest.start_url,'/');
  assert.equal(manifest.display,'standalone');
  assert.equal(manifest.icons.length,3);
  assert.ok(manifest.icons.every(icon=>existsSync(new URL('web/public'+icon.src,root))));
  assert.ok(manifest.icons.some(icon=>icon.purpose==='maskable'));
});
test('Android launcher and splash resources carry the same brand',{
  skip:!existsSync(new URL('android/app/build.gradle',root))
},async()=>{
  const base='android/app/src/main/res/';
  assert.ok(read(base+'values/ic_launcher_background.xml').toString().includes('#123944'));
  assert.ok(read(base+'values/styles.xml').toString().includes('ozzyl_splash_icon'));
  for(const [dpi,width] of Object.entries({mdpi:48,hdpi:72,xhdpi:96,xxhdpi:144,xxxhdpi:192})){
    const path=base+'mipmap-'+dpi+'/ic_launcher.png';
    const meta=await sharp(read(path)).metadata();
    assert.equal(meta.width,width,path);
    assert.equal(meta.height,width,path);
  }
});
