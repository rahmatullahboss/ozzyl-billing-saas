import {BrandPolicyLayout,BrandPageCard,BrandPageGrid,BrandPageSection} from './BrandPolicyLayout';
import {useLanguage} from './i18n.js';

export function BrandSecurityPage() {
  const {t}=useLanguage();
  return <BrandPolicyLayout
    eyebrow={t('securityPage.eyebrow')}
    title={t('securityPage.title')}
    summary={t('securityPage.summary')}>
    <BrandPageSection id="security-controls" title={t('securityPage.controlsTitle')}>
      <BrandPageGrid>
        <BrandPageCard title={t('securityPage.accountTitle')}><p>{t('securityPage.accountDesc')}</p></BrandPageCard>
        <BrandPageCard title={t('securityPage.rolesTitle')}><p>{t('securityPage.rolesDesc')}</p></BrandPageCard>
        <BrandPageCard title={t('securityPage.shopTitle')}><p>{t('securityPage.shopDesc')}</p></BrandPageCard>
        <BrandPageCard title={t('securityPage.auditTitle')}><p>{t('securityPage.auditDesc')}</p></BrandPageCard>
      </BrandPageGrid>
    </BrandPageSection>
    <BrandPageSection id="security-practices" title={t('securityPage.operationsTitle')}>
      <p>{t('securityPage.operationsDesc')}</p>
      <p>{t('securityPage.privacyBefore')} <a href="/privacy">{t('securityPage.privacyLink')}</a>{t('securityPage.privacyAfter')}</p>
    </BrandPageSection>
    <BrandPageSection id="security-owner" title={t('securityPage.ownerTitle')}>
      <ul>
        <li>{t('securityPage.owner1')}</li>
        <li>{t('securityPage.owner2')}</li>
        <li>{t('securityPage.owner3')}</li>
        <li>{t('securityPage.owner4')}</li>
      </ul>
    </BrandPageSection>
    <BrandPageSection id="security-claims" title={t('securityPage.claimsTitle')}>
      <p>{t('securityPage.claimsDesc')}</p>
    </BrandPageSection>
  </BrandPolicyLayout>;
}
