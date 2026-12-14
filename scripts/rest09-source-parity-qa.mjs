/** REST09 exact historical/forward source parity gate.
 * Compares git blob SHA1 of every SQL file in the candidate branch's
 * authoritative manifest to the files used by disposable PG18 rehearsal.
 * No network, no DB access, no source mutation.
 *
 * node scripts/rest09-source-parity-qa.mjs expected-sql-blobs.json historical-sql/ forward-sql/
 */
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {fileURLToPath} from 'node:url';
const root=resolve(fileURLToPath(new URL('..',import.meta.url)));
const expectedPath=resolve(process.argv[2]??join(root,'expected-sql-blobs.json'));
const oldDir=resolve(process.argv[3]??join(root,'sql'));
const newDir=resolve(process.argv[4]??join(root,'sql'));
const meta=JSON.parse(readFileSync(expectedPath,'utf8'));
if(!/^[a-f0-9]{40}$/.test(meta.ref)||!Array.isArray(meta.expected)||
  meta.expected.length<333)throw Error('Expected official git-tree manifest missing');
const errors=[];
let match=0,bytes=0;
for(const file of meta.expected){
 if(!/^[0-9]{3}_[A-Za-z0-9_.-]+\.sql$/.test(file.filename)||!/^[a-f0-9]{40}$/.test(file.gitBlob)){
  errors.push('INVALID_DECLARATION:'+file.filename);continue;
 }
 const p=join(Number(file.filename.slice(0,3))>=301?newDir:oldDir,file.filename);
 try{
  const content=readFileSync(p);bytes+=content.length;
  const blob=createHash('sha1').update(Buffer.from('blob '+content.length+'\0')).update(content).digest('hex');
  if(blob!==file.gitBlob)errors.push(file.filename+' expected='+file.gitBlob+' actual='+blob);
  else match++;
 }catch(error){errors.push(file.filename+' FILE_MISSING '+String(error).slice(0,90));}
}
console.log('REST09_SQL_SOURCE_PARITY '+JSON.stringify({
 candidate:meta.ref,expected:meta.expected.length,matching:match,bytes,mismatches:errors.slice(0,25)
}));
if(errors.length)process.exitCode=1;
else console.log('REST09_SQL_SOURCE_PARITY_PASS '+match+'/'+meta.expected.length);
