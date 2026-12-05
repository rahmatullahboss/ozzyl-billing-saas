#!/usr/bin/env node
/** Read-only accounting-agent coordination preflight.
 * Flags shared dirty paths and already reserved migration numbers before merge.
 * It does NOT lock GitHub, identify active people, rewrite history, or remove worktrees.
 * Run after git fetch origin main, again immediately before merge/deploy.
 */
import {execFileSync} from 'node:child_process';
import {existsSync} from 'node:fs';
import {basename} from 'node:path';
const run=(dir,args)=>execFileSync('git',args,{cwd:dir,encoding:'utf8',
 timeout:15000,stdio:['ignore','pipe','pipe']}).trim();
const root=run(process.cwd(),['rev-parse','--show-toplevel']);
const origin=run(root,['rev-parse','origin/main']);
const current=run(root,['rev-parse','HEAD']);
const parseTree=(s)=>s.split(/\n\n+/).map(block=>{
 const lines=block.split('\n');
 return {path:lines.find(x=>x.startsWith('worktree '))?.slice(9),
   head:lines.find(x=>x.startsWith('HEAD '))?.slice(5),
   branch:lines.find(x=>x.startsWith('branch '))?.slice(7)??'DETACHED'};
}).filter(x=>x.path&&x.head);
const worktrees=parseTree(run(root,['worktree','list','--porcelain']));
const accounting=(x)=>/pos-gl04|pos-gl05|pos-gl06|pos-gl07|pos-v11-opening/.test(basename(x.path));
const statusFiles=(dir)=>{
 const out=execFileSync('git',['status','--porcelain=v1','--untracked-files=all'],
  {cwd:dir,encoding:'utf8',timeout:15000,stdio:['ignore','pipe','pipe']}).replace(/\\n$/,'');
 return out.split('\n').filter(Boolean).map(line=>{
  const body=line.slice(3);return body.includes(' -> ')?body.split(' -> ').at(-1):body;
 });
};
const mine=new Set([
 ...run(root,['diff','--name-only',run(root,['merge-base','origin/main','HEAD']),'HEAD']).split('\n').filter(Boolean),
 ...statusFiles(root)
]);
const peers=[];
for(const w of worktrees.filter(x=>x.path!==root&&accounting(x))){
 if(!existsSync(w.path))continue;
 try{peers.push({worktree:basename(w.path),branch:w.branch,
  changes:statusFiles(w.path)});}catch{peers.push({worktree:basename(w.path),
   branch:w.branch,changes:[],unreadable:true});}
}
const overlaps=peers.flatMap(peer=>peer.changes.filter(path=>mine.has(path))
 .map(path=>({with:peer.worktree,path})));
const latest=run(root,['show','origin/main:src/migration-manifest.ts']);
const numbered=[...latest.matchAll(/'([0-9]{3})_[^']+\.sql'/g)].map(x=>Number(x[1]));
const lastReserved=Math.max(...numbered);
const nextMigration=(lastReserved+1).toString().padStart(3,'0');
const newNumbered=[...mine].filter(f=>/^sql\/\d{3}_.*\.sql$/.test(f) &&
 !latest.includes("'"+f.slice(4)+"'"));
const collisions=newNumbered.filter(f=>Number(f.slice(4,7))<=lastReserved);
const peerNewNumbers=new Set(peers.flatMap(peer=>peer.changes)
 .filter(f=>/^sql\/\d{3}_.*\.sql$/.test(f))
 .map(f=>Number(f.slice(4,7))));
const peerNumberCollisions=newNumbered.filter(f=>peerNewNumbers.has(Number(f.slice(4,7))));
let nextAvailable=lastReserved+1;
while(peerNewNumbers.has(nextAvailable))nextAvailable++;
const mainIsAncestor=(()=>{try{
 run(root,['merge-base','--is-ancestor','origin/main','HEAD']);return true;
}catch{return false;}})();
const result={mode:'READ_ONLY_AGENT_COORDINATION',main:origin.slice(0,12),
 current:current.slice(0,12),branch:run(root,['branch','--show-current']),
 nextFromMain:nextMigration,nextUnclaimedCandidate:String(nextAvailable).padStart(3,'0'),
 peerPendingMigrationNumbers:[...peerNewNumbers].sort((a,b)=>a-b),worktreesTotal:worktrees.length,
 accountingPeersScanned:peers.length,dirtyAccountingPeers:peers.filter(x=>x.changes.length>0),
 candidateChangedPaths:[...mine].sort(),overlaps,numberCollisions:collisions,
 peerNumberCollisions,
 mainIsAncestor,ready:overlaps.length===0&&collisions.length===0&&
 peerNumberCollisions.length===0&&peers.every(p=>!p.unreadable)&&mainIsAncestor};
console.log(JSON.stringify(result,null,2));
if(process.argv.includes('--enforce')&&!result.ready)process.exitCode=2;
