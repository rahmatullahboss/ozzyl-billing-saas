/**
 * Reproducible Ozzyl Billing brand assets from the approved icon/wordmark SVGs.
 * No third-party fonts or remote assets; safe to run on a clean checkout.
 */
import sharp from 'sharp';
import {readFile,writeFile,mkdir,readdir} from 'node:fs/promises';
import {existsSync} from 'node:fs';
import {join,dirname,resolve} from 'node:path';

const root=process.cwd();
const web=join(root,'web','public');
const android=join(root,'android','app','src','main','res');
const icon=await readFile(join(web,'branding','ozzyl-icon.svg'));
const wordmark=await readFile(join(web,'branding','ozzyl-wordmark.svg'));
const navy='#123944';
async function save(path,bytes){await mkdir(dirname(path),{recursive:true});await writeFile(path,bytes);}
function blank(size,color){return sharp({create:{width:size,height:size,channels:4,background:color}});}
async function renderIcon(size,options={}){
  const {padding=0,background={r:0,g:0,b:0,alpha:0}}=options;
  const box=Math.round(size*(1-padding*2));
  const png=await sharp(icon).resize(box,box,{fit:'contain'}).png().toBuffer();
  return blank(size,background).composite([{input:png,left:Math.floor((size-box)/2),top:Math.floor((size-box)/2)}]).png().toBuffer();
}
async function pngIco(sizes){
  const buffers=await Promise.all(sizes.map(async size=>({
    size,bytes:await renderIcon(size)
  })));
  const header=Buffer.alloc(6+16*buffers.length);
  header.writeUInt16LE(0,0);header.writeUInt16LE(1,2);header.writeUInt16LE(buffers.length,4);
  let offset=header.length;
  buffers.forEach(({size,bytes},i)=>{
    const at=6+i*16;
    header.writeUInt8(size===256?0:size,at);
    header.writeUInt8(size===256?0:size,at+1);
    header.writeUInt8(0,at+2);header.writeUInt8(0,at+3);
    header.writeUInt16LE(1,at+4);header.writeUInt16LE(32,at+6);
    header.writeUInt32LE(bytes.length,at+8);
    header.writeUInt32LE(offset,at+12);
    offset+=bytes.length;
  });
  return Buffer.concat([header,...buffers.map(x=>x.bytes)]);
}
await save(join(web,'favicon.ico'),await pngIco([16,32,48]));
for(const n of [16,32,48])await save(join(web,`favicon-${n}x${n}.png`),await renderIcon(n));
await save(join(web,'apple-touch-icon.png'),await renderIcon(180));
for(const n of [192,512])await save(join(web,`pwa-icon-${n}.png`),await renderIcon(n));
await save(join(web,'pwa-maskable-512.png'),await renderIcon(512,{padding:.17,background:navy}));
await save(join(web,'branding','ozzyl-icon-512.png'),await renderIcon(512));
await save(join(web,'branding','ozzyl-wordmark-1050.png'),await sharp(wordmark).png().toBuffer());

const socialBackground=blank(1200,'#f7fafd').extend({top:0,bottom:0,left:0,right:0});
const socialLogo=await sharp(wordmark).resize(940,234,{fit:'contain'}).png().toBuffer();
const og=await sharp({create:{width:1200,height:630,channels:4,background:'#f7fafd'}})
  .composite([{input:socialLogo,left:130,top:156}]).png().toBuffer();
await save(join(web,'images','ozzyl-billing-social-v2.png'),og);

// Adaptive foreground keeps the meaningful symbol within Android's safe center.
// Background is a single solid branded color so masks are predictable.
const hasAndroid=existsSync(join(root,'android','app','build.gradle'));
if(hasAndroid){
const densities={mdpi:48,hdpi:72,xhdpi:96,xxhdpi:144,xxxhdpi:192};
for(const [density,n] of Object.entries(densities)){
  const path=join(android,'mipmap-'+density);
  await save(join(path,'ic_launcher.png'),await renderIcon(n));
  await save(join(path,'ic_launcher_round.png'),await renderIcon(n));
  await save(join(path,'ic_launcher_foreground.png'),await renderIcon(n,{padding:.19,background:{r:0,g:0,b:0,alpha:0}}));
}
await save(join(android,'drawable','ozzyl_splash_icon.png'),await renderIcon(432,{padding:.23,background:{r:0,g:0,b:0,alpha:0}}));
// Replace generated Capacitor splash placeholders with branded, non-sensitive bitmaps.
const folders=(await readdir(android,{withFileTypes:true})).filter(entry=>entry.isDirectory()&&(entry.name==='drawable'||entry.name.startsWith('drawable-')));
for(const folder of folders){
  const path=join(android,folder.name,'splash.png');
  if(!existsSync(path))continue;
  const m=await sharp(path).metadata();
  const size=Math.min(m.width,m.height);
  const mark=await renderIcon(Math.max(64,Math.round(size*.31)),{padding:.08});
  const output=await sharp({create:{width:m.width,height:m.height,channels:4,background:navy}})
    .composite([{input:mark,left:Math.floor((m.width-Math.round(size*.31))/2),top:Math.floor((m.height-Math.round(size*.31))/2)}]).png().toBuffer();
  await save(path,output);
}
}
console.log(JSON.stringify({status:'BRAND_ASSETS_GENERATED',favicon:[16,32,48],pwa:[192,512],android:hasAndroid,social:'images/ozzyl-billing-social-v2.png'}));
