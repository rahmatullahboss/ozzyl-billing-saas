/** G12 shared Web/Capacitor HTTP-client proof in two independent Chromium contexts.
 * Synthetic browser API only; real PostgreSQL/RLS is tested separately.
 * No real account, invoice, payment or production request.
 */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {createServer} from 'vite';
import {join} from 'node:path';
import {createServer as makeNetServer} from 'node:net';
import {chromium} from '@playwright/test';

const shop=randomUUID(),cashierA=randomUUID(),cashierB=randomUUID();
const product=randomUUID(),draftId=randomUUID();
const url=(id)=>'/api/shops/'+shop+'/held-carts'+(id?'/'+id:'');
const editor=(name='Device A')=>({
  rows:[{id:randomUUID(),description:name,quantity:'1',price:'10.00',productId:product}],
  customer:{name:'Synthetic Customer',phone:'01712345678',address:''},
  discountMode:'NONE',discountValue:'',method:'CASH'
});
const valid=(owner,id,body,revision=1,created=new Date())=>({
  shopId:shop,id,ownerUserId:owner,revision,editor:body,
  createdAt:created.toISOString(),updatedAt:new Date().toISOString(),
  expiresAt:new Date(created.getTime()+7*86400000).toISOString(),
  financialState:'DRAFT_ONLY',postingAllowed:false
});
async function port(){return new Promise((ok,fail)=>{
  const net=makeNetServer();net.once('error',fail);
  net.listen(0,'127.0.0.1',()=>{const n=net.address();net.close(e=>e?fail(e):ok(n.port));});
});}

