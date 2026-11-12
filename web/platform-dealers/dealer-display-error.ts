import type {TranslationKey} from '../i18n.js';

type Translate=(key:TranslationKey)=>string;

/**
 * Only known, application-defined error codes may influence the visible label.
 * Backend Error.message, SQL text, and provider strings are NOT user-visible.
 * A financial command's pending/idempotency state must be maintained by its
 * owning panel; an error label never certifies rollback or payment success.
 */
export function safeDealerDisplayError(
  error:unknown,t:Translate,fallback:TranslationKey
):string{
  const code=error!==null&&typeof error==='object'&&
    'code' in error&&typeof error.code==='string'?error.code:null;
  switch(code){
    case 'DB_COMMIT_OUTCOME_UNKNOWN':
    case 'REQUEST_OUTCOME_UNKNOWN':
      return t('dealerError.unknownCommit');
    case 'AUTH_REQUIRED':
    case 'UNAUTHENTICATED':
    case 'UNAUTHORIZED':
    case 'FORBIDDEN':
    case 'PERMISSION_DENIED':
      return t('dealerError.accessDenied');
    case 'PROVIDER_NOT_CONFIGURED':
    case 'SERVICE_UNAVAILABLE':
      return t('dealerError.unavailable');
    default:
      return t(fallback);
  }
}
