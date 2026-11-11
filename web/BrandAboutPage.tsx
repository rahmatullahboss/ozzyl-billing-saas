import {BrandPolicyLayout,BrandPageCard,BrandPageGrid,BrandPageSection} from './BrandPolicyLayout';
import {useLanguage} from './i18n.js';

export function BrandAboutPage() {
  const {t}=useLanguage();
  return <BrandPolicyLayout
    eyebrow={t('aboutPage.eyebrow')}
    title={t('aboutPage.title')}
    summary={t('aboutPage.summary')}>
    <BrandPageSection id="about-purpose" title={t('aboutPage.purposeTitle')}>
      <p>{t('aboutPage.purpose1')}</p>
      <p>{t('aboutPage.purpose2')}</p>
    </BrandPageSection>
    <BrandPageSection id="about-features" title={t('aboutPage.featuresTitle')}>
      <BrandPageGrid>
        <BrandPageCard title={t('aboutPage.billTitle')}><p>{t('aboutPage.billDesc')}</p></BrandPageCard>
        <BrandPageCard title={t('aboutPage.rolesTitle')}><p>{t('aboutPage.rolesDesc')}</p></BrandPageCard>
        <BrandPageCard title={t('aboutPage.stockTitle')}><p>{t('aboutPage.stockDesc')}</p></BrandPageCard>
        <BrandPageCard title={t('aboutPage.reportsTitle')}><p>{t('aboutPage.reportsDesc')}</p></BrandPageCard>
      </BrandPageGrid>
    </BrandPageSection>
    <BrandPageSection id="about-clarity" title={t('aboutPage.clarityTitle')}>
      <p>{t('aboutPage.clarity1')}</p>
      <p>{t('aboutPage.clarity2')} <a href="/dealers">{t('aboutPage.dealerLink')}</a>{t('aboutPage.clarityEnd')}</p>
    </BrandPageSection>
    <BrandPageSection id="about-company" title={t('aboutPage.companyTitle')}>
      <p>{t('aboutPage.companyDesc')}</p>
    </BrandPageSection>
  </BrandPolicyLayout>;
}