test('G12 two-device CAS, foreign cashier isolation, expiry and reprice never bill',async()=>{
  const webPort=await port(),vite=await createServer({
    configFile:join(process.cwd(),'vite.config.ts'),
    server:{host:'127.0.0.1',port:webPort,strictPort:true,proxy:{}}
  });
  let browser,posts=0;
  const data=new Map();
  const respond=(status,body)=>({status,contentType:'application/json',
    headers:{'cache-control':'private, no-store'},body:JSON.stringify(body)});
  const bind=async(page,identity)=>{
    await page.route('**/g12-agent06-test',r=>r.fulfill({
      status:200,contentType:'text/html',
      body:'<!doctype html><html><body><main id="qa">G12 Browser QA</main></body></html>'
    }));
    await page.route('**/api/shops/**',async route=>{
      const req=route.request(),pathname=new URL(req.url()).pathname;
      if(!pathname.startsWith(url()))return route.fulfill(respond(404,{code:'NOT_FOUND'}));
      if(pathname.includes('/bills'))posts++;
      const method=req.method(),segments=pathname.slice(url().length).split('/').filter(Boolean);
      const id=segments[0],item=id?data.get(id):null;
      const notFound=()=>route.fulfill(respond(404,{code:'DRAFT_NOT_FOUND'}));
      if(method==='GET'&&!id){
        return route.fulfill(respond(200,{
          drafts:[...data.values()].filter(d=>d.ownerUserId===identity&&new Date(d.expiresAt)>new Date()),
          financialState:'DRAFT_ONLY',postingAllowed:false
        }));
      }
      if(method==='POST'&&!id){
        const body=JSON.parse(req.postData()??'{}'),prior=data.get(body.id);
        if(prior){
          if(prior.ownerUserId!==identity||JSON.stringify(prior.editor)!==JSON.stringify(body.editor))
            return route.fulfill(respond(409,{code:'DRAFT_ID_COLLISION'}));
          return route.fulfill(respond(200,{draft:prior,replayed:true}));
        }
        const row=valid(identity,body.id,body.editor);
        data.set(body.id,row);return route.fulfill(respond(201,{draft:row,replayed:false}));
      }
      if(!item||item.ownerUserId!==identity)return notFound();
      if(new Date(item.expiresAt)<=new Date())return notFound();
      if(method==='GET'&&segments[1]==='restore-review'){
        return route.fulfill(respond(200,{draft:item,products:[{
          shopId:shop,id:product,name:'Synthetic product',active:true,
          unitCode:'PCS',unitPriceMinor:1200,trackStock:true,
          stockOnHand:1,reservedPieces:1,availableBaseUnits:0
        }],review:{postingAllowed:false,requiresFreshCheckoutQuote:true,
          issues:[{code:'PRICE_CHANGED',rowId:item.editor.rows[0].id},
            {code:'STOCK_SHORTAGE',rowId:item.editor.rows[0].id,productId:product},
            {code:'CHECKOUT_SERVER_QUOTE_REQUIRED'}]}}));
      }
      if(method==='GET'&&segments.length===1)
        return route.fulfill(respond(200,{draft:item}));
      const payload=JSON.parse(req.postData()??'{}');
      if(payload.expectedRevision!==item.revision)
        return route.fulfill(respond(409,{code:'DRAFT_STALE_VERSION'}));
      if(method==='PUT'){
        const next={...item,editor:payload.editor,revision:item.revision+1,
          updatedAt:new Date().toISOString()};
        data.set(id,next);return route.fulfill(respond(200,{draft:next}));
      }
      if(method==='DELETE'){
        data.delete(id);return route.fulfill(respond(200,{
          discarded:true,draftId:id,revision:item.revision
        }));
      }
      return route.fulfill(respond(405,{code:'METHOD_NOT_ALLOWED'}));
    });
    await page.goto('http://127.0.0.1:'+webPort+'/g12-agent06-test');
    await page.evaluate(async()=>{
      const {createHeldCartClient}=await import('/web/commerce/durable-held-cart-client.ts');
      window.held=createHeldCartClient();
    });
  };
  try{
    await vite.listen();
    browser=await chromium.launch({channel:'chrome',headless:true});
    const context=await browser.newContext({viewport:{width:390,height:844}});
    const a=await context.newPage(),second=await context.newPage(),b=await context.newPage();
    await bind(a,cashierA);await bind(second,cashierA);await bind(b,cashierB);
    const original=editor();
    const created=await a.evaluate(({shop,draftId,original})=>
      window.held.create(shop,draftId,original),{shop,draftId,original});
    assert.equal(created.draft.revision,1);
    const a2=await second.evaluate(shop=>window.held.list(shop),shop);
    const foreign=await b.evaluate(shop=>window.held.list(shop),shop);
    assert.equal(a2.length,1);assert.equal(foreign.length,0);
    const foreignGet=await b.evaluate(async ({shop,draftId})=>{
      try{await window.held.get(shop,draftId);return 'LEAK';}
      catch(e){return e.kind;}
    },{shop,draftId});
    assert.equal(foreignGet,'NOT_FOUND');
    const [v1,v2]=await Promise.all([
      a.evaluate(({shop,draftId,body})=>
        window.held.update(shop,draftId,1,body).then(x=>x.revision).catch(e=>e.kind),
        {shop,draftId,body:editor('Device One')}),
      second.evaluate(({shop,draftId,body})=>
        window.held.update(shop,draftId,1,body).then(x=>x.revision).catch(e=>e.kind),
        {shop,draftId,body:editor('Device Two')})
    ]);
    assert.equal([v1,v2].filter(x=>x===2).length,1);
    assert.equal([v1,v2].filter(x=>x==='STALE_VERSION').length,1);
    const checked=await a.evaluate(({shop,draftId})=>window.held.restore(shop,draftId),
      {shop,draftId});
    assert.equal(checked.review.postingAllowed,false);
    assert.ok(checked.review.issues.some(x=>x.code==='PRICE_CHANGED'));
    assert.ok(checked.review.issues.some(x=>x.code==='STOCK_SHORTAGE'));
    data.get(draftId).expiresAt='2020-01-01T00:00:00.000Z';
    assert.equal((await a.evaluate(shop=>window.held.list(shop),shop)).length,0);
    assert.equal(await a.evaluate(async ({shop,draftId})=>{
      try{await window.held.get(shop,draftId);return 'EXPIRED_READ';}
      catch(e){return e.kind;}
    },{shop,draftId}),'NOT_FOUND');
    assert.equal(posts,0,'Holds and restore-review MUST NOT post financial invoices');
    console.log(JSON.stringify({kind:'AGENT06_G12_BROWSER',status:'PASS',
      cashierIsolation:true,twoDeviceCAS:true,expiry:true,stockPriceReview:true,
      financialWrites:posts,viewport:'390x844'}));
  }finally{await browser?.close();await vite.close();}
});
