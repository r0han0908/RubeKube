'use strict';
// An opt-in integration smoke test: uses a new managed namespace in the dedicated profile.
const cluster=require('../lib/cluster');
const {loadPacks}=require('../lib/packs');
const {must,run}=require('../lib/process');
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function poll(ns,pack,timeout=180000){
 const deadline=Date.now()+timeout;let checks;
 do{checks=await cluster.verify(ns,pack.checks);console.log(checks.map(c=>(c.pass?'PASS ':'WAIT ')+c.label+': '+c.detail).join('\n'));if(checks.every(c=>c.pass))return;await sleep(3000)}while(Date.now()<deadline);
 throw Error('Recovery checks did not pass before the timeout.');
}
(async()=>{
 if(!(await cluster.status()).ready){console.error('Start the dedicated Minikube profile from KubeLab first, then rerun the smoke test.');process.exitCode=1;return}
 const packs=await loadPacks();
 // Exercise both an actual terminal remediation and a live manifest diff/apply.
 for(const id of ['crashloop','service']){
  const pack=packs.find(p=>p.id===id),ns=cluster.newNamespace();
  console.log('\n=== '+pack.title+' · '+ns+' ===');
  try{
   await cluster.deploy(ns,pack,s=>process.stdout.write(s));
   const initial=await cluster.verify(ns,pack.checks);
   if(initial.every(c=>c.pass))throw Error('Incident did not start in a failed state');
   if(id==='crashloop'){
    const access=await cluster.createTerminalAccess(ns);
    const external=args=>run('kubectl',['--kubeconfig',access.kubeconfigPath,...args],{env:{...process.env,KUBECONFIG:access.kubeconfigPath}});
    console.log('Checking native terminal namespace and RBAC…');
    const context=must(await external(['config','current-context']),'Native context unavailable').trim();if(context!==ns)throw Error('Incorrect native terminal context');
    const own=await external(['auth','can-i','create','deployments','-n',ns]);if(own.stdout.trim()!=='yes')throw Error('Learner cannot manage deployments in its lab');
    const outside=await external(['auth','can-i','create','deployments','-n','default']);if(outside.stdout.trim()!=='no')throw Error('Learner unexpectedly has permissions outside its lab');
    must(await external(['set','env','deployment/payments-api','DB_HOST=postgres']),'Native terminal remediation failed');
   }
   else{
    const yaml=await cluster.yaml(ns,'service','checkout');
    if(!yaml.includes('checkout-old'))throw Error('Expected broken selector not found');
    const changed=yaml.replace(/app:\s*checkout-old\b/,'app: checkout');
    must(await cluster.applyManifest(ns,changed,'validate'),'Manifest validation failed');
    const diff=await cluster.applyManifest(ns,changed,'diff');
    if(![0,1].includes(diff.code))throw Error('Diff failed: '+diff.stderr);
    must(await cluster.applyManifest(ns,changed,'apply'),'Manifest apply failed');
   }
   await poll(ns,pack);console.log('PASS '+pack.title);
  }finally{await cluster.deleteNamespace(ns,s=>process.stdout.write(s))}
 }
 console.log('\nLive smoke test passed; temporary namespaces cleaned.');
})().catch(e=>{console.error(e.message);process.exitCode=1});
