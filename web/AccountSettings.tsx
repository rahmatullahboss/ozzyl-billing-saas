import React from 'react';
import {ArrowRight,CalendarClock,KeyRound,Palette,ShieldCheck,ShoppingBag} from 'lucide-react';
import {AccountSecurity,type SecurityUser} from './AccountSecurity.js';
import {RefundPolicySettings} from './retail/RefundDialog.js';
import {SubscriptionNotice,type SubscribedShop} from './SubscriptionNotice.js';
import {MerchantPlanSelection} from './MerchantPlanSelection.js';
import {SubscriptionLifecycleCard} from './SubscriptionLifecycleCard.js';
import {G15OfflineOwnerSettings} from './G15OfflineOwnerSettings.js';
import {OfflineSyncPanel} from './offline/OfflineSyncPanel.js';
import {HrEmployeePanel} from './HrEmployeePanel.js';
import {HrLeavePanel} from './HrLeavePanel.js';
import {HrRosterPanel} from './HrRosterPanel.js';
import {AssetRegisterPanel} from './AssetRegisterPanel.js';
import {CrmLeadPanel} from './CrmLeadPanel.js';
import {BudgetPlanPanel} from './BudgetPlanPanel.js';
import {useLanguage} from './i18n.js';
import {LanguageSwitcher} from './LanguageSwitcher.js';
import {CommerceCapabilitiesSettings} from './CommerceCapabilitiesSettings.js';
import {InventoryOwnerModuleSettings} from './InventoryOwnerModuleSettings.js';
import {BusinessSetupGuide} from './retail/BusinessSetupGuide.js';
import type {BusinessSetupTarget,BusinessFocus} from './retail/business-setup-guidance.js';

