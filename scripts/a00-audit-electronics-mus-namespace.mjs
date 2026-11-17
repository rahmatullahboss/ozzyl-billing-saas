/**
 * A00 read-only cross-branch SQL namespace audit.
 *
 * NEVER connects to any database, renames/moves migration SQL, updates the
 * manifest or authorizes a deployment. Uses Git objects from supplied refs.
 * This intentionally cannot prove whether migration 087+ was applied in any
 * non-production installation: that evidence must come from operator ledgers.
 *
 * Usage:
 *   node scripts/a00-audit-electronics-mus-namespace.mjs
 *   node scripts/a00-audit-electronics-mus-namespace.mjs --strict
 */
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';

export const HISTORICAL_PREFIX_LENGTH=72;
const ELECTRONICS='origin/integration/a00-electronics-final-review-20261116';
const MUS='origin/task/mus-final-canonical-integration-20261116';
const MAIN='origin/main';
export function parseManifest(source){
  const start=source.indexOf('export const MIGRATION_FILES=[');
  if(start<0)throw Error('MIGRATION_MANIFEST_NOT_FOUND');
  const tail=source.slice(start);
  const end=tail.indexOf('] as const;');
  if(end<0)throw Error('MIGRATION_MANIFEST_NOT_TERMINATED');
  const section=tail.slice(0,end);
  return [...section.matchAll(/'([0-9]{3}_[a-z0-9_]+\.sql)'/g)].map(m=>m[1]);
}
export function auditLineages(main,electronics,mus){
  if(main.length!==HISTORICAL_PREFIX_LENGTH)
    throw Error('MAIN_HISTORY_NOT_72: current main changed, reapprove baseline');
  for(const [label,list] of [['electronics',electronics],['mus',mus]]){
    if(JSON.stringify(list.slice(0,main.length))!==JSON.stringify(main))
      throw Error('HISTORICAL_PREFIX_DIVERGENCE: '+label);
    if(new Set(list).size!==list.length)
      throw Error('DUPLICATE_NAME_IN_SOURCE: '+label);
  }
  const names=(rows,label)=>rows.slice(main.length).map(name=>({
    source:label,name,version:Number(name.slice(0,3))
  }));
  const ele=names(electronics,'ELECTRONICS');
  const unit=names(mus,'MUS');
  const index=new Map(ele.map(e=>[e.version,e]));
  const collisions=unit.flatMap(m=>
    index.has(m.version)?[{version:m.version,electronics:index.get(m.version).name,mus:m.name}]:[]);
  const selectedNames=new Set(main);
  const proposal=[
    ...unit.map(x=>({...x,proposed:x.name})),
    ...ele.map((x,i)=>({...x,proposed:String(95+i).padStart(3,'0')+'_'+x.name.slice(4)}))
  ];
  if(proposal.some(x=>selectedNames.has(x.proposed))||
      new Set(proposal.map(x=>x.proposed)).size!==proposal.length)
    throw Error('PROPOSED_NAMESPACE_NOT_UNIQUE');
  const allVersions=new Set([...main,...proposal.map(x=>x.proposed)].map(name=>Number(name.slice(0,3))));
  if(allVersions.size!==main.length+proposal.length)
    throw Error('PROPOSED_NUMERIC_NAMESPACE_NOT_UNIQUE');
  return {
    status:collisions.length?'RELEASE_HOLD_NAMESPACE_COLLISION':'NO_NUMBER_COLLISION_NOT_RELEASE_APPROVAL',
    historicalCount:main.length,electronicsCount:ele.length,musCount:unit.length,
    collisions,proposal,
    conditions:[
      'Verify all relevant installed migration ledgers and checksums, not only production',
      'Proceed with candidate MUS 087-094 and Electronics 095-100 only if EVERY applied ledger has NO 087+',
      'Copy exact existing candidate SQL bytes into new never-applied names; never rewrite applied SQL',
      'Review SQL dependencies, application contracts, migration manifest, RLS, and additional reservations',
      'If any installed 087+ exists, STOP and design an additive bridge per installation',
      'Require combined PostgreSQL 18 fresh/upgrade/replay, financial reconciliation and independent release certification'
    ],
    certification:'NOT_CERTIFIED',
    databaseAccess:'NONE'
  };
}
function show(ref,file){
  return execFileSync('git',['show',ref+':'+file],{encoding:'utf8',maxBuffer:5*1024*1024});
}
function sha(content){return createHash('sha256').update(content).digest('hex');}
export function auditGitRefs(mainRef=MAIN,electronicsRef=ELECTRONICS,musRef=MUS){
  const main=parseManifest(show(mainRef,'src/migration-manifest.ts'));
  const electronics=parseManifest(show(electronicsRef,'src/migration-manifest.ts'));
  const mus=parseManifest(show(musRef,'src/migration-manifest.ts'));
  const report=auditLineages(main,electronics,mus);
  const hashes=report.proposal.map(p=>{
    const ref=p.source==='MUS'?musRef:electronicsRef;
    const bytes=show(ref,'sql/'+p.name);
    return {source:p.source,original:p.name,proposed:p.proposed,sha256:sha(bytes),
      sqlBytes:Buffer.byteLength(bytes,'utf8')};
  });
  return {...report,refs:{main:mainRef,electronics:electronicsRef,mus:musRef},
    sqlEvidence:hashes};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const strict=process.argv.includes('--strict');
  try{
    const report=auditGitRefs();
    process.stdout.write(JSON.stringify(report,null,2)+'\n');
    if(strict&&report.collisions.length)process.exitCode=2;
  }catch(error){
    process.stderr.write('A00_LINEAGE_AUDIT_FAILED '+String(error)+'\n');
    process.exitCode=1;
  }
}
