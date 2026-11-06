/** SQL bigint/NUMERIC amount -> exact JS minor units, fail closed instead of silently rounding.
 * Keep public V1 numeric JSON shape for existing shops while totals remain within
 * Number.MAX_SAFE_INTEGER. A future decimal-string contract needs a separate version.
 */
export function reportMinor(value:unknown):number{
  if(typeof value!=='string'&&typeof value!=='bigint'&&typeof value!=='number')
    throw new Error('REPORT_AMOUNT_INVALID');
  const source=String(value);
  if(!/^-?\d+$/.test(source))throw new Error('REPORT_AMOUNT_INVALID');
  const n=BigInt(source);
  if(n>BigInt(Number.MAX_SAFE_INTEGER)||n<-BigInt(Number.MAX_SAFE_INTEGER))
    throw new Error('REPORT_AMOUNT_OVERFLOW');
  return Number(n);
}
export function addReportMinor(a:number,b:number):number{
  if(!Number.isSafeInteger(a)||!Number.isSafeInteger(b)||!Number.isSafeInteger(a+b))
    throw new Error('REPORT_AMOUNT_OVERFLOW');
  return a+b;
}
