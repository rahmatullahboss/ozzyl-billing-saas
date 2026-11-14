import {test} from 'node:test';
import assert from 'node:assert/strict';
import {defaultLabelOptions,labelFit,labelSymbol,printJobHtml,renderLabel,type LabelProduct} from '../src/labels.js';
const a:LabelProduct={id:'aaaa',name:'মিনারেল ওয়াটার',sku:'WATER1',unitPriceMinor:3500,barcodeCode:'O100001',trackStock:true,stockOnHand:6};
const b:LabelProduct={...a,id:'bbbb',name:'বিস্কুট',barcodeCode:'O100002',stockOnHand:10};
test('Code 128: stable data, vector modules, quiet zones, 203/300 DPI and strict internal identity',()=>{
  for(const dpi of [203,300] as const){
    const sym=labelSymbol(a.barcodeCode,'CODE128',dpi);
    assert.equal(sym.quietZoneModules,10);
    assert.match(sym.svg,/shape-rendering="crispEdges"/);
    assert.match(sym.svg,/#000000/);
    assert.equal(sym.svg,labelSymbol(a.barcodeCode,'CODE128',dpi).svg);
    assert.equal(dpi===203?2:3,Math.round(sym.moduleMm*dpi/25.4));
    assert.ok(sym.widthMm<38-2);
    assert.ok(sym.heightMm>=10);
  }
  assert.throws(()=>labelSymbol('https://example.com/private','CODE128',203));
  assert.throws(()=>labelSymbol('some-uuid','CODE128',203));
});
test('QR has four-module white border and compact ID only',()=>{
  const sym=labelSymbol(a.barcodeCode,'QR',203);
  assert.equal(sym.quietZoneModules,4);
  assert.match(sym.svg,/rect width="100%" height="100%" fill="#ffffff"/);
  assert.match(sym.svg,/fill="#000000"/);
  assert.ok(sym.widthMm<38);
});
test('38×25: six real-size copies do not create unit identity or stock movement',()=>{
  const opts={...defaultLabelOptions};
  assert.ok(labelFit(a,opts).fits);
  const html=printJobHtml([{product:a,copies:6}],opts);
  assert.match(html,/@page\{size:38mm 25mm;margin:0\}/);
  assert.equal((html.match(/class="label"/g)||[]).length,6);
  assert.equal((html.match(/O100001/g)||[]).length,6);
  assert.equal(a.stockOnHand,6);
  assert.ok(!html.includes(a.id));
  assert.match(html,/shape-rendering="crispEdges"/);
  assert.equal((html.match(/class="product-price">Tk 35\.00/g)||[]).length,6);
  assert.doesNotMatch(html,/class="product-price">৳/);
});
test('50×30 custom: ten labels, batch 6+10 and large 100×50',()=>{
  const opts={...defaultLabelOptions,widthMm:50,heightMm:30};
  assert.ok(labelFit(a,opts).fits);
  const single=printJobHtml([{product:b,copies:10}],opts);
  assert.equal((single.match(/class="label"/g)||[]).length,10);
  assert.match(single,/@page\{size:50mm 30mm;margin:0\}/);
  const batch=printJobHtml([{product:a,copies:6},{product:b,copies:10}],opts);
  assert.equal((batch.match(/class="label"/g)||[]).length,16);
  assert.equal((batch.match(/O100001/g)||[]).length,6);
  assert.equal((batch.match(/O100002/g)||[]).length,10);
  const large=printJobHtml([{product:a,copies:1}],{...opts,widthMm:100,heightMm:50});
  assert.match(large,/@page\{size:100mm 50mm;margin:0\}/);
});
test('Saved printer choices control displayed SKU, price and barcode without altering product identity',()=>{
  const options={...defaultLabelOptions,widthMm:50,heightMm:30,dpi:300 as const,
    showTitle:false,showPrice:false,showSku:true};
  const html=printJobHtml([{product:a,copies:2}],options);
  assert.match(html,/SKU: WATER1/);
  assert.doesNotMatch(html,/class="product-title"/);
  assert.doesNotMatch(html,/class="product-price"/);
  assert.equal((html.match(/O100001/g)||[]).length,2);
  assert.equal(a.stockOnHand,6);
  assert.ok(labelFit(a,{...options,kind:'QR',showPrice:false}).fits);
});
test('Native EAN/UPC label symbologies only encode real checksum-valid product codes',()=>{
  const product={...a,manufacturerBarcodes:['4006381333931','96385074','036000291452']};
  for(const [kind,code] of [['EAN13','4006381333931'],['EAN8','96385074'],['UPCA','036000291452']] as const){
    const opts={...defaultLabelOptions,kind};
    const symbol=labelSymbol(code,kind,203);
    assert.equal(symbol.quietZoneModules,10);
    assert.ok(labelFit(product,opts).fits);
    assert.match(renderLabel(product,opts),new RegExp(code));
  }
  assert.throws(()=>labelFit(a,{...defaultLabelOptions,kind:'EAN13'}),/বারকোড নেই/);
  assert.throws(()=>labelSymbol('4006381333932','EAN13',203),/চেক ডিজিট/);
});
test('No clipping or barcode squeezing: warns about impossible widths, validates grids',()=>{
  assert.ok(!labelFit(a,{...defaultLabelOptions,widthMm:20,marginMm:2}).fits);
  assert.throws(()=>printJobHtml([{product:a,copies:6}],{...defaultLabelOptions,widthMm:20,marginMm:2}),/বড় লেবেল/);
  assert.throws(()=>printJobHtml([{product:a,copies:1}],{...defaultLabelOptions,widthMm:200}),/প্রস্থ/);
  assert.throws(()=>printJobHtml([{product:a,copies:1}],{...defaultLabelOptions,pageFormat:'ROLL',columns:2}),/এক কলাম/);
  const a4=printJobHtml([{product:a,copies:16},{product:b,copies:10}],{...defaultLabelOptions,pageFormat:'A4',columns:4,widthMm:38,heightMm:25});
  assert.match(a4,/@page\{size:A4;margin:0\}/);
  assert.match(a4,/grid-template-columns:repeat\(4,38mm\)/);
  assert.equal((a4.match(/class="label"/g)||[]).length,26);
});

