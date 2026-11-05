import assert from 'node:assert/strict';
import test from 'node:test';
import {THERMAL_DOTS,escPosRasterStrips} from '../web/escpos-raster.js';

test('58mm / 80mm raster widths match common ESC/POS dot widths',()=>{
  assert.equal(THERMAL_DOTS.POS58,384);
  assert.equal(THERMAL_DOTS.POS80,576);
});

test('raster packs dark pixels MSB first, transparent pixels as white, into safe strips',()=>{
  const data=new Uint8ClampedArray(10*3*4);
  // White base and transparent black pixels; pixel 0 and 9 of row 0 are black.
  for(let i=0;i<data.length;i+=4)data.set([255,255,255,255],i);
  data.set([0,0,0,255],0);
  data.set([0,0,0,255],9*4);
  data.set([0,0,0,0],(10+2)*4); // transparent does not print black
  data.set([0,0,0,255],(20+7)*4);
  const chunks=[...escPosRasterStrips({width:10,height:3,data},2)];
  assert.equal(chunks.length,2);
  assert.deepEqual(Array.from(chunks[0].slice(0,8)),[0x1d,0x76,0x30,0,2,0,2,0]);
  assert.equal(chunks[0].length,8+2*2);
  assert.equal(chunks[0][8],0x80);
  assert.equal(chunks[0][9],0x40);
  assert.equal(chunks[0][10],0);
  assert.equal(chunks[1][8],0x01);
});

test('raster rejects invalid dimensions and corrupt buffer',()=>{
  const data=new Uint8ClampedArray(8*1*4);
  assert.throws(()=>[...escPosRasterStrips({width:0,height:1,data})],/Invalid receipt raster dimensions/);
  assert.throws(()=>[...escPosRasterStrips({width:8,height:3,data})],/Invalid RGBA raster buffer/);
  assert.throws(()=>[...escPosRasterStrips({width:8,height:1,data},300)],/Invalid raster strip height/);
});
