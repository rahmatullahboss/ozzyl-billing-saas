/**
 * Per-shop G11 outbound policy. Evaluated AGAIN at DB lease time, not just in
 * the owner UI. Dhaka is UTC+06:00 with no daylight-saving clock changes.
 * These are marketing dispatch controls, never financial writers.
 */
export type G11DispatchPolicy=Readonly<{
  enabled:boolean;
  sendStartMinute:number;sendEndMinute:number;
  maxAttemptsPerMinute:number;dailyBudgetMinor:string;
}>;
export type G11PolicyDecision=Readonly<{
  allowed:boolean;reason:'OK'|'PAUSED'|'QUIET_HOURS'|'RATE_LIMIT'|'DAILY_BUDGET';
}>;
const MINOR=/^(0|[1-9][0-9]*)$/;
export function g11CheckDispatchPolicy(input:Readonly<{
  policy:G11DispatchPolicy;now:Date;attemptsLastMinute:number;
  reservedTodayMinor:string;nextReservationMinor:string;
}>):G11PolicyDecision{
  const {policy:p,now,attemptsLastMinute}=input;
  if(!Number.isFinite(now.getTime())||
     !Number.isSafeInteger(p.sendStartMinute)||p.sendStartMinute<0||
     !Number.isSafeInteger(p.sendEndMinute)||p.sendEndMinute>1440||
     p.sendStartMinute>=p.sendEndMinute||
     !Number.isSafeInteger(p.maxAttemptsPerMinute)||p.maxAttemptsPerMinute<1||
     p.maxAttemptsPerMinute>60||
     !Number.isSafeInteger(attemptsLastMinute)||attemptsLastMinute<0||
     ![p.dailyBudgetMinor,input.reservedTodayMinor,input.nextReservationMinor]
       .every(value=>MINOR.test(value)&&BigInt(value)<=9007199254740991n))
    throw Error('G11_DISPATCH_POLICY_INVALID');
  if(!p.enabled)return {allowed:false,reason:'PAUSED'};
  const minute=Math.floor((now.getTime()/60000+360)%1440+1440)%1440;
  if(minute<p.sendStartMinute||minute>=p.sendEndMinute)
    return {allowed:false,reason:'QUIET_HOURS'};
  if(attemptsLastMinute>=p.maxAttemptsPerMinute)
    return {allowed:false,reason:'RATE_LIMIT'};
  if(BigInt(input.reservedTodayMinor)+BigInt(input.nextReservationMinor)>
     BigInt(p.dailyBudgetMinor))
    return {allowed:false,reason:'DAILY_BUDGET'};
  return {allowed:true,reason:'OK'};
}
