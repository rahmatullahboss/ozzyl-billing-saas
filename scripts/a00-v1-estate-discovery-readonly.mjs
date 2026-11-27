/**
 * Local Docker Compose discovery ONLY. Not an installation census, owner
 * attestation, PostgreSQL query, migration admission or production deploy.
 * Emits no environment variables, mounts, passwords, labels other than the
 * explicit Compose project+service names, or customer/business data.
 */
import {spawnSync} from 'node:child_process';
import assert from 'node:assert/strict';
const relevant=/(?:^ozzyl-billing(?:-local)?$|^nexopos-demo$|posnext|dealer|electronics)/i;
const qa=/^qa$|(?:^|[-_])(?:qa|agent|test|scratch)(?:[-_]|$)/i;
export function classifyComposeContainers(lines){
 const projects=new Map(),unattributed=[];
 for(const line of lines){
  if(typeof line!=='string'||!line)continue;
  const row=line.split('|');
  if(row.length!==5||row.some(v=>v.includes('\0')||v.includes('\n')))throw Error('DOCKER_INVENTORY_ROW_MALFORMED');
  const [name,project,service,state,image]=row;
  if(!/^[A-Za-z0-9_.-]{1,200}$/.test(name))throw Error('DOCKER_CONTAINER_NAME_UNSAFE');
  const identity=(project||name);
  if(qa.test(identity)||qa.test(name))continue;
  if(!relevant.test(identity)&&!relevant.test(name))continue;
  if(!project||project==='<no value>'){
   unattributed.push({container:name,state:state.toLowerCase()==='running'?'running':'not_running'});
   continue;
  }
  if(!/^[A-Za-z0-9_.-]{1,128}$/.test(project)||!service||!/^[A-Za-z0-9_.-]{1,128}$/.test(service))
   throw Error('COMPOSE_IDENTIFIERS_INVALID');
  const prev=projects.get(project)??[];
  prev.push({service,state:state.toLowerCase()==='running'?'running':'not_running',
   databaseKind:/postgres(?:ql)?/i.test(image)?'postgres':
     /mariadb|mysql/i.test(image)?'mariadb_or_mysql':'other'});
  projects.set(project,prev);
 }
 const standalonePosnextObservedOnHost=[...projects.keys(),...unattributed.map(x=>x.container)]
  .some(v=>/(?:^|[-_])posnext(?:[-_]|$)/i.test(v));
 const separateNexoposMariaDbDemoObserved=projects.has('nexopos-demo')&&
  projects.get('nexopos-demo').some(x=>x.databaseKind==='mariadb_or_mysql');
 return {source:'local-host-docker-compose-read-only',
  observedHostOnly:true,allInstallationsAttested:false,
  productionSqlAuthorized:false,independentOfflineOrRemoteInstallationsUnverified:true,
  standalonePosnextObservedOnHost,separateNexoposMariaDbDemoObserved,
  legacyPosnextGitBranchIsNotDeploymentEvidence:true,
  possibleProjects:[...projects].sort((a,b)=>a[0].localeCompare(b[0])).map(([project,services])=>({
   project,services:services.sort((a,b)=>a.service.localeCompare(b.service)),
   review:'OWNER_MUST_CLASSIFY_NOT_A_MIGRATION_AUTHORIZATION',
   migrationScope:project==='nexopos-demo'?'SEPARATE_MARIADB_DEMO_NOT_BILLING_PG231':
    project==='ozzyl-billing'?'KNOWN_CANONICAL_BILLING_PG18':
    project==='ozzyl-billing-local'?'LOCAL_BILLING_DEVELOPMENT_CANDIDATE':
    'UNCLASSIFIED_PROJECT_NEEDS_REVIEW'
  })),unattributed};
}
function main(){
 assert.equal(process.argv.length,2,'No arguments; read-only local host inventory only');
 const format='{{.Names}}|{{.Label "com.docker.compose.project"}}|'+
  '{{.Label "com.docker.compose.service"}}|{{.State}}|{{.Image}}';
 const r=spawnSync('docker',['ps','-a','--format',format],{
  encoding:'utf8',timeout:25000,maxBuffer:4*1024*1024});
 if(r.error||r.status!==0)throw Error('DOCKER_READ_ONLY_INVENTORY_UNAVAILABLE');
 const report=classifyComposeContainers(r.stdout.split('\n'));
 process.stdout.write(JSON.stringify(report,null,2)+'\n');
}
if(process.argv[1]?.endsWith('/a00-v1-estate-discovery-readonly.mjs'))main();
