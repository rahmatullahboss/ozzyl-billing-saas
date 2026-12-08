import 'dotenv/config';

const configuredProvider = process.env.EMAIL_PROVIDER ?? 'smtp';
if (configuredProvider !== 'smtp' && configuredProvider !== 'resend') throw new Error('Unsupported email provider');

export const config = {
  databaseUrl: process.env.DATABASE_URL ?? 'postgres://ozzyl_app:ozzyl_local_app_pw@127.0.0.1:55492/ozzyl_billing',
  // Server-only, separately provisioned session INSERT credential. Never fall back
  // to ordinary POS SQL, Dealer, cash refund or migration owner credentials.
  authSessionDatabaseUrl: process.env.AUTH_SESSION_DATABASE_URL ?? null,
  // Separate non-owner executor for identity, Google binding, and platform-control writes.
  authControlDatabaseUrl: process.env.AUTH_CONTROL_DATABASE_URL ?? null,
  // Independent credential for session-authenticated consent writes only.
  consentWriterDatabaseUrl: process.env.CONSENT_WRITER_DATABASE_URL ?? null,
  // Independent domain authority: no fallback to ordinary POS SQL or schema owner.
  domainControlDatabaseUrl: process.env.DOMAIN_CONTROL_DATABASE_URL ?? null,
  // Separate, non-superuser DB login explicitly granted the NOLOGIN payout executor role.
  // Never fall back to the generic app or schema-owner credentials.
  cashRefundDatabaseUrl: process.env.CASH_REFUND_DATABASE_URL ?? null,
  // Separate restricted credential; never fall back to app, migration owner or refund executor.
  commerceCapabilityDatabaseUrl: process.env.COMMERCE_CAPABILITY_DATABASE_URL ?? null,
  // Explicit server-only Dealer platform pool, never a fallback to POS DB login.
  dealerDatabaseUrl: process.env.DEALER_DATABASE_URL ?? null,
  // Independent public contact-only writer: no POS/Admin/Dealer credential fallback.
  dealerPublicIntakeDatabaseUrl: process.env.DEALER_PUBLIC_INTAKE_DATABASE_URL ?? null,
  dealerPublicApplicationEnabled: process.env.DEALER_PUBLIC_APPLICATION_ENABLED === 'true',
  dealerPublicPrivacyApproved: process.env.DEALER_PUBLIC_PRIVACY_LEGAL_APPROVED === 'true',
  dealerPublicAbuseApproved: process.env.DEALER_PUBLIC_ABUSE_CONTROLS_VERIFIED === 'true',
  dealerPublicPrivacyVersion: process.env.DEALER_PUBLIC_APPROVED_PRIVACY_VERSION ?? null,
  dealerPublicRetentionDays: Number(process.env.DEALER_PUBLIC_RETENTION_DAYS ?? '0'),
  dealerPublicFingerprintKey: process.env.DEALER_PUBLIC_FINGERPRINT_KEY ?? null,
  dealerPlatformEnabled: process.env.DEALER_PLATFORM_ENABLED === 'true',
  ownerUrl: process.env.DATABASE_OWNER_URL ?? 'postgres://ozzyl_owner:ozzyl_local_owner_pw@127.0.0.1:55492/ozzyl_billing',
  appPassword: process.env.DATABASE_APP_PASSWORD ?? 'ozzyl_local_app_pw',
  appOrigin: process.env.APP_ORIGIN ?? 'http://127.0.0.1:5175',
  smtpUrl: process.env.SMTP_URL ?? 'smtp://127.0.0.1:55494',
  smtpFrom: process.env.SMTP_FROM ?? 'Ozzyl Local QA <no-reply@ozzyl.invalid>',
  emailProvider: configuredProvider,
  resendApiKey: process.env.RESEND_API_KEY,
  resendFrom: process.env.RESEND_FROM,
  port: Number(process.env.API_PORT ?? 8788),
  host: process.env.API_HOST ?? '127.0.0.1',
  signupEnabled: process.env.NODE_ENV === 'production' ? process.env.ENABLE_PUBLIC_SIGNUP === 'true' : process.env.ENABLE_LOCAL_SIGNUP !== 'false',
  trustCloudflareTunnel: process.env.TRUST_CLOUDFLARE_TUNNEL === 'true',
  production: process.env.NODE_ENV === 'production'
};
// Refuse accidental production deployment with local default credentials.
if (config.production && (!process.env.DATABASE_URL || !process.env.APP_ORIGIN || !process.env.DATABASE_APP_PASSWORD)) {
  throw new Error('Production database, origin, app credentials or pilot signup allowlist missing');
}
if (config.production && (config.databaseUrl.includes('ozzyl_local_') || config.appPassword === 'ozzyl_local_app_pw' || !config.appOrigin.startsWith('https://') || (config.emailProvider === 'resend' ? (!config.resendApiKey?.startsWith('re_') || !config.resendFrom || config.resendFrom.includes('.invalid')) : (!process.env.SMTP_URL || !process.env.SMTP_FROM || config.smtpFrom.includes('.invalid') || config.smtpUrl.includes('127.0.0.1'))))) {
  throw new Error('Production DB credentials are not configured');
}
