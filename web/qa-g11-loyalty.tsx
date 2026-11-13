import React,{useState} from 'react';
import {createRoot} from 'react-dom/client';
import {LanguageProvider} from './i18n.js';
import {G11LoyaltyPanel,G11LoyaltyPricingManager} from './G11LoyaltyPanel.js';
import {G11LoyaltyCheckoutField} from './G11LoyaltyCheckoutField.js';
const shop='20000000-0000-4000-8000-000000000001';
const customer='30000000-0000-4000-8000-000000000001';
const product='60000000-0000-4000-8000-000000000001';
function Harness(){
  const [mode,setMode]=useState<'STANDARD'|'TIER'|'WHOLESALE'|'POINTS'>('STANDARD');
  const [points,setPoints]=useState(''),[referral,setReferral]=useState('');
  const [discount,setDiscount]=useState<number|null>(null);
  const [prices,setPrices]=useState('');
  const [manual,setManual]=useState(false);
  return <main style={{maxWidth:920,margin:'0 auto'}}>
    <h1>Agent 09-L Browser QA (synthetic)</h1>
    <G11LoyaltyPanel shopId={shop} customerId={customer} owner={true}/>
    <G11LoyaltyPricingManager shopId={shop} owner={true}/>
    <label><input type="checkbox" aria-label="Manual discount active" checked={manual}
      onChange={e=>setManual(e.target.checked)}/>Manual discount flag</label>
    <G11LoyaltyCheckoutField shopId={shop} customerId={customer}
      productIds={[product]} subtotalMinor={20000} mode={mode}
      points={points} referralCode={referral} locked={false}
      manualDiscountActive={manual} couponActive={false} taxEnabled={false}
      onMode={setMode} onPoints={setPoints} onReferralCode={setReferral}
      onPointsQuote={setDiscount} onApplyPrices={lines=>setPrices(JSON.stringify(lines))}/>
    <div data-testid="loyalty-qa-discount">{discount??'NONE'}</div>
    <div data-testid="loyalty-qa-prices">{prices}</div>
  </main>;
}
createRoot(document.getElementById('root')!).render(<LanguageProvider><Harness/></LanguageProvider>);
