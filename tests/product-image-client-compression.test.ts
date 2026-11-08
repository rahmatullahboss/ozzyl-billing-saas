import {test} from 'node:test';
import assert from 'node:assert/strict';
import {compressProductImage,fitProductImage,PRODUCT_IMAGE_UPLOAD_MAX_BYTES} from '../web/retail/client-image-compression.js';

test('browser WebP resizer preserves aspect ratio without upscaling',()=>{
  assert.deepEqual(fitProductImage(4000,3000,1024),{width:1024,height:768});
  assert.deepEqual(fitProductImage(3000,4000,512),{width:384,height:512});
  assert.deepEqual(fitProductImage(500,200,1024),{width:500,height:200});
  assert.throws(()=>fitProductImage(0,200,1024));
});

test('browser compression sends only recompressed WebP and never original bytes',async()=>{
  const previousBitmap=globalThis.createImageBitmap;
  const previousDocument=globalThis.document;
  const renderSizes:{width:number;height:number}[]=[];
  let closed=false;
  try {
    Object.defineProperty(globalThis,'createImageBitmap',{configurable:true,value:async()=>({
      width:2500,height:1500,close(){closed=true}
    })});
    const canvas={width:0,height:0,
      getContext:()=>({clearRect(){},drawImage(){renderSizes.push({width:canvas.width,height:canvas.height})}}),
      toBlob:(callback:(blob:Blob)=>void,mime:string)=>{
        assert.equal(mime,'image/webp');
        callback(new Blob([new Uint8Array(64000)],{type:'image/webp'}));
      }
    };
    Object.defineProperty(globalThis,'document',{configurable:true,value:{createElement:(name:string)=>{
      assert.equal(name,'canvas');return canvas;
    }}});
    const result=await compressProductImage(new File([new Uint8Array(2_000_000)],'product.png',{type:'image/png'}));
    assert.equal(result.type,'image/webp');
    assert.equal(result.name,'product.webp');
    assert.ok(result.size <= PRODUCT_IMAGE_UPLOAD_MAX_BYTES);
    assert.deepEqual(renderSizes[0],{width:1024,height:614});
    assert.equal(closed,true);
  }finally{
    Object.defineProperty(globalThis,'createImageBitmap',{configurable:true,value:previousBitmap});
    Object.defineProperty(globalThis,'document',{configurable:true,value:previousDocument});
  }
});

test('unsupported file types fail closed before decoding',async()=>{
  await assert.rejects(compressProductImage(new File(['<svg/>'],'evil.svg',{type:'image/svg+xml'})),/JPEG, PNG/);
});