export function AccountSettings({shop,user,owner,walkInAllowed,walkInPolicyBusy,onChangeWalkInAllowed,onIdentityChanged,onOpenInvoiceDesign,onOpenSetupTarget,onFocusSaved}:{
  shop:SubscribedShop & {id:string};user:SecurityUser;owner:boolean;
  walkInAllowed:boolean;walkInPolicyBusy:boolean;onChangeWalkInAllowed:(enabled:boolean)=>void;
  onIdentityChanged:()=>Promise<void>;onOpenInvoiceDesign:()=>void;
  onOpenSetupTarget:(target:BusinessSetupTarget)=>void;onFocusSaved?:(focus:BusinessFocus,version:number)=>void;
}){
  const {t}=useLanguage();
  return <div className="account-settings-page">
    <div className="heading account-settings-heading">
      <div><div className="eyebrow">{t('settings.eyebrow')}</div>
        <h1>{t('settings.title')}</h1>
        <p>{t('settings.description')}</p>
      </div>
    </div>
    <nav className="admin-settings-index" aria-label={t('settings.title')}>
      <a href="#settings-language">{t('common.language')}</a>
      <a href="#settings-subscription">{t('settings.subscription')}</a>
      <a href="#settings-login">{t('settings.login')}</a>
      {owner&&<><a href="#settings-business-guide">{t('settings.eyebrow')}</a><a href="#settings-walkin">{t('settings.walkin')}</a><a href="#settings-inventory">{t('catalog.stockTracking')}</a><a href="#settings-capabilities">{t('settings.permissions')}</a><a href="#settings-offline-draft">Offline Draft</a><a href="#settings-design">{t('settings.invoiceDesign')}</a></>}
    </nav>
    <div className="account-settings-sections">
      <section id="settings-language" className="panel account-settings-section" aria-label={t('common.language')}>
        <div className="account-settings-section-head"><div><h2>{t('common.language')}</h2><p>{t('settings.languageDetail')}</p></div></div>
        <LanguageSwitcher/>
      </section>
      <section id="settings-subscription" className="panel account-settings-section account-settings-subscription" aria-label={t('settings.subscription')}>
        <div className="account-settings-section-head">
          <span className="account-settings-icon"><CalendarClock size={19}/></span>
          <div><h2>{t('settings.subscription')}</h2><p>{t('settings.subscriptionDetail')}</p></div>
        </div>
        <SubscriptionNotice shop={shop}/>
        {owner&&<SubscriptionLifecycleCard key={'lifecycle-'+shop.id} shopId={shop.id}/>}
        {owner&&<MerchantPlanSelection key={shop.id} shopId={shop.id}/>}
      </section>
      <section id="settings-login" className="panel account-settings-section account-settings-login" aria-label={t('settings.login')}>
        <div className="account-settings-section-head">
          <span className="account-settings-icon"><KeyRound size={19}/></span>
          <div><h2>{t('settings.login')}</h2><p>{t('settings.loginDetail')}</p></div>
        </div>
        <AccountSecurity user={user} onChanged={onIdentityChanged}/>
        <p className="account-settings-footnote"><ShieldCheck size={15}/> {t('settings.passwordNote')}</p>
      </section>
      {owner&&<div id="settings-business-guide"><BusinessSetupGuide key={shop.id} shopId={shop.id} openTarget={onOpenSetupTarget} onFocusSaved={onFocusSaved}/></div>}
      {owner&&<section id="settings-walkin" className="panel account-settings-section account-settings-walkin" aria-label={t('settings.walkin')}>
        <div className="account-settings-section-head">
          <span className="account-settings-icon"><ShoppingBag size={19}/></span>
          <div><h2>{t('settings.walkin')}</h2><p>{t('settings.walkinDetail')}</p></div>
        </div>
        <label className="account-walkin-toggle">
          <input type="checkbox" aria-label={t('settings.walkinToggle')} checked={walkInAllowed}
            disabled={walkInPolicyBusy} onChange={e=>onChangeWalkInAllowed(e.target.checked)}/>
          <span>{t('settings.walkinToggle')}</span>
        </label>
        <p className="account-walkin-note">{t('settings.walkinNote')}</p>
      </section>}
      {owner&&<CommerceCapabilitiesSettings key={shop.id} shopId={shop.id}/>}
      {owner&&<InventoryOwnerModuleSettings key={shop.id} shopId={shop.id}/>}
      {owner&&<G15OfflineOwnerSettings key={shop.id} shopId={shop.id}/> }
      <section id="settings-offline-sync" className="panel account-settings-section" aria-label="Offline POS Sync">
        <OfflineSyncPanel key={'off01-'+shop.id} shopId={shop.id} isOwner={owner}/>
      </section>
      {owner&&<HrEmployeePanel key={'hr-'+shop.id} shopId={shop.id} shopName={shop.name}/> }
      {owner&&<HrLeavePanel key={'hr-leave-'+shop.id} shopId={shop.id}/> }
      {owner&&<HrRosterPanel key={'hr-roster-'+shop.id} shopId={shop.id}/> }
      {owner&&<AssetRegisterPanel key={'asset-'+shop.id} shopId={shop.id}/> }
      {owner&&<CrmLeadPanel key={'crm-'+shop.id} shopId={shop.id}/> }
      {owner&&<BudgetPlanPanel key={'budget-'+shop.id} shopId={shop.id}/> }
      {owner&&<section id="settings-capabilities" className="panel account-settings-section account-settings-permissions" aria-label={t('settings.permissions')}>
        <details className="account-permission-details">
          <summary><ShieldCheck size={18}/> {t('settings.permissions')} <span>{t('settings.permissionsDetail')}</span></summary>
          <RefundPolicySettings key={shop.id} shopId={shop.id}/>
        </details>
      </section>}
      {owner&&<section id="settings-design" className="panel account-settings-section account-settings-shortcut">
        <div className="account-settings-section-head">
          <span className="account-settings-icon"><Palette size={19}/></span>
          <div><h2>{t('settings.invoiceDesign')}</h2><p>{t('settings.invoiceDesignDetail')}</p></div>
        </div>
        <button type="button" className="secondary account-settings-link" onClick={onOpenInvoiceDesign}>
          {t('settings.openPrint')} <ArrowRight size={16}/>
        </button>
      </section>}
    </div>
  </div>;
}
