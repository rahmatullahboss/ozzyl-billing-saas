/**
 * A00 pure, read-only candidate namespace gate.
 * This does not install SQL or grant privileges. It reserves two additive
 * REVIEW numbers while refusing to treat them as registered migrations.
 */
import {readFileSync,existsSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {MIGRATION_FILES} from '../src/migration-manifest.js';

const repo=resolve(fileURLToPath(new URL('..',import.meta.url)));
export const proposed=Object.freeze([
  Object.freeze({name:'102_g10_non_cash_exchange_allocation.sql',
    source:'sql/candidates/079_g10_non_cash_exchange_allocation.sql'}),
  Object.freeze({name:'103_g10_physical_cash_split_evidence.sql',
    source:'docs/commerce/UNNUMBERED_G10_REAL_CASH_SPLIT_A00_PROPOSAL.sql'})
]);
const digest=buf=>createHash('sha256').update(buf).digest('hex');
export function auditG10CandidateNamespace(root=repo,manifest=MIGRATION_FILES){
 const versions=new Map();
 const collisions=[];
 for(const filename of manifest){
   const version=Number(filename.slice(0,3));
   if(versions.has(version))collisions.push({version,
     a:versions.get(version),b:filename});
   versions.set(version,filename);
 }
 const results=proposed.map(candidate=>{
   const version=Number(candidate.name.slice(0,3));
   if(versions.has(version))
     collisions.push({version,a:versions.get(version),b:candidate.name});
   versions.set(version,candidate.name);
   const staged='sql/candidates/'+candidate.name;
   const stagedPath=resolve(root,staged),sourcePath=resolve(root,candidate.source);
   const stagedBytes=existsSync(stagedPath)?readFileSync(stagedPath):null;
   const sourceBytes=existsSync(sourcePath)?readFileSync(sourcePath):null;
   return {
     name:candidate.name,version,stagedSource:staged,origin:candidate.source,
     originalSha256:sourceBytes?digest(sourceBytes):null,
     stagedSha256:stagedBytes?digest(stagedBytes):null,
     exactByteCopy:Boolean(sourceBytes&&stagedBytes&&sourceBytes.equals(stagedBytes)),
     unregistered:!manifest.includes(candidate.name)
   };
 });
 const first=manifest.map(x=>Number(x.slice(0,3))).filter(n=>Number.isInteger(n)).at(-1);
 const safe=collisions.length===0&&first===101&&
  results.every(r=>r.exactByteCopy&&r.unregistered)&&
  results.map(x=>x.version).join(',')==='102,103';
 return {safe,canonicalLastNumber:first,registeredCount:manifest.length,
   proposed:results,collisions,
   policy:'SOURCE_ONLY_NO_AUTO_MIGRATION_NO_PRODUCTION_GRANT'};
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 const result=auditG10CandidateNamespace();
 console.log(JSON.stringify(result,null,2));
 if(!result.safe)process.exitCode=2;
}
