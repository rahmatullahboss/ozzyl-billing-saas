/** CP78 – a deliberately unimplemented read-only bank/PSP authentication
 * boundary. This file does NOT contain a provider connector or private key.
 *
 * A receipt, SHA256, owner certificate, manual verification checkbox,
 * screenshot, local PDF or metadata comparison is never a provider signature.
 *
 * Any future implementation must be independently audited against official
 * provider-issued credential/key ownership, signed response freshness,
 * replay/callback authenticity, revocation and beneficiary account custody.
 * In the absence of that real provider, this gate MUST fail closed.
 */
export type OfficialSettlementChannel='BKASH_MERCHANT'|'BANK_TRANSFER';

export type ProviderAuthenticationBlock={
  readonly channel:OfficialSettlementChannel;
  readonly adapterStatus:'NOT_CONFIGURED';
  readonly externalAuthStatus:'EXTERNAL_AUTH_NOT_PERFORMED';
  readonly officialProviderCredentialBound:false;
  readonly cryptographicProviderResponseValidated:false;
  readonly independentProofAccepted:false;
  readonly dealerEarningPosted:false;
  readonly payoutAuthorized:false;
};

export function providerAuthenticationReadiness(
  channel:OfficialSettlementChannel
):ProviderAuthenticationBlock{
  if(channel!=='BKASH_MERCHANT'&&channel!=='BANK_TRANSFER')
    throw new Error('Unsupported provider settlement channel');
  return Object.freeze({
    channel,adapterStatus:'NOT_CONFIGURED' as const,
    externalAuthStatus:'EXTERNAL_AUTH_NOT_PERFORMED' as const,
    officialProviderCredentialBound:false as const,
    cryptographicProviderResponseValidated:false as const,
    independentProofAccepted:false as const,
    dealerEarningPosted:false as const,
    payoutAuthorized:false as const
  });
}

/** Hard fail: never simulate authentication by internally matching money,
 * bank reference, timestamp, evidence fingerprint or document custody ID.
 * There is no current supported real provider adapter.
 */
export function authenticateExternalSettlement():never{
  throw Object.assign(
    new Error('Official bank/PSP authentication unavailable: signed provider connector not configured'),
    {code:'PROVIDER_AUTH_NOT_CONFIGURED',statusCode:503}
  );
}
