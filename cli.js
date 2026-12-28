'use strict';
const cluster=require('./lib/cluster');
(async()=>{
 await cluster.setupFiles();
 const cmd=process.argv[2];
 if(cmd==='connect'){
  const statePath=require('node:path').join(cluster.ROOT,'active-session.json');
  let lab;try{lab=JSON.parse(await require('node:fs/promises').readFile(statePath,'utf8'))}catch{throw Error('Launch a scenario in the KubeLab dashboard first.')}
  if(lab?.phase!=='ready'||!lab.connection||!cluster.validNamespace(lab.namespace))throw Error('Launch a lab, then use Connect / refresh credentials in the dashboard.');
  if(Date.parse(lab.connection.expiresAt)<=Date.now())throw Error('Terminal credential expired. Refresh credentials in the dashboard.');
  console.log('Paste into YOUR current shell (do not execute npm run in place of source):\n');
  console.log(lab.connection.commands[process.argv.includes('--fish')?'fish':process.argv.includes('--powershell')?'powershell':'posix']);
  console.log('\nVerify your context: kubectl config current-context\nThen: kubectl get pods');return;
 }
 if(cmd==='delete'&&!process.argv.includes('--confirm'))throw Error('This permanently deletes the dedicated KubeLab profile and its lab data. Re-run npm run cluster:delete -- --confirm to proceed.');
 const r=cmd==='stop'?await cluster.stopCluster():cmd==='delete'?await cluster.deleteCluster():null;
 if(!r)throw Error('Supported commands: connect, stop, delete');
 if(cmd==='delete'&&r.code===0)await require('node:fs/promises').rm(require('node:path').join(cluster.ROOT,'active-session.json'),{force:true});
 console.log(r.stdout);console.error(r.stderr);process.exitCode=r.code===0?0:1;
})().catch(e=>{console.error(e.message);process.exitCode=1});
