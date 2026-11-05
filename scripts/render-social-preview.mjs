import {readFile,mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {chromium} from '@playwright/test';

const input=resolve('scripts/og-social-preview.svg');
const output=resolve('web/public/images/ozzyl-billing-social-v1.png');
const svg=await readFile(input,'utf8');
const browser=await chromium.launch({channel:'chrome',headless:true});
try{
  const page=await browser.newPage({viewport:{width:1200,height:630},deviceScaleFactor:1});
  await page.setContent('<!doctype html><html lang="bn"><head><meta charset="utf-8"></head><body style="margin:0;padding:0;background:#f2faf6">'+svg+'</body></html>',{waitUntil:'load'});
  await page.evaluate(async()=>{await document.fonts.ready;});
  const png=await page.locator('svg').screenshot({type:'png',animations:'disabled'});
  if(png.subarray(1,4).toString('ascii')!=='PNG'||png.readUInt32BE(16)!==1200||png.readUInt32BE(20)!==630){
    throw new Error('Generated preview image must be 1200×630 PNG');
  }
  if(png.length>600_000)throw new Error('Social preview PNG too large: '+png.length);
  await mkdir(resolve('web/public/images'),{recursive:true});
  await writeFile(output,png);
  console.log(JSON.stringify({file:'web/public/images/ozzyl-billing-social-v1.png',width:1200,height:630,bytes:png.length}));
  await page.close();
}finally{await browser.close();}
