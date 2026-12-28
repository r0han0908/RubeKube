'use strict';
// External-terminal credentials are minted per managed namespace. Never copy admin credentials.
const fs=require('node:fs/promises');
const path=require('node:path');
const crypto=require('node:crypto');
const NS=/^kubelab-[a-f0-9]{12}$/;
const quotePosix=x=>"'"+String(x).replace(/'/g,"'\\''")+"'";
const quoteFish=x=>"'"+String(x).replace(/\\/g,'\\\\').replace(/'/g,"\\'")+"'";
const quotePS=x=>"'"+String(x).replace(/'/g,"''")+"'";
function assertNamespace(ns){if(typeof ns!=='string'||!NS.test(ns))throw Error('Invalid lab namespace')}
function paths(root,ns){assertNamespace(ns);const dir=path.join(root,'terminal',ns);return {dir,kubeconfig:path.join(dir,'kubeconfig.json'),activate:path.join(dir,'activate.sh')}}
function isolateCluster(raw,profile){
 const context=raw?.contexts?.find(x=>x.name===profile)?.context;
 const c=raw?.clusters?.find(x=>x.name===context?.cluster)?.cluster;
 if(!c||typeof c.server!=='string'||!c.server.startsWith('https://')||c['insecure-skip-tls-verify']||typeof c['certificate-authority-data']!=='string'||!c['certificate-authority-data']){
  throw Error('Dedicated Minikube context does not have a verifiable HTTPS endpoint and embedded CA. Start or repair the cluster first.');
 }
 const cluster={server:c.server,'certificate-authority-data':c['certificate-authority-data']};
 if(typeof c['tls-server-name']==='string'&&c['tls-server-name'])cluster['tls-server-name']=c['tls-server-name'];
 return cluster;
}
function tokenExpiry(token,now=Date.now()){
 try{
  if(typeof token!=='string'||!/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(token))throw Error();
  const exp=JSON.parse(Buffer.from(token.split('.')[1],'base64url').toString('utf8')).exp;
  if(!Number.isFinite(exp)||exp*1000<=now)throw Error();
  return new Date(exp*1000).toISOString();
 }catch{throw Error('Kubernetes did not return a usable, unexpired service-account token.')}
}
function makeConfig(cluster,ns,token){
 assertNamespace(ns);
 const context=ns, user='learner-'+ns;
 return {apiVersion:'v1',kind:'Config',preferences:{},clusters:[{name:'kubelab',cluster}],contexts:[{name:context,context:{cluster:'kubelab',user,namespace:ns}}],users:[{name:user,user:token?{token}:{}}],'current-context':context};
}
function activationScript(kubeconfig,ns){
 return [
  '# Generated locally by KubeLab. Source in your existing bash or zsh shell.',
  'if [ ! -r '+quotePosix(kubeconfig)+' ]; then echo "KubeLab credential file missing. Reconnect in the app." >&2; return 1; fi',
  'if [ "${_KUBELAB_ACTIVE+x}" != x ]; then',
  '  if [ "${KUBECONFIG+x}" = x ]; then _KUBELAB_PREVIOUS_SET=1; _KUBELAB_PREVIOUS_CONFIG=$KUBECONFIG; else _KUBELAB_PREVIOUS_SET=0; fi',
  '  _KUBELAB_ACTIVE=1',
  'fi',
  'export KUBECONFIG='+quotePosix(kubeconfig),
  'kubelab_leave() {',
  '  if [ "${_KUBELAB_PREVIOUS_SET:-0}" = 1 ]; then export KUBECONFIG="$_KUBELAB_PREVIOUS_CONFIG"; else unset KUBECONFIG; fi',
  '  unset _KUBELAB_ACTIVE _KUBELAB_PREVIOUS_SET _KUBELAB_PREVIOUS_CONFIG',
  '  unset -f kubelab_leave 2>/dev/null || true',
  '  printf "%s\\n" "Previous KUBECONFIG restored."',
  '}',
  'printf "%s\\n" '+quotePosix('KubeLab context: '+ns+' · run kubectl get pods; use kubelab_leave when finished.'),
  ''
 ].join('\n');
}
async function privateWrite(file,text){
 await fs.mkdir(path.dirname(file),{recursive:true,mode:0o700});
 const tmp=file+'.'+crypto.randomBytes(6).toString('hex')+'.tmp';
 try{
  await fs.writeFile(tmp,text,{mode:0o600,flag:'wx'});
  await fs.rename(tmp,file);
  // chmod is meaningful on Unix; Windows uses the user's directory ACL.
  if(process.platform!=='win32')await fs.chmod(file,0o600);
 }finally{await fs.rm(tmp,{force:true})}
}
function describe(root,ns,expiresAt){
 const p=paths(root,ns);
 return {namespace:ns,context:ns,expiresAt,kubeconfigPath:p.kubeconfig,
  commands:{posix:'source '+quotePosix(p.activate),fish:'set -gx KUBECONFIG '+quoteFish(p.kubeconfig),powershell:'$env:KUBECONFIG = '+quotePS(p.kubeconfig)},
  check:'kubectl config current-context\nkubectl get pods',disconnect:'kubelab_leave'};
}
async function issue({root,profile,ns,admin,now=Date.now()}){
 assertNamespace(ns);
 const exists=await admin(['get','namespace',ns,'-o','json']);
 if(exists.code!==0)throw Error('Active lab namespace is unavailable. Reset the incident and retry.');
 let namespace;
 try{namespace=JSON.parse(exists.stdout)}catch{throw Error('Could not inspect lab namespace.')}
 if(namespace.metadata?.labels?.['kubelab.io/managed']!=='true'||namespace.metadata?.labels?.['kubelab.io/session']!==ns)throw Error('Refusing to issue credentials outside a managed lab namespace.');
 const raw=await admin(['config','view','--raw','--flatten','-o','json']);
 if(raw.code!==0)throw Error('Could not read the dedicated cluster configuration.');
 let config;try{config=JSON.parse(raw.stdout)}catch{throw Error('Invalid dedicated cluster configuration.')}
 const cluster=isolateCluster(config,profile);
 // Never include captured command output in errors: token or admin configuration must not leak.
 const r=await admin(['-n',ns,'create','token','learner','--duration=4h'],{timeout:15000});
 if(r.code!==0)throw Error('Could not create a short-lived learner token. Check the Kubernetes API and refresh terminal access.');
 const token=r.stdout.trim(),expiresAt=tokenExpiry(token,now),p=paths(root,ns);
 await privateWrite(p.kubeconfig,JSON.stringify(makeConfig(cluster,ns,token),null,2)+'\n');
 await privateWrite(p.activate,activationScript(p.kubeconfig,ns));
 return describe(root,ns,expiresAt);
}
async function close(root,ns){
 const p=paths(root,ns);
 // Leave a tokenless config pinned to the same API. Old terminal tabs fail closed instead
 // of accidentally picking up some other context; never reuse this file for another lab.
 let existing;try{existing=JSON.parse(await fs.readFile(p.kubeconfig,'utf8'))}catch(e){if(e.code==='ENOENT')return;throw Error('Unable to scrub the closed lab terminal file.')}
 const cluster=existing.clusters?.find(c=>c.name==='kubelab')?.cluster;
 if(!cluster||existing['current-context']!==ns)throw Error('Unexpected terminal configuration; refusing to overwrite it.');
 await privateWrite(p.kubeconfig,JSON.stringify(makeConfig(cluster,ns,null),null,2)+'\n');
 await privateWrite(p.activate,'# This lab has ended.\necho "This KubeLab session has ended. Launch a new scenario and copy its connection command." >&2\nreturn 1\n');
}
async function closeAll(root){
 let names;try{names=await fs.readdir(path.join(root,'terminal'))}catch(e){if(e.code==='ENOENT')return;throw e}
 for(const ns of names)if(NS.test(ns))await close(root,ns);
}
module.exports={issue,close,closeAll,paths,makeConfig,isolateCluster,tokenExpiry,activationScript,describe};
