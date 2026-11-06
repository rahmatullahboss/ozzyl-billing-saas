import {test,expect} from '@playwright/test';

const harness=`<!doctype html><html lang="bn"><head><meta charset="utf-8"/>
<meta name="viewport" content="width=device-width,initial-scale=1"/></head>
<body><div id="root"></div>
<script type="module">
import RefreshRuntime from '/@react-refresh';
RefreshRuntime.injectIntoGlobalHook(window);
window.$RefreshReg$=()=>{};
window.$RefreshSig$=()=>type=>type;
window.__vite_plugin_react_preamble_installed__=true;
const [pos,theme,loading]=await Promise.all([
  import('/retail/PosEnhancements.tsx'),
  import('/retail/ThemeToggle.tsx'),
  import('/retail/LoadingStates.tsx')
]);
const [{default:React},{default:ReactDOMClient}]=await Promise.all([
  import('/@id/react'),
  import('/@id/react-dom/client')
]);
const {createRoot}=ReactDOMClient;
await Promise.all([import('/brand-tokens.css'),import('/style.css'),import('/brand-theme.css')]);
const {useRef,useState}=React;
const {usePosKeyboardShortcuts,PosShortcutHints,PosSearchFeedback}=pos;
const {ThemeToggle}=theme;
const {AsyncContentState,RouteLoadingIndicator,useAsyncOperation}=loading;
const h=React.createElement;
const products=[
  {id:'tea',name:'Tea',sku:'T01',barcodeCode:'1234567',trackStock:false},
  {id:'bread',name:'Bread',sku:'B01',barcodeCode:'7654321',trackStock:false},
  {id:'sold',name:'Sold Out',sku:'S01',barcodeCode:'0000',trackStock:true,stockOnHand:0}
];
function Harness(){
  const searchRef=useRef(null);
  const [query,setQuery]=useState('');
  const [selected,setSelected]=useState('');
  const [scanner,setScanner]=useState('');
  const [lookupMode,setLookupMode]=useState('search');
  const [scanCount,setScanCount]=useState(0);
  const [modal,setModal]=useState(false);
  const [status,setStatus]=useState('ready');
  const [retryCount,setRetryCount]=useState(0);
  const {pending,run}=useAsyncOperation();
  const shortcuts=usePosKeyboardShortcuts({
    searchInputRef:searchRef,query,onQueryChange:setQuery,products,
    onChooseProduct:id=>setSelected(id),onRequestSearch:()=>setLookupMode('search'),modalOpen:modal
  });
  return h('div',{className:'app',style:{display:'block',minHeight:'100vh'}},
    h('main',{className:'page',style:{maxWidth:'800px',minWidth:0}},
      h('h1',null,'Retail POS test harness'),
      h(ThemeToggle),
      h('section',{className:'panel',style:{padding:18,minWidth:0}},
        h('button',{type:'button',onClick:()=>setLookupMode('scan')},'Switch to Scan tab'),
        h('label',{style:{display:lookupMode==='scan'?'none':undefined}},'পণ্য খুঁজুন',
          h('input',{'aria-label':'পণ্য খুঁজুন',ref:searchRef,value:query,onChange:e=>setQuery(e.target.value)})),
        h(PosShortcutHints),
        h(PosSearchFeedback,{query,count:shortcuts.candidates.length}),
        h('div',{'data-testid':'search-list',style:{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(min(100%,170px),1fr))',gap:6}},
          ...shortcuts.candidates.map(p=>h('button',{type:'button',key:p.id,
            className:'pos-product-card'+(shortcuts.highlightedProductId===p.id?' ozzyl-pos-search-highlight':''),
            onClick:()=>setSelected(p.id),'data-testid':'product-'+p.id},p.name))),
        h('output',{'data-testid':'selected'},selected)),
      h('section',{className:'panel',style:{padding:18,minWidth:0}},
        h('label',null,'স্ক্যান',
          h('input',{'aria-label':'স্ক্যান',value:scanner,onChange:e=>setScanner(e.target.value),
            onKeyDown:e=>{if(e.key==='Enter'){e.preventDefault();setScanCount(n=>n+1);}}})),
        h('output',{'data-testid':'scanner-count'},scanCount),
        h('textarea',{'aria-label':'মন্তব্য',placeholder:'মন্তব্য'}),
        h('button',{type:'button',onClick:()=>setModal(true)},'Open Modal')),
      modal&&h('div',{role:'dialog','aria-modal':'true','aria-label':'Modal',
        style:{border:'1px solid gray',padding:10,background:'var(--brand-surface,#fff)'}},
        h('button',{type:'button',onClick:()=>setModal(false)},'Close Modal')),
      h('div',{style:{display:'flex',flexWrap:'wrap',gap:5,margin:'20px 0'}},
        ...['ready','loading','error','empty'].map(s=>h('button',{type:'button',key:s,
          onClick:()=>setStatus(s)},'Show '+s)),
        h('button',{type:'button',onClick:()=>void run(async()=>{await new Promise(resolve=>setTimeout(resolve,350));})},'Async Action')),
      h(RouteLoadingIndicator,{loading:pending}),
      h(AsyncContentState,{status,skeleton:'product',errorMessage:'Network unavailable',
        emptyMessage:'Nothing yet',onRetry:()=>setRetryCount(n=>n+1)},
        h('div',{'data-testid':'ready-content'},'Loaded successfully')),
      h('output',{'data-testid':'retry-count'},retryCount),
      h('div',{className:'print-only'},
        h('div',{className:'receipt-paper'},'Receipt Total BDT 50.00'))));
}
createRoot(document.getElementById('root')).render(h(Harness));
</script></body></html>`;

