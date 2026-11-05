export const config = {
  databaseUrl: process.env.DATABASE_URL ?? 'postgres://ozzyl_app:ozzyl_local_app_pw@127.0.0.1:55492/ozzyl_billing',
  ownerUrl: process.env.DATABASE_OWNER_URL ?? 'postgres://ozzyl_owner:ozzyl_local_owner_pw@127.0.0.1:55492/ozzyl_billing',
  appPassword: process.env.DATABASE_APP_PASSWORD ?? 'ozzyl_local_app_pw',
  appOrigin: process.env.APP_ORIGIN ?? 'http://127.0.0.1:5175',
  port: Number(process.env.API_PORT ?? 8788),
  host: process.env.API_HOST ?? '127.0.0.1',
  localSignup: process.env.ENABLE_LOCAL_SIGNUP === 'true' || (process.env.ENABLE_LOCAL_SIGNUP === undefined && process.env.NODE_ENV !== 'production'),
  production: process.env.NODE_ENV === 'production'
};
// Refuse accidental production deployment with local default credentials.
if (config.production && (config.databaseUrl.includes('ozzyl_local_') || config.appPassword === 'ozzyl_local_app_pw')) {
  throw new Error('Production DB credentials are not configured');
}
