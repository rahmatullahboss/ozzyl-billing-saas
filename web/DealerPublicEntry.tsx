import React from 'react';
import {resolveDealerPublicPage} from './DealerPublicRoutes.js';

/** Lazy, public-only page boundary. Does not read merchant/Dealer sessions. */
export function DealerPublicEntry({pathname}:{pathname:string}):React.ReactElement {
  return resolveDealerPublicPage(pathname)??<main role="status">
    <h1>পৃষ্ঠাটি পাওয়া যায়নি</h1>
    <a href="/dealers">ডিলার প্রোগ্রামে ফিরুন</a>
  </main>;
}