test.beforeEach(async({page})=>{
  const failures:string[]=[];
  page.on('pageerror',error=>failures.push('pageerror: '+error.message));
  page.on('console',message=>{if(message.type()==='error')failures.push('console: '+message.text());});
  page.on('requestfailed',request=>failures.push('requestfailed: '+request.url()+' '+request.failure()?.errorText));
  await page.route('**/r05-test-harness',route=>route.fulfill({status:200,contentType:'text/html',body:harness}));
  await page.goto('/r05-test-harness');
  try{await expect(page.getByRole('heading',{name:'Retail POS test harness'})).toBeVisible({timeout:4000});}
  catch(error){throw new Error('Harness did not mount: '+JSON.stringify(failures)+' HTML: '+(await page.locator('body').innerText()).slice(0,500)+'; '+String(error));}
});

test('shortcuts select first/highlighted product without hijacking barcode or editable controls',async({page})=>{
  const search=page.getByRole('textbox',{name:'পণ্য খুঁজুন'});
  await page.keyboard.press('/');
  await expect(search).toBeFocused();
  await expect(page.getByText('দ্রুত খুঁজুন')).toBeVisible();
  await search.fill('B');
  await search.press('Enter');
  await expect(page.getByTestId('selected')).toHaveText('bread');
  await search.fill('');
  await search.press('ArrowDown');
  await search.press('Enter');
  await expect(page.getByTestId('selected')).toHaveText('bread');
  await search.fill('T');
  await search.press('Escape');
  await expect(search).toHaveValue('');
  await search.press('Escape');
  await expect(search).not.toBeFocused();
  await page.getByRole('textbox',{name:'স্ক্যান'}).fill('1234567');
  await page.getByRole('textbox',{name:'স্ক্যান'}).press('Enter');
  await expect(page.getByTestId('scanner-count')).toHaveText('1');
  await page.getByRole('textbox',{name:'স্ক্যান'}).press('/');
  await expect(page.getByRole('textbox',{name:'স্ক্যান'})).toHaveValue('1234567/');
  await expect(search).not.toBeFocused();
  await page.getByRole('textbox',{name:'মন্তব্য'}).focus();
  await page.keyboard.press('/');
  await expect(page.getByRole('textbox',{name:'মন্তব্য'})).toHaveValue('/');
  await page.getByRole('button',{name:'Open Modal'}).click();
  await page.getByRole('button',{name:'Open Modal'}).focus();
  await page.keyboard.press('/');
  await expect(search).not.toBeFocused();
  await page.getByRole('button',{name:'Close Modal'}).click();
  await page.getByRole('button',{name:'Open Modal'}).focus();
  await page.keyboard.press('/');
  await expect(search).toBeFocused();
  await search.fill('Sold');
  await expect(page.getByTestId('product-sold')).toHaveCount(0);
  await page.getByRole('button',{name:'Switch to Scan tab'}).click();
  await page.keyboard.press('/');
  await expect(search).toBeFocused();
});

