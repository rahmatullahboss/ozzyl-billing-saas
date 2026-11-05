import 'dotenv/config';

const configuredProvider = process.env.EMAIL_PROVIDER ?? 'smtp';
if (configuredProvider !== 'smtp' && configuredProvider !== 'resend') throw new Error('Unsupported email provider');

export const config = {
  databaseUrl: process.env.DATABASE_URL ?? 'postgres://ozzyl_app:ozzyl_local_app_pw@127.0.0.1:55492/ozzyl_billing',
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
  signupEnabled: process.env.NODE_ENV === 'production' ? process.env.ENABLE_PILOT_SIGNUP === 'true' : process.env.ENABLE_LOCAL_SIGNUP !== 'false',
  pilotOwnerEmails: (process.env.PILOT_OWNER_EMAILS ?? '').split(',').map(x=>x.trim().toLowerCase()).filter(Boolean),
  production: process.env.NODE_ENV === 'production'
};
// Refuse accidental production deployment with local default credentials.
if (config.production && (!process.env.DATABASE_URL || !process.env.APP_ORIGIN || !process.env.DATABASE_APP_PASSWORD || (config.signupEnabled && config.pilotOwnerEmails.length===0))) {
  throw new Error('Production database, origin, app credentials or pilot signup allowlist missing');
}
if (config.production && (config.databaseUrl.includes('ozzyl_local_') || config.appPassword === 'ozzyl_local_app_pw' || !config.appOrigin.startsWith('https://') || (config.emailProvider === 'resend' ? (!config.resendApiKey?.startsWith('re_') || !config.resendFrom || config.resendFrom.includes('.invalid')) : (!process.env.SMTP_URL || !process.env.SMTP_FROM || config.smtpFrom.includes('.invalid') || config.smtpUrl.includes('127.0.0.1'))))) {
  throw new Error('Production DB credentials are not configured');
}
