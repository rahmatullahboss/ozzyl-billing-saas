import React from 'react';
import {resolveDealerPublicPage} from './DealerPublicRoutes.js';
import {useLanguage} from './i18n.js';

/** Lazy, public-only page boundary. Does not read merchant/Dealer sessions. */
export function DealerPublicEntry({pathname}:{pathname:string}):React.ReactElement {
  const {t}=useLanguage();
  return resolveDealerPublicPage(pathname)??<main role="status">
    <h1>{t('dealer.notFound')}</h1>
    <a href="/dealers">{t('dealer.goBack')}</a>
  </main>;
}
