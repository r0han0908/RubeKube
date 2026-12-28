'use strict';
const http=require('node:http');
const fs=require('node:fs/promises');
const path=require('node:path');
const crypto=require('node:crypto');
const clusterDefault=require('./lib/cluster');
const packsDefault=require('./lib/packs');
const {commandArgs}=require('./lib/commands');
const publicDir=path.resolve(__dirname,'public');
const MIME={'.html':'text/html; charset=utf-8','.js':'application/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.json':'application/json; charset=utf-8','.svg':'image/svg+xml'};
function createServer(options={}){
 const cluster=options.cluster||clusterDefault,packs=options.packs||packsDefault;
 const statePath=options.statePath===undefined?path.join(cluster.ROOT,'active-session.json'):options.statePath;
 const token=crypto.randomBytes(24).toString('hex');
 let lab=null,job=null,runningCommand=false,clusterInfo={ready:false,detail:'Checking Minikube and kubectl…',profile:cluster.PROFILE};
 let stateReady=false;
 async function persist(){if(!statePath)return;await fs.mkdir(path.dirname(statePath),{recursive:true});const tmp=statePath+'.tmp';await fs.writeFile(tmp,JSON.stringify(lab,null,2),{mode:0o600});await fs.rename(tmp,statePath)}
 const init=(async()=>{
  if(statePath){try{const saved=JSON.parse(await fs.readFile(statePath,'utf8'));if(saved&&cluster.validNamespace(saved.namespace)){lab=saved;if(lab.phase==='provisioning')lab.phase='failed'}}catch(e){if(e.code!=='ENOENT')console.warn('Session recovery:',e.message)}}
  stateReady=true;
  try{clusterInfo=await cluster.status()}catch(e){clusterInfo={ready:false,profile:cluster.PROFILE,detail:e.message}}
 })();
 function result(res,status,data){res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});res.end(JSON.stringify(data))}
 function body(req){return new Promise((resolve,reject)=>{let data='',size=0;req.on('data',chunk=>{size+=chunk.length;if(size>400000){reject(Error('Request too large'));return}data+=chunk.toString()});req.on('end',()=>{try{resolve(data?JSON.parse(data):{})}catch{reject(Error('Invalid JSON request'))}});req.on('error',reject)})}
 function assertIdle(){if(!stateReady)throw Error('Server initializing. Try again shortly.');if(job?.state==='running'||runningCommand)throw Error('A lab operation is still running. Wait for it to finish.')}
 function assertLab(){assertIdle();if(!lab||lab.phase!=='ready')throw Error('Launch a scenario in the live cluster first.');if(!clusterInfo.ready)throw Error('Start the Minikube cluster first.')}
 function report(){return {cluster:clusterInfo,lab:lab?{...lab,pack:undefined}:null,job};}
 function startJob(label,work){
  assertIdle();job={id:crypto.randomUUID(),label,state:'running',started:Date.now(),log:'',error:null};
  const item=job;
  const log=line=>{item.log=(item.log+String(line)).slice(-30000)};
  Promise.resolve().then(()=>work(log)).then(()=>{item.state='succeeded';item.ended=Date.now()}).catch(e=>{item.state='failed';item.error=e.message;log('\nERROR: '+e.message+'\n');item.ended=Date.now()});
  return item;
 }
 async function openTerminalAccess(){
  lab.connection=await cluster.createTerminalAccess(lab.namespace);
  lab.connectionError=null;
  await persist();
  return lab.connection;
 }
 async function startLab(id,log){
  if(!clusterInfo.ready)throw Error('Start Minikube before launching labs.');
  const pack=(await packs.loadPacks()).find(p=>p.id===id);if(!pack)throw Error('Scenario pack not found.');
  if(lab){log('Cleaning previous lab namespace '+lab.namespace+'…\n');await cluster.deleteNamespace(lab.namespace,log)}
  lab={id:pack.id,title:pack.title,pack,namespace:cluster.newNamespace(),phase:'provisioning',started:Date.now(),checks:[],solved:false};
  await persist();
  try{await cluster.deploy(lab.namespace,pack,log);lab.phase='ready';await persist()}catch(e){lab.phase='failed';await persist();throw e}
  try{await openTerminalAccess();log('Your terminal connection is ready. Copy the shell command from the dashboard.\n')}catch(e){lab.connectionError=e.message;await persist();log('Lab launched; terminal credentials need attention. Use Connect / refresh credentials.\n')}
 }
 const server=http.createServer(async(req,res)=>{
  const host=req.headers.host||'';
  if(!/^(?:127\.0\.0\.1|localhost)(?::\d+)?$/i.test(host)){res.writeHead(403);return res.end('Local access only')}
  const url=new URL(req.url,'http://'+host),pathname=url.pathname;
  if(pathname.startsWith('/api/')){
   if(req.method!=='GET'&&req.method!=='POST')return result(res,405,{error:'Method not allowed'});
   // Origin check plus a per-process token: a malicious remote webpage cannot trigger local operations.
   if(req.method==='POST'&&(req.headers['x-kubelab-token']!==token||req.headers.origin&&req.headers.origin!=='http://'+host))return result(res,403,{error:'Local request token/origin rejected'});
   try{
    if(req.method==='GET'){
     if(pathname==='/api/bootstrap')return result(res,200,{token,...report(),packs:await packs.loadPacks()});
     if(pathname==='/api/status')return result(res,200,report());
     if(pathname==='/api/packs')return result(res,200,{packs:await packs.loadPacks()});
     if(pathname==='/api/resources'){if(!lab||lab.phase!=='ready'||job?.state==='running'||!clusterInfo.ready)return result(res,200,{rows:[]});return result(res,200,{rows:await cluster.collect(lab.namespace)})}
     if(pathname==='/api/yaml'){assertLab();return result(res,200,{yaml:await cluster.yaml(lab.namespace,url.searchParams.get('kind'),url.searchParams.get('name'))})}
     return result(res,404,{error:'Unknown API route'});
    }
    const b=await body(req);
    if(pathname==='/api/cluster/refresh'){assertIdle();clusterInfo=await cluster.status();return result(res,200,report())}
    if(pathname==='/api/cluster/start'){
     return result(res,202,{job:startJob('Starting dedicated Minikube',async log=>{clusterInfo=await cluster.start(log)})});
    }
    if(pathname==='/api/cluster/stop'){
     return result(res,202,{job:startJob('Stopping Minikube profile',async log=>{const r=await cluster.stopCluster();log(r.stdout+r.stderr);if(r.code!==0)throw Error(r.stderr||'Stop failed');clusterInfo=await cluster.status()})});
    }
    if(pathname==='/api/lab/start'){
     if(typeof b.id!=='string')throw Error('Select a scenario.');
     return result(res,202,{job:startJob('Launching lab',log=>startLab(b.id,log))});
    }
    if(pathname==='/api/lab/reset'){
     if(!lab)throw Error('No active lab');const id=lab.id;return result(res,202,{job:startJob('Resetting incident',log=>startLab(id,log))});
    }
    if(pathname==='/api/lab/cleanup'){
     if(!lab)throw Error('No active lab');return result(res,202,{job:startJob('Removing lab namespace',async log=>{await cluster.deleteNamespace(lab.namespace,log);lab=null;await persist()})});
    }
    if(pathname==='/api/packs/install'){assertIdle();if(lab?.id===b.pack?.id)throw Error('End the active lab before replacing its pack.');const p=await packs.installPack(b.pack);return result(res,200,{pack:p,packs:await packs.loadPacks()})}
    if(pathname==='/api/terminal/connect'){
     assertLab();runningCommand=true;
     try{return result(res,200,{connection:await openTerminalAccess()})}catch(e){lab.connectionError=e.message;await persist();throw e}finally{runningCommand=false}
    }
    if(pathname==='/api/terminal'){
     assertLab();const command=commandArgs(b.command);
     if(command.edit)return result(res,200,{edit:command.edit,yaml:await cluster.yaml(lab.namespace,command.edit.kind,command.edit.name)});
     runningCommand=true;
     try{const r=await cluster.learner(lab.namespace,command.args,{timeout:60000});return result(res,200,{code:r.code,stdout:r.stdout,stderr:r.stderr})}finally{runningCommand=false}
    }
    if(pathname==='/api/manifest'){
     assertLab();if(!['validate','diff','apply','replace'].includes(b.mode))throw Error('Unknown manifest action');
     runningCommand=true;try{const r=await cluster.applyManifest(lab.namespace,b.yaml,b.mode);return result(res,200,{code:r.code,stdout:r.stdout,stderr:r.stderr})}finally{runningCommand=false}
    }
    if(pathname==='/api/verify'){
     assertLab();runningCommand=true;try{lab.checks=await cluster.verify(lab.namespace,lab.pack.checks);lab.solved=lab.checks.every(c=>c.pass);if(lab.solved&&!lab.finished)lab.finished=Date.now();await persist();return result(res,200,{checks:lab.checks,solved:lab.solved})}finally{runningCommand=false}
    }
    return result(res,404,{error:'Unknown API route'});
   }catch(e){return result(res,400,{error:e.message})}
  }
  if(req.method!=='GET'&&req.method!=='HEAD'){res.writeHead(405);return res.end('Method not allowed')}
  try{
   const name=decodeURIComponent(pathname),file=path.resolve(publicDir,'.'+(name==='/'?'/index.html':name));
   if(!file.startsWith(publicDir+path.sep)){res.writeHead(403);return res.end('Forbidden')}
   const bytes=await fs.readFile(file);res.writeHead(200,{'Content-Type':MIME[path.extname(file)]||'application/octet-stream','Cache-Control':'no-cache','X-Content-Type-Options':'nosniff','Content-Security-Policy':"default-src 'self'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'self' data:; object-src 'none'; frame-ancestors 'none'"});return res.end(req.method==='HEAD'?undefined:bytes);
  }catch(e){res.writeHead(404);res.end('Not found')}
 });
 server.ready=init;return server;
}
if(require.main===module){
 const portArg=process.argv.indexOf('--port');const port=Number(portArg>=0?process.argv[portArg+1]:process.env.PORT||8080);if(!Number.isInteger(port)||port<1||port>65535)throw Error('Invalid port');const server=createServer();
 server.listen(port,'127.0.0.1',()=>console.log('KubeLab 2.1: http://localhost:'+port+'\nLive cluster is optional. Start it from the web UI.\nPress Ctrl+C to stop the web server; the cluster is not deleted.'));
}
module.exports={createServer};
