/** Presentation only: original cash_drawer_events is the financial source.
 * CASH_RECORD_CORRECTION is a *negative* recording de-attribution, never
 * a physical refund/payout. Unknown future kinds must not look like cash in.
 */
import type {TranslationKey} from '../i18n.js';

type EventPresentation={translationKey:TranslationKey;sign:'+'|'-'|'?'};
const kinds:Record<string,EventPresentation>={
 CASH_SALE:{translationKey:'shift.saleEvent',sign:'+'},
 CASH_COLLECTION:{translationKey:'shift.collectionEvent',sign:'+'},
 CASH_TOPUP:{translationKey:'shift.topupEvent',sign:'+'},
 CASH_PAID_OUT:{translationKey:'shift.paidEvent',sign:'-'},
 CASH_REFUND:{translationKey:'shift.refundEvent',sign:'-'},
 CASH_RECORD_CORRECTION:{translationKey:'shift.recordCorrectionEvent',sign:'-'}
};
export function cashShiftEventPresentation(kind:string):EventPresentation{
 return kinds[kind]??{translationKey:'shift.unknownEvent',sign:'?'};
}