test('theme follows OS, persists locally, keeps print receipt readable',async({page})=>{
  await page.emulateMedia({colorScheme:'dark'});
  await page.reload();
  await expect(page.getByRole('heading',{name:'Retail POS test harness'})).toBeVisible();
  await expect.poll(()=>page.locator('html').getAttribute('data-ozzyl-theme')).toBe('dark');
  await page.getByRole('button',{name:'আলো মোড চালু করুন'}).click();
  await expect.poll(()=>page.locator('html').getAttribute('data-ozzyl-theme')).toBe('light');
  await expect.poll(()=>page.evaluate(()=>localStorage.getItem('ozzyl.pos.theme.v1'))).toBe('light');
  await page.reload();
  await expect.poll(()=>page.locator('html').getAttribute('data-ozzyl-theme')).toBe('light');
  await page.getByRole('button',{name:'সিস্টেম থিম ব্যবহার করুন'}).click();
  await expect.poll(()=>page.locator('html').getAttribute('data-ozzyl-theme')).toBe('dark');
  await expect.poll(()=>page.evaluate(()=>localStorage.getItem('ozzyl.pos.theme.v1'))).toBe(null);
  await page.getByRole('button',{name:'আলো মোড চালু করুন'}).click();
  await page.getByRole('button',{name:'অন্ধকার মোড চালু করুন'}).click();
  await expect.poll(()=>page.locator('html').getAttribute('data-ozzyl-theme')).toBe('dark');
  const receipt=page.locator('.receipt-paper');
  const screenStyles=await receipt.evaluate(el=>({
    color:getComputedStyle(el).color,
    background:getComputedStyle(el).backgroundColor,
  }));
  expect(screenStyles.color).toBe('rgb(23, 47, 54)');
  expect(screenStyles.background).toBe('rgb(255, 255, 255)');
  // Production mounts printable receipts outside .app, which is hidden in print CSS.
  await page.locator('.print-only').evaluate(node=>document.body.appendChild(node));
  await page.screenshot({path:'test-results/r05-ux-harness-dark-desktop.png',fullPage:true});
  await page.emulateMedia({media:'print'});
  await expect(page.locator('.print-only')).toBeVisible();
  await expect(page.locator('.ozzyl-theme-control')).toBeHidden();
  await page.emulateMedia({media:'screen'});
});

test('actual async progress, empty/error retry and narrow touch-friendly layout',async({page})=>{
  for(const width of [320,390,1280]){
    await page.setViewportSize({width,height:800});
    const size=await page.evaluate(()=>({
      width:document.documentElement.clientWidth,
      scroll:document.documentElement.scrollWidth
    }));
    expect(size.scroll,'horizontal overflow at '+width).toBeLessThanOrEqual(size.width+1);
    await page.screenshot({path:'test-results/r05-ux-harness-'+width+'.png',fullPage:true});
  }
  await page.setViewportSize({width:320,height:720});
  const toggle=page.getByRole('button',{name:'অন্ধকার মোড চালু করুন'});
  const bounds=await toggle.boundingBox();
  expect(bounds?.height).toBeGreaterThanOrEqual(44);
  expect(bounds?.width).toBeGreaterThanOrEqual(44);
  await page.getByRole('button',{name:'Show loading'}).click();
  await expect(page.getByRole('status',{name:'তথ্য লোড হচ্ছে'})).toBeVisible();
  await page.getByRole('button',{name:'Show error'}).click();
  await expect(page.getByRole('alert')).toContainText('Network unavailable');
  await page.getByRole('button',{name:'আবার চেষ্টা করুন'}).click();
  await expect(page.getByTestId('retry-count')).toHaveText('1');
  await page.getByRole('button',{name:'Show empty'}).click();
  await expect(page.getByText('Nothing yet')).toBeVisible();
  await page.getByRole('button',{name:'Show ready'}).click();
  await expect(page.getByTestId('ready-content')).toBeVisible();
  await page.getByRole('button',{name:'Async Action'}).click();
  const progress=page.getByRole('progressbar',{name:'পৃষ্ঠা লোড হচ্ছে'});
  await expect(progress).toBeVisible();
  await expect(progress).not.toHaveAttribute('aria-valuenow',/.+/);
  await expect(progress).toBeHidden();
  await page.emulateMedia({reducedMotion:'reduce'});
  await page.getByRole('button',{name:'Async Action'}).click();
  await expect(progress).toBeVisible();
  const animation=await page.locator('.ozzyl-route-loading-track').evaluate(el=>getComputedStyle(el).animationName);
  expect(animation).toBe('none');
});
