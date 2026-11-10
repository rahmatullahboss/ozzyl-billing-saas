import {test,expect} from '@playwright/test';

const imagePath='/images/ozzyl-billing-social-v2.png';
const publicImageUrl='https://billing.ozzyl.com'+imagePath+'?v=1';
const readMeta=(html:string,attribute:string,value:string)=>{
  const esc=attribute.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
  const matches=[...html.matchAll(/<meta\s+[^>]*>/g)].map(x=>x[0]);
  const found=matches.find(tag=>new RegExp('\\b'+esc+'="'+value.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')+'"').test(tag));
  return found?.match(/\bcontent="([^"]*)"/)?.[1]||null;
};

test('public landing metadata unfurls a 1200×630 image without running client JavaScript',async({request})=>{
  for(const path of ['/','/login','/signup']){
    const res=await request.get(path,{headers:{'user-agent':'facebookexternalhit/1.1'}});
    expect(res.ok()).toBe(true);
    const html=await res.text();
    expect(readMeta(html,'property','og:image')).toBe(publicImageUrl);
    expect(readMeta(html,'property','og:image:secure_url')).toBe(publicImageUrl);
    expect(readMeta(html,'property','og:image:width')).toBe('1200');
    expect(readMeta(html,'property','og:image:height')).toBe('630');
    expect(readMeta(html,'property','og:image:type')).toBe('image/png');
    expect(readMeta(html,'name','twitter:card')).toBe('summary_large_image');
    expect(readMeta(html,'name','twitter:image')).toBe(publicImageUrl);
    expect(readMeta(html,'property','og:description')).toContain('রসিদ');
  }
  const image=await request.get(imagePath,{headers:{'user-agent':'WhatsApp/2.26'}});
  expect(image.status()).toBe(200);
  expect(image.headers()['content-type']).toContain('image/png');
  const raw=await image.body();
  expect(raw.subarray(0,8)).toEqual(Buffer.from([137,80,78,71,13,10,26,10]));
  expect(raw.readUInt32BE(16)).toBe(1200);
  expect(raw.readUInt32BE(20)).toBe(630);
  // New optimized teal brand social image is smaller than old v1 but retains
  // exact 1200×630 PNG pixels for WhatsApp/Facebook unfurling.
  expect(raw.byteLength).toBeGreaterThan(20_000);
  expect(raw.byteLength).toBeLessThan(600_000);
  const head=await request.head(imagePath);
  expect(head.status()).toBe(200);
});
