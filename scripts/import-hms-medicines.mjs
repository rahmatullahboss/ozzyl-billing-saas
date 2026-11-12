/**
 * G18 preflight: strict non-PHI HMS medicine-master NDJSON transfer.
 * The export must be exactly the approved master_drugs/generics/companies JOIN.
 * No patient, prescription, encounter, diagnosis, or clinical tenant fields.
 * Import is an OWNER-operated offline data transfer, never an API endpoint.
 */
import {createReadStream} from 'node:fs';
import {createHash} from 'node:crypto';
import {createInterface} from 'node:readline';
import {assertHmsReferenceSnapshot} from '../src/pharmacy/hms-import-reconcile.mjs';

const allowed=new Set(['id','brand_name','form','strength','price','pack_size','generic_name','company_name']);
const args=process.argv.slice(2);
const file=args[0],apply=args.includes('--apply'),dryRun=args.includes('--dry-run');
const expectedFlag=args.find(x=>x.startsWith('--expect-source-rows='));
const hashFlag=args.find(x=>x.startsWith('--approved-export-sha256='));
const approvedHash=hashFlag?hashFlag.slice('--approved-export-sha256='.length):null;
const expected=expectedFlag?Number(expectedFlag.slice('--expect-source-rows='.length)):null;
const flagError=args.slice(1).some(x=>!['--apply','--dry-run'].includes(x)&&
 !x.startsWith('--expect-source-rows=')&&!x.startsWith('--approved-export-sha256='));
if(!file||!file.endsWith('.ndjson')||apply===dryRun||flagError||
 (expectedFlag!==undefined&&(!Number.isSafeInteger(expected)||expected<1))||
 (approvedHash!==null&&!/^[a-f0-9]{64}$/.test(approvedHash))){
 console.error('Usage: node scripts/import-hms-medicines.mjs /private/export.ndjson (--dry-run | --apply --expect-source-rows=N --approved-export-sha256=HEX64)');
 process.exit(2);
}
if(apply&&(!process.env.DATABASE_OWNER_URL||
 process.env.OZZYL_HMS_MEDICINE_IMPORT_APPROVED!=='yes'||
 expected===null||!approvedHash)){
 console.error('APPLY_BLOCKED: owner DB URL, explicit approval, independently checked source count and approved exact export SHA-256 are required');
 process.exit(2);
}
function value(v,max){
 if(typeof v!=='string')return null;
 const s=v.trim();
 return s.length&&s.length<=max&&!/[\x00-\x1F]/.test(s)?s:null;
}
function minor(v){
 if(v===null||v===undefined||v==='')return null;
 if(typeof v!=='string'&&typeof v!=='number')return null;
 const s=String(v).trim();
 if(!/^\d+(?:\.\d{1,2})?$/.test(s))return null;
 const [whole,frac='']=s.split('.');
 const n=BigInt(whole)*100n+BigInt((frac+'00').slice(0,2));
 return n<=10000000000n?n.toString():null;
}
function mapRow(raw){
 if(!raw||typeof raw!=='object'||Array.isArray(raw)||
 Object.keys(raw).some(k=>!allowed.has(k)))return null;
 const key=typeof raw.id==='number'&&Number.isSafeInteger(raw.id)&&raw.id>0?
 String(raw.id):value(raw.id,160);
 if(!key||!/^[A-Za-z0-9][A-Za-z0-9_-]*$/.test(key))return null;
 const brand=value(raw.brand_name,160),generic=value(raw.generic_name,160),
 strength=value(raw.strength,120),form=value(raw.form,120),maker=value(raw.company_name,160);
 if(!brand||!generic||!strength||!form||!maker)return null;
 if(raw.price!==null&&raw.price!==undefined&&raw.price!==''&&minor(raw.price)===null)return null;
 const pack=raw.pack_size==null||raw.pack_size===''?null:value(String(raw.pack_size),160);
 if(raw.pack_size!=null&&raw.pack_size!==''&&!pack)return null;
 return [key,brand,generic,strength,form,maker,pack,minor(raw.price)];
}
const rows=new Map();
let sourceRows=0,invalid=0,duplicates=0,conflicting=0;
try{
 const digest=createHash('sha256');
 const input=createReadStream(file);
 input.on('data',bytes=>digest.update(bytes));
 const stream=createInterface({input,crlfDelay:Infinity});
 for await(const text of stream){
  if(!text.trim())continue;
  if(++sourceRows>100000)throw Error('EXPORT_ROW_LIMIT_EXCEEDED');
  if(text.length>12000){invalid++;continue}
  let raw;try{raw=JSON.parse(text)}catch{invalid++;continue}
  const row=mapRow(raw);
  if(!row){invalid++;continue}
  const old=rows.get(row[0]);
  if(old){
   if(JSON.stringify(old)!==JSON.stringify(row))conflicting++;
   else duplicates++;
  }else rows.set(row[0],row);
 }
 const exportSha256=digest.digest('hex');
 if(!rows.size)throw Error('NO_VALID_MEDICINE_ROWS');
 if(apply&&approvedHash!==exportSha256)throw Error('EXPORT_SHA256_MISMATCH');
 const audit={mode:apply?'APPLY':'DRY_RUN',exportRows:sourceRows,
  uniqueApprovedRows:rows.size,rejectedRows:invalid,duplicateSourceKeys:duplicates,
  conflictingSourceKeys:conflicting,importedRows:0,source:'HMS',exportSha256,dgdaVerified:false};
 if(dryRun){
  console.log(JSON.stringify(audit));
  if(invalid||conflicting)process.exitCode=1;
 }else{
  if(invalid||conflicting)throw Error('EXPORT_VALIDATION_FAILED');
  if(expected!==sourceRows)throw Error('SOURCE_COUNT_MISMATCH');
  // Import pg only after all validation: dry-run needs no database or credentials.
  const {default:pg}=await import('pg');
  const client=new pg.Client({connectionString:process.env.DATABASE_OWNER_URL});
  try{
   await client.connect();
   await client.query('BEGIN');
   const relation=await client.query("SELECT to_regclass('medicine_reference_catalog') AS relation");
   if(!relation.rows[0]?.relation)throw Error('PHARMACY_SCHEMA_NOT_INSTALLED');
   for(const row of rows.values())await client.query(
    `INSERT INTO medicine_reference_catalog
      (source,source_key,brand_name,generic_name,strength,dosage_form,manufacturer,pack_size,mrp_minor,source_verified)
      VALUES('HMS',$1,$2,$3,$4,$5,$6,$7,$8,false)
      ON CONFLICT(source,source_key) DO NOTHING`,row);
   const keys=[...rows.keys()];
   // Cross-check every field, not only count. Existing independently verified
   // metadata MUST be preserved; changed HMS entries require a separately
   // reviewed versioned refresh rather than overwrite on re-import.
   const counted=await client.query(
    `SELECT source_key,brand_name,generic_name,strength,dosage_form,
            manufacturer,pack_size,mrp_minor::text AS mrp_minor
       FROM medicine_reference_catalog
      WHERE source='HMS' AND source_key=ANY($1::text[])`,[keys]);
   assertHmsReferenceSnapshot(rows,counted.rows);
   await client.query('COMMIT');
   console.log(JSON.stringify({...audit,importedRows:rows.size}));
  }catch(e){
   await client.query('ROLLBACK').catch(()=>undefined);
   throw e;
  }finally{await client.end().catch(()=>undefined)}
 }
}catch(e){
 console.error('HMS_MEDICINE_IMPORT_BLOCKED',e instanceof Error?e.message:'UNKNOWN');
 process.exitCode=1;
}
