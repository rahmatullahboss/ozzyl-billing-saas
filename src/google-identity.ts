import {OAuth2Client} from 'google-auth-library';
import {z} from 'zod';
export function validGoogleClientId(value:string){
  if(!value)return true;
  const suffix='.apps.googleusercontent.com';
  const prefix=value.endsWith(suffix)?value.slice(0,-suffix.length):'';
  const divider=prefix.indexOf('-');
  return value.length<=255&&divider>=6&&divider<prefix.length-2&&
    /^[0-9]+$/.test(prefix.slice(0,divider))&&
    /^[A-Za-z0-9_-]+$/.test(prefix.slice(divider+1));
}

export type GoogleIdentity={sub:string;email:string;emailVerified:boolean;name:string;hostedDomain:string|null;nonce:string;authoritative:boolean};
export type GoogleVerifier=(idToken:string,clientId:string)=>Promise<GoogleIdentity>;
const verifier=new OAuth2Client();
export async function verifyGoogleIdToken(assertion:string,audience:string):Promise<GoogleIdentity>{
  const claim=await verifySignedGoogleCredential(assertion,audience);
  if(!claim?.sub||claim.sub.length<6||claim.sub.length>255)throw new Error('Google subject invalid');
  if(!claim.email||!z.email().safeParse(claim.email.toLowerCase()).success)throw new Error('Google email invalid');
  if(claim.email_verified!==true||typeof claim.nonce!=='string'||!claim.nonce)throw new Error('Google email or nonce not verified');
  const email=claim.email.trim().toLowerCase();
  const name=(claim.name||email.split('@')[0]||'Google User').trim().slice(0,80);
  const hd=typeof claim.hd==='string'&&claim.hd.length>0?claim.hd.toLowerCase():null;
  return {sub:claim.sub,email,emailVerified:true,name:name.length>=2?name:'Google User',
    hostedDomain:hd,nonce:claim.nonce,authoritative:email.endsWith('@gmail.com')||(hd!==null&&email.endsWith('@'+hd))};
}
export async function verifySignedGoogleCredential(assertion:string,audience:string){
  const result=await verifier.verifyIdToken({idToken:assertion,audience});
  return result.getPayload();
}
