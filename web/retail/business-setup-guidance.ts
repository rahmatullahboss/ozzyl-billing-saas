/** Advisory-only business setup suggestions. These do not activate licensed modules. */
import {businessFocuses,type BusinessFocus} from '../../shared/business-focus-contract.js';
export {businessFocuses,type BusinessFocus} from '../../shared/business-focus-contract.js';
export type BusinessSetupTarget='products'|'stock'|'purchases'|'medicines'|'warranty'|'onlineStore'|'invoiceDesign'|'restaurant';
export type BusinessSetupStep={target:BusinessSetupTarget;titleBn:string;titleEn:string;detailBn:string;detailEn:string};
const steps:Record<BusinessFocus,readonly BusinessSetupStep[]>={
  GENERAL:[
    {target:'products',titleBn:'পণ্য ও দাম',titleEn:'Products and pricing',detailBn:'পণ্য, SKU ও মূল্য যোগ করুন',detailEn:'Add products, SKUs and prices'},
    {target:'invoiceDesign',titleBn:'রসিদ পরীক্ষা',titleEn:'Test a receipt',detailBn:'প্রিন্ট ডিজাইন ও আসল প্রিন্টার যাচাই',detailEn:'Check paper setup and real printer'}
  ],
  GROCERY:[
    {target:'products',titleBn:'বারকোড ও পরিমাপ',titleEn:'Barcode and units',detailBn:'পিস/ওজন ও বারকোড যাচাই',detailEn:'Check piece/weight and barcode support'},
    {target:'stock',titleBn:'স্টক সতর্কতা',titleEn:'Stock alerts',detailBn:'নিম্ন স্টক সীমা যাচাই',detailEn:'Review low-stock thresholds'}
  ],
  WHOLESALE:[
    {target:'products',titleBn:'কার্টন, বক্স ও পিস',titleEn:'Carton, box and piece',detailBn:'বর্তমান Selling Unit ও মূল্য যাচাই',detailEn:'Review existing selling units and prices'},
    {target:'purchases',titleBn:'সাপ্লায়ার ও ক্রয়',titleEn:'Suppliers and purchases',detailBn:'GRN, ক্রয় ও বকেয়া যাচাই',detailEn:'Review receiving, purchases and payables'}
  ],
  PHARMACY:[
    {target:'medicines',titleBn:'ওষুধের ডাটাবেজ',titleEn:'Medicine catalog',detailBn:'ওষুধের তথ্য ও নাম অনুসন্ধান',detailEn:'Find medicines in the existing catalog'},
    {target:'stock',titleBn:'ব্যাচ ও মেয়াদ',titleEn:'Batch and expiry',detailBn:'FEFO ও মেয়াদ নিয়ন্ত্রণের প্রস্তুতি যাচাই',detailEn:'Review FEFO and expiry readiness'}
  ],
  ELECTRONICS:[
    {target:'products',titleBn:'Serial / IMEI পণ্য',titleEn:'Serial / IMEI products',detailBn:'পণ্যভিত্তিক সিরিয়াল সেটিংস যাচাই',detailEn:'Review product-level serial settings'},
    {target:'warranty',titleBn:'ওয়ারেন্টি ও এক্সচেঞ্জ',titleEn:'Warranty and exchange',detailBn:'বিদ্যমান ওয়ারেন্টি নীতি যাচাই',detailEn:'Review existing warranty policies'}
  ],
  FASHION:[
    {target:'products',titleBn:'সাইজ ও রঙের ভ্যারিয়েন্ট',titleEn:'Size and color variants',detailBn:'বিদ্যমান Product Variants সেটআপ করুন',detailEn:'Configure existing product variants'},
    {target:'stock',titleBn:'সংগ্রহ ও স্টক',titleEn:'Collections and stock',detailBn:'ভ্যারিয়েন্ট স্টক যাচাই করুন',detailEn:'Review variant stock'}
  ],
  RESTAURANT:[
    {target:'restaurant',titleBn:'টেবিল ও রান্নাঘরের অর্ডার',titleEn:'Tables and kitchen tickets',detailBn:'বিদ্যমান Restaurant সেটিংস ও টিকিট কার্যপ্রবাহ খুলুন',detailEn:'Open existing restaurant settings and ticket workflow'},
    {target:'products',titleBn:'খাবারের মেনু ও দাম',titleEn:'Menu items and pricing',detailBn:'খাবারের পণ্য ও বিক্রয়মূল্য প্রস্তুত করুন',detailEn:'Prepare menu items and selling prices'}
  ],
  ONLINE:[
    {target:'products',titleBn:'অনলাইন পণ্য প্রস্তুত',titleEn:'Prepare online catalog',detailBn:'পণ্যের ছবি ও প্রকাশযোগ্য ইউনিট যাচাই',detailEn:'Review images and eligible units'},
    {target:'onlineStore',titleBn:'স্টোর প্রকাশ',titleEn:'Publish storefront',detailBn:'স্টোর চালু, প্রকাশ ও কুরিয়ার সেটিংস',detailEn:'Review activation, publication and courier settings'}
  ]
};
export function validBusinessFocus(value:unknown):BusinessFocus{
  return typeof value==='string'&&businessFocuses.includes(value as BusinessFocus)?value as BusinessFocus:'GENERAL';
}
export function businessSetupSteps(focus:BusinessFocus):readonly BusinessSetupStep[]{
  return steps[focus];
}
