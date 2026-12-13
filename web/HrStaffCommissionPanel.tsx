import React,{useEffect,useRef,useState} from 'react';
import {formatPayrollTaka,parsePayrollTaka} from '../shared/hr-payroll-preview.ts';
export type StaffCommissionReview={shopId:string;employeeId:string;period:string;cashierUserId:string;targetMinor:string;rateBps:number;basis:'ABOVE_TARGET'|'ALL_ON_TARGET';eligibleMinor:string;eligibleCount:number;commissionMinor:string;sourceDigest:string;previewDigest:string;sourcePolicy:'FULLY_PAID_IMMEDIATE_NO_RETURNS_V1'};
type Draft={id:string;employeeId:string;period:string;revision:number;status:'DRAFT'|'APPROVED';baseSalaryMinor:number;additionalEarningsMinor:number;deductionsMinor:number;commissionReview?:StaffCommissionReview|null};
const money=(v:string|number)=>'৳'+formatPayrollTaka(Number(v));
function validMinor(s:unknown){return typeof s==='string'&&/^\d+$/.test(s)&&Number.isSafeInteger(Number(s));}
export function validCommissionReview(r:StaffCommissionReview,shopId:string,employeeId:string,period:string){
 if(!r||r.shopId!==shopId||r.employeeId!==employeeId||r.period!==period||!r.cashierUserId||r.sourcePolicy!=='FULLY_PAID_IMMEDIATE_NO_RETURNS_V1'||!validMinor(r.targetMinor)||!validMinor(r.eligibleMinor)||!validMinor(r.commissionMinor)||!Number.isInteger(r.rateBps)||r.rateBps<0||r.rateBps>10000||!Number.isInteger(r.eligibleCount)||r.eligibleCount<0||r.eligibleCount>10000||!['ABOVE_TARGET','ALL_ON_TARGET'].includes(r.basis)||! /^[0-9a-f]{64}$/.test(r.sourceDigest)||! /^[0-9a-f]{64}$/.test(r.previewDigest))return false;
 const sales=BigInt(r.eligibleMinor),target=BigInt(r.targetMinor),base=r.basis==='ABOVE_TARGET'?(sales>target?sales-target:0n):(sales>=target?sales:0n);
 return BigInt(r.commissionMinor)===base*BigInt(r.rateBps)/10000n;
}
async function req<T>(url:string,method='GET',body?:unknown):Promise<T>{const r=await fetch(url,{method,credentials:'same-origin',cache:'no-store',redirect:'error',headers:{Accept:'application/json','x-ozzyl-client':'1',...(body===undefined?{}:{'content-type':'application/json'})},...(body===undefined?{}:{body:JSON.stringify(body)})});if(!r.ok)throw Error('HTTP_'+r.status);return r.json() as Promise<T>;}
export function HrStaffCommissionPanel({shopId,draft,onApplied}:{shopId:string;draft:Draft;onApplied:()=>void}){
 const [open,setOpen]=useState(false),[target,setTarget]=useState(draft.commissionReview?formatPayrollTaka(Number(draft.commissionReview.targetMinor)):''),[rate,setRate]=useState(draft.commissionReview?formatPayrollTaka(draft.commissionReview.rateBps):''),[basis,setBasis]=useState<StaffCommissionReview['basis']>(draft.commissionReview?.basis??'ABOVE_TARGET'),[other,setOther]=useState(formatPayrollTaka(draft.additionalEarningsMinor-Number(draft.commissionReview?.commissionMinor??0))),[review,setReview]=useState<StaffCommissionReview|null>(null),[reason,setReason]=useState(''),[confirmed,setConfirmed]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const running=useRef(false),alive=useRef(true),base='/api/shops/'+encodeURIComponent(shopId)+'/hr/payroll';
 useEffect(()=>{alive.current=true;return()=>{alive.current=false;};},[]);
 function reset(){setReview(null);setConfirmed(false);setError('');}
 function input(){const targetMinor=parsePayrollTaka(target),rateBps=parsePayrollTaka(rate);if(rateBps>10000)throw Error('RATE');return {employeeId:draft.employeeId,period:draft.period,targetMinor,rateBps,basis};}
 async function preview(){if(running.current)return;let v:ReturnType<typeof input>;try{v=input();}catch{setError('সঠিক Target এবং ০–১০০% Rate লিখুন।');return;}
 running.current=true;setBusy(true);reset();try{const r=await req<StaffCommissionReview>(base+'/commission/preview','POST',v);if(!validCommissionReview(r,shopId,draft.employeeId,draft.period)||r.targetMinor!==String(v.targetMinor)||r.rateBps!==v.rateBps||r.basis!==v.basis)throw Error('PREVIEW');setReview(r);}catch{setError('Commission source যাচাই হয়নি। Employee-এর unique POS user binding ও invoice evidence যাচাই করুন।');}finally{running.current=false;setBusy(false);}}
 let otherMinor:number|null=null;try{otherMinor=parsePayrollTaka(other);}catch{}
 const total=otherMinor===null||!review?null:otherMinor+Number(review.commissionMinor);
 const valid=total!==null&&total<=1000000000000&&draft.deductionsMinor<=draft.baseSalaryMinor+total;
 async function apply(){if(running.current||!review||!valid||!confirmed||otherMinor===null||reason.trim().length<8||!crypto.randomUUID)return;
 const v=input(),requestId=crypto.randomUUID(),saved=review;
 running.current=true;setBusy(true);setError('');setConfirmed(false);
 try{
 const a=await req<any>(base+'/commission','PUT',{...v,draftId:draft.id,expectedRevision:draft.revision,requestId,previewDigest:saved.previewDigest,otherEarningsMinor:otherMinor,reason:reason.trim(),confirmedAttribution:true});
 const fresh=await req<any>(base+'?employeeId='+encodeURIComponent(draft.employeeId)+'&period='+encodeURIComponent(draft.period));
 const matches=(x:any)=>x&&x.shopId===shopId&&x.employeeId===draft.employeeId&&x.period===draft.period&&x.status==='DRAFT'&&x.revision===draft.revision+1&&x.requestId===requestId&&x.commissionApplied===true&&x.commissionReview?.previewDigest===saved.previewDigest&&validCommissionReview(x.commissionReview,shopId,draft.employeeId,draft.period)&&x.additionalEarningsMinor===total&&x.baseSalaryMinor===draft.baseSalaryMinor&&x.deductionsMinor===draft.deductionsMinor&&x.reason===reason.trim();
 if(fresh.shopId!==shopId||fresh.employeeId!==draft.employeeId||fresh.period!==draft.period||!matches(a)||!matches(fresh.record)||a.id!==fresh.record.id)throw Error('UNCONFIRMED');
 if(alive.current)onApplied();
 }catch{if(alive.current){setReview(null);setError('Commission draft ফল নিশ্চিত নয় বা source বদলেছে। Payroll পুনরায় লোড করুন।');}}
 finally{running.current=false;if(alive.current)setBusy(false);}
 }
 return <section aria-label="Staff target and commission"><h4>Staff Target &amp; Commission</h4><p>মাসে তৈরি, বর্তমানে fully recorded-paid, সরাসরি cashier-attributed invoice; tracked order, void, refund, return বা payment correction বাদ। Tax বাদ দেওয়া sales নয়; invoice total ভিত্তি। Owner attribution যাচাই করবেন। Approval-এর সময় source আবার মিলবে।</p>
 <button type="button" disabled={busy} aria-expanded={open} onClick={()=>{reset();setOpen(v=>!v);}}>Staff commission</button>
 {open&&<fieldset disabled={busy}><legend>Monthly target and rate</legend>
 <label>Sales target (৳) <input inputMode="decimal" value={target} onChange={e=>{setTarget(e.target.value);reset();}}/></label>
 <label>Commission rate (%) <input inputMode="decimal" value={rate} onChange={e=>{setRate(e.target.value);reset();}}/></label>
 <label>Commission basis <select value={basis} onChange={e=>{setBasis(e.target.value as StaffCommissionReview['basis']);reset();}}><option value="ABOVE_TARGET">Above target only</option><option value="ALL_ON_TARGET">All eligible sales once target met</option></select></label>
 <button type="button" onClick={()=>void preview()}>Review eligible sales</button>
 {error&&<p role="alert">{error}</p>}
 {review&&<><p>Eligible invoices {review.eligibleCount} · Sales {money(review.eligibleMinor)} · Commission {money(review.commissionMinor)}</p>
 <label>Other earnings excluding commission (৳) <input inputMode="decimal" value={other} onChange={e=>{setOther(e.target.value);setConfirmed(false);}}/></label>
 <p>Total additional earnings: {total===null?'Review required':money(total)}</p>
 <label>Commission review reason <input maxLength={300} value={reason} onChange={e=>{setReason(e.target.value);setConfirmed(false);}}/></label>
 <label><input type="checkbox" checked={confirmed} onChange={e=>setConfirmed(e.target.checked)}/> Cashier attribution, eligible sales এবং অন্য earnings-এ commission পুনরায় অন্তর্ভুক্ত হয়নি যাচাই করেছি।</label>
 <button type="button" disabled={!confirmed||!valid||reason.trim().length<8} onClick={()=>void apply()}>Apply reviewed commission to draft</button></>}
 </fieldset>}
 </section>;
}
