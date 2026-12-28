'use strict';
const fs=require('node:fs/promises');
const path=require('node:path');
const crypto=require('node:crypto');
const {run,must}=require('./process');
const {resourceName,KNOWN}=require('./packs');
const terminalAccess=require('./terminal-access');
const ROOT=path.resolve(__dirname,'..','.kubelab-runtime');
const PROFILE='kubelab-sre-'+crypto.createHash('sha256').update(ROOT).digest('hex').slice(0,8);
const CONFIG=path.join(ROOT,'kubeconfig');
const env={...process.env,KUBECONFIG:CONFIG,MINIKUBE_HOME:path.join(ROOT,'minikube-home')};
const driver=process.env.KUBELAB_DRIVER||'docker';
const cpus=process.env.KUBELAB_CPUS||'2',memory=process.env.KUBELAB_MEMORY||'4096';
const base=['--kubeconfig',CONFIG,'--context',PROFILE];
let tools=null;
async function setupFiles(){
 await fs.mkdir(env.MINIKUBE_HOME,{recursive:true,mode:0o700});
 try{await fs.writeFile(CONFIG,'apiVersion: v1\nkind: Config\nclusters: []\ncontexts: []\nusers: []\ncurrent-context: ""\n',{flag:'wx',mode:0o600})}catch(e){if(e.code!=='EEXIST')throw e}
}
async function inspectTools(){
 await setupFiles();
 const [m,k]=await Promise.all([run('minikube',['version'],{env,timeout:10000}),run('kubectl',['version','--client'],{env,timeout:10000})]);
 tools={minikube:m.code===0,kubectl:k.code===0,driver,profile:PROFILE,detail:m.code===0?m.stdout.trim().split('\n')[0]:'Minikube not found or unavailable'};
 return tools;
}
function mini(args,opts={}){return run('minikube',['-p',PROFILE,...args],{env,...opts})}
async function status(){
 const t=await inspectTools();
 if(!t.minikube||!t.kubectl)return {...t,ready:false,detail:[!t.minikube?'Install minikube':'',!t.kubectl?'Install kubectl':''].filter(Boolean).join(' · ')};
 const r=await mini(['status','-o','json'],{timeout:10000});
 try{const j=JSON.parse(r.stdout);return {...t,ready:r.code===0&&j.Host==='Running'&&j.Kubelet==='Running'&&j.APIServer==='Running',detail:r.code===0?'Dedicated Minikube cluster running':(j.Host||'Not running')+' · '+(j.APIServer||'API unavailable')}}catch{return {...t,ready:false,detail:'Dedicated cluster not running'}}
}
async function start(onOutput){
 const t=await inspectTools();if(!t.minikube||!t.kubectl)throw Error('Install Minikube, kubectl and a supported Minikube driver (Docker recommended), then retry.');
 const r=await mini(['start','--driver='+driver,'--cpus='+cpus,'--memory='+memory],{timeout:15*60*1000,onOutput});
 must(r,'Minikube start failed');const ready=await status();if(!ready.ready)throw Error('Minikube start returned but the API is not ready. '+ready.detail);return ready;
}
function validNamespace(ns){return typeof ns==='string'&&/^kubelab-[a-f0-9]{12}$/.test(ns)}
function admin(args,opts={}){return run('kubectl',[...base,...args],{env,...opts})}
function learner(ns,args,opts={}){
 if(!validNamespace(ns))throw Error('Invalid lab namespace');
 return run('kubectl',[...base,'--namespace',ns,'--as','system:serviceaccount:'+ns+':learner','--as-group=system:authenticated','--as-group=system:serviceaccounts','--as-group=system:serviceaccounts:'+ns,...args],{env,...opts});
}
function labelGuard(ns){return {'kubelab.io/managed':'true','kubelab.io/session':ns}}
function newNamespace(){return 'kubelab-'+crypto.randomBytes(6).toString('hex')}
const api=(kind,version,metadata,body)=>({apiVersion:version,kind,metadata,...body});
async function createNamespace(ns,log){
 if(!validNamespace(ns))throw Error('Invalid namespace');
 const metadata={name:ns,labels:{...labelGuard(ns),'pod-security.kubernetes.io/enforce':'baseline','pod-security.kubernetes.io/audit':'restricted','pod-security.kubernetes.io/warn':'restricted'}};
 must(await admin(['create','-f','-'],{input:JSON.stringify(api('Namespace','v1',metadata,{}))}),'Create lab namespace');
 const verbs=['get','list','watch','create','update','patch','delete','deletecollection'];
 const rules=[
  {apiGroups:[''],resources:['pods','services','endpoints','configmaps','secrets','persistentvolumeclaims','serviceaccounts'],verbs},
  {apiGroups:[''],resources:['events','pods/log'],verbs:['get','list','watch']},
  {apiGroups:['events.k8s.io'],resources:['events'],verbs:['get','list','watch']},
  {apiGroups:[''],resources:['pods/exec','pods/attach','pods/portforward'],verbs:['create','get']},
  {apiGroups:['apps'],resources:['deployments','statefulsets','daemonsets','replicasets','deployments/scale','statefulsets/scale','replicasets/scale'],verbs},
  {apiGroups:['batch'],resources:['jobs','cronjobs'],verbs},
  {apiGroups:['networking.k8s.io'],resources:['networkpolicies','ingresses'],verbs},
  {apiGroups:['autoscaling'],resources:['horizontalpodautoscalers'],verbs},
  {apiGroups:['discovery.k8s.io'],resources:['endpointslices'],verbs:['get','list','watch']},
  {apiGroups:['metrics.k8s.io'],resources:['pods'],verbs:['get','list']},
 ];
 const objects=[
  api('ServiceAccount','v1',{name:'learner',namespace:ns},{automountServiceAccountToken:false}),
  api('Role','rbac.authorization.k8s.io/v1',{name:'kubelab-learner',namespace:ns},{rules}),
  api('RoleBinding','rbac.authorization.k8s.io/v1',{name:'kubelab-learner',namespace:ns},{subjects:[{kind:'ServiceAccount',name:'learner',namespace:ns}],roleRef:{apiGroup:'rbac.authorization.k8s.io',kind:'Role',name:'kubelab-learner'}}),
  api('ResourceQuota','v1',{name:'kubelab-budget',namespace:ns},{spec:{hard:{pods:'30',services:'15','services.nodeports':'0','services.loadbalancers':'0',persistentvolumeclaims:'12','requests.storage':'20Gi','count/deployments.apps':'15','count/configmaps':'30','count/jobs.batch':'15'}}}),
 ];
 must(await admin(['apply','-f','-'],{input:JSON.stringify({apiVersion:'v1',kind:'List',items:objects})}),'Set lab RBAC and quota');
 // The namespace default account receives no Kubernetes API token by default.
 let defaultAccount;
 for(let i=0;i<15;i++){
  defaultAccount=await admin(['-n',ns,'patch','serviceaccount','default','--type=merge','-p','{"automountServiceAccountToken":false}']);
  if(defaultAccount.code===0)break;
  await new Promise(resolve=>setTimeout(resolve,500));
 }
 must(defaultAccount,'Disable default API token');
 log?.('Namespace '+ns+' provisioned with learner RBAC and baseline Pod Security.\n');
}
async function deleteNamespace(ns,log){
 if(!validNamespace(ns))throw Error('Refusing to delete an invalid namespace');
 const r=await admin(['get','namespace',ns,'-o','json','--ignore-not-found']);
 must(r,'Inspect namespace before cleanup');if(!r.stdout.trim()){await terminalAccess.close(ROOT,ns);return}
 const obj=JSON.parse(r.stdout);
 if(obj.metadata?.labels?.['kubelab.io/managed']!=='true'||obj.metadata?.labels?.['kubelab.io/session']!==ns)throw Error('Refusing to delete non-KubeLab namespace');
 must(await admin(['delete','namespace',ns,'--wait=true','--timeout=180s'],{timeout:200000,onOutput:log}),'Clean lab namespace');
 await terminalAccess.close(ROOT,ns);
}
function safeRef(kind,name){if(!KNOWN.has(kind)||!resourceName.test(name||''))throw Error('Invalid resource reference');return [kind,name]}
async function applyManifest(ns,manifest,mode){
 if(typeof manifest!=='string'||!manifest.trim()||manifest.length>200000)throw Error('Manifest must be YAML/JSON, 1–200KB');
 const verb=mode==='diff'?'diff':mode==='replace'?'replace':'apply';
 const args=[verb,'-f','-'];
 if(mode==='validate')args.push('--dry-run=server');
 const r=await learner(ns,args,{input:manifest,timeout:90000});return r;
}
async function getJSON(ns,kind,name){
 safeRef(kind,name);const r=await learner(ns,['get',kind,name,'-o','json','--ignore-not-found']);
 must(r,'Read '+kind+'/'+name);return r.stdout.trim()?JSON.parse(r.stdout):null;
}
async function yaml(ns,kind,name){safeRef(kind,name);return must(await learner(ns,['get',kind,name,'-o','yaml','--show-managed-fields=false']),'Read YAML')}
async function collect(ns){
 const kinds=['deployments','statefulsets','daemonsets','replicasets','pods','services','endpoints','configmaps','persistentvolumeclaims','jobs','cronjobs','networkpolicies','horizontalpodautoscalers','ingresses'];
 const r=await learner(ns,['get',kinds.join(','),'-o','json'],{timeout:25000});must(r,'Read namespace resources');
 const objects=JSON.parse(r.stdout).items||[];
 return objects.map(o=>{
  const k=o.kind,m=o.metadata||{},st=o.status||{},sp=o.spec||{};
  let status='Present',ready='—',tone='neutral';
  if(k==='Pod'){const cs=st.containerStatuses||[];const count=cs.filter(c=>c.ready).length;ready=count+'/'+(sp.containers||[]).length;
   const bad=cs.find(c=>c.state?.waiting?.reason&&c.state.waiting.reason!=='ContainerCreating');
   status=bad?.state?.waiting?.reason||st.phase||'Pending';if(st.phase==='Running'&&count!==(sp.containers||[]).length)status=bad?.state?.waiting?.reason||'Not Ready';
   tone=st.phase==='Succeeded'||status==='Running'?'good':'bad';
  } else if(k==='Deployment'||k==='StatefulSet'||k==='ReplicaSet'){ready=(st.readyReplicas||0)+'/'+(sp.replicas??1);status=(st.readyReplicas||0)===(sp.replicas??1)?'Ready':'Progressing';tone=status==='Ready'?'good':'warn'}
  else if(k==='DaemonSet'){ready=(st.numberReady||0)+'/'+(st.desiredNumberScheduled||0);status=st.numberReady===st.desiredNumberScheduled?'Ready':'Progressing';tone=status==='Ready'?'good':'warn'}
  else if(k==='Service'){status=sp.type;ready=sp.clusterIP||'—'}
  else if(k==='Endpoints'){const count=(o.subsets||[]).reduce((a,s)=>a+(s.addresses||[]).length,0);status=count?'Ready endpoints':'No endpoints';ready=String(count);tone=count?'good':'bad'}
  else if(k==='PersistentVolumeClaim'){status=st.phase||'Pending';ready=st.capacity?.storage||sp.resources?.requests?.storage||'—';tone=status==='Bound'?'good':'warn'}
  else if(k==='Job'){status=st.succeeded?'Complete':st.failed?'Failed':'Running';tone=st.succeeded?'good':st.failed?'bad':'warn'}
  return {kind:k,name:m.name,status,ready,tone,created:m.creationTimestamp,namespace:m.namespace,labels:m.labels||{}};
 });
}
async function verify(ns,checks){
 return Promise.all(checks.map(async c=>{
  try{
   const kind=c.type==='deploymentReady'?'deployment':c.type==='serviceEndpoints'?'endpoints':c.type==='pvcBound'?'pvc':c.type==='podReady'?'pod':c.resource;
   const o=await getJSON(ns,kind,c.name);let pass=false,detail='Resource not found';
   if(o){
    if(c.type==='deploymentReady'){
     const desired=o.spec?.replicas??1,ready=o.status?.readyReplicas||0,available=o.status?.availableReplicas||0;
     pass=desired>=(c.min??1)&&ready===desired&&available===desired&&(o.status?.observedGeneration||0)>=(o.metadata?.generation||0)&&(o.status?.updatedReplicas||0)===desired;detail=ready+'/'+desired+' ready · '+available+' available · '+(o.status?.updatedReplicas||0)+' updated';
    }else if(c.type==='serviceEndpoints'){const n=(o.subsets||[]).reduce((a,s)=>a+(s.addresses||[]).length,0);pass=n>=(c.min??1);detail=n+' ready endpoints'}
    else if(c.type==='pvcBound'){pass=o.status?.phase==='Bound';detail=o.status?.phase||'Pending'}
    else if(c.type==='podReady'){pass=o.status?.conditions?.some(x=>x.type==='Ready'&&x.status==='True')||false;detail=o.status?.phase||'Pending'}
    else if(c.type==='resourceExists'){pass=true;detail='Resource exists'}
    else if(c.type==='fieldEquals'){const value=c.path.split('.').reduce((a,k)=>a==null?undefined:a[k],o);pass=JSON.stringify(value)===JSON.stringify(c.equals);detail='Actual: '+(value===undefined?'missing':JSON.stringify(value))+' · Expected: '+JSON.stringify(c.equals)}
    else if(c.type==='arrayContains'){const value=c.path.split('.').reduce((a,k)=>a==null?undefined:a[k],o);pass=Array.isArray(value)&&value.some(item=>item&&Object.entries(c.match).every(([k,v])=>JSON.stringify(item[k])===JSON.stringify(v)));detail=pass?'Matching array entry found':'Required array entry not found'}
   }
   return {label:c.label,pass,detail};
  }catch(e){return {label:c.label,pass:false,detail:e.message}}
 }));
}
async function deploy(ns,pack,log){
 await createNamespace(ns,log);
 log('Applying scenario manifests…\n');
 const dry=await applyManifest(ns,pack.manifest,'validate');must(dry,'Scenario manifest validation failed');
 const r=await applyManifest(ns,pack.manifest,'apply');log(must(r,'Apply scenario manifests')+'\n');
 for(const name of pack.waitFor||[]){log('Waiting for healthy baseline '+name+'…\n');must(await learner(ns,['rollout','status','deployment/'+name,'--timeout=240s'],{timeout:260000,onOutput:log}),'Baseline readiness');}
 for(const f of pack.faults||[]){log('Injecting fault: '+f.resource+'/'+f.name+'\n');safeRef(f.resource,f.name);must(await learner(ns,['patch',f.resource,f.name,'--type='+ (f.type||'merge'),'-p',JSON.stringify(f.patch)]),'Inject fault')}
 log('Scenario ready. Watch Kubernetes reconcile resources.\n');
}
async function createTerminalAccess(ns){return terminalAccess.issue({root:ROOT,profile:PROFILE,ns,admin})}
async function stopCluster(){return mini(['stop'],{timeout:180000})}
async function deleteCluster(){const r=await mini(['delete'],{timeout:180000});if(r.code===0)await terminalAccess.closeAll(ROOT);return r}
module.exports={setupFiles,inspectTools,status,start,validNamespace,newNamespace,admin,learner,deleteNamespace,deploy,applyManifest,yaml,collect,verify,createTerminalAccess,stopCluster,deleteCluster,ROOT,PROFILE};
