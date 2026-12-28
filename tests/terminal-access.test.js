'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const os=require('node:os');
const path=require('node:path');
const {spawnSync}=require('node:child_process');
const t=require('../lib/terminal-access');
const ns='kubelab-0123456789ab',profile='kubelab-test-profile';
function jwt(exp){return Buffer.from('{"alg":"RS256"}').toString('base64url')+'.'+Buffer.from(JSON.stringify({exp})).toString('base64url')+'.fake'}
const raw={contexts:[{name:'other',context:{cluster:'other',user:'prod'}},{name:profile,context:{cluster:'cluster-one',user:'admin'}}],clusters:[{name:'other',cluster:{server:'https://prod.invalid','certificate-authority-data':'prod-ca'}},{name:'cluster-one',cluster:{server:'https://127.0.0.1:9999','certificate-authority-data':'dGVzdA==','tls-server-name':'test-server','proxy-url':'https://ignored.invalid'}}],users:[{name:'admin',user:{'client-key-data':'ADMIN_KEY_NEVER_COPY',token:'ADMIN_TOKEN_NEVER_COPY'}}]};
test('native kubeconfig includes only the selected Minikube CA, namespace and learner token',()=>{
 const token=jwt(Math.floor(Date.now()/1000)+3600),cluster=t.isolateCluster(raw,profile),cfg=t.makeConfig(cluster,ns,token);
 assert.equal(cfg['current-context'],ns);
 assert.equal(cfg.contexts[0].context.namespace,ns);
 assert.equal(cfg.clusters[0].cluster.server,'https://127.0.0.1:9999');
 assert.equal(cfg.clusters[0].cluster['proxy-url'],undefined);
 assert.equal(cfg.users[0].user.token,token);
 assert.ok(!JSON.stringify(cfg).includes('ADMIN_'));
 assert.ok(!JSON.stringify(cfg).includes('prod.invalid'));
 assert.throws(()=>t.isolateCluster(raw,'missing'),/HTTPS/);
 assert.throws(()=>t.paths('/tmp','../../default'),/Invalid lab namespace/);
 assert.throws(()=>t.tokenExpiry(jwt(1)),/unexpired/);
});
test('issue creates a private credential and a shell activation command; close scrubs the token',async()=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),"kubelab test's "));
 const calls=[],token=jwt(Math.floor(Date.now()/1000)+3600);
 async function admin(args){
  calls.push(args);
  if(args[0]==='get')return {code:0,stdout:JSON.stringify({metadata:{labels:{'kubelab.io/managed':'true','kubelab.io/session':ns}}})};
  if(args[0]==='config')return {code:0,stdout:JSON.stringify(raw)};
  if(args.includes('token'))return {code:0,stdout:token+'\n'};
  throw Error('unexpected command');
 }
 try{
  const c=await t.issue({root,profile,ns,admin});
  assert.equal(c.namespace,ns);assert.ok(c.commands.posix.startsWith('source '));assert.ok(c.commands.fish.includes('KUBECONFIG'));assert.ok(c.commands.powershell.includes('KUBECONFIG'));
  assert.ok(!JSON.stringify(c).includes(token));
  assert.deepEqual(calls[2],['-n',ns,'create','token','learner','--duration=4h']);
  const conf=JSON.parse(await fs.readFile(c.kubeconfigPath,'utf8'));assert.equal(conf.users[0].user.token,token);
  if(process.platform!=='win32')assert.equal((await fs.stat(c.kubeconfigPath)).mode&0o777,0o600);
  // Bash integration: source twice then restore the precise original kubeconfig value.
  if(process.platform!=='win32'){
   const bash=spawnSync('bash',['-c',c.commands.posix+' >/dev/null; '+c.commands.posix+' >/dev/null; printf "%s\\n" "$KUBECONFIG"; kubelab_leave >/dev/null; printf "%s\\n" "$KUBECONFIG"'],{encoding:'utf8',env:{...process.env,KUBECONFIG:'prior config'}});
   if(!bash.error){assert.equal(bash.status,0,bash.stderr);assert.deepEqual(bash.stdout.trim().split('\n'),[c.kubeconfigPath,'prior config'])}
   const env={...process.env};delete env.KUBECONFIG;
   const unset=spawnSync('bash',['-c',c.commands.posix+' >/dev/null; kubelab_leave >/dev/null; [ "${KUBECONFIG+x}" != x ]'],{env,encoding:'utf8'});
   if(!unset.error)assert.equal(unset.status,0,unset.stderr);
  }
  await t.close(root,ns);
  const closed=JSON.parse(await fs.readFile(c.kubeconfigPath,'utf8'));
  assert.deepEqual(closed.users[0].user,{});
  assert.equal(closed['current-context'],ns);
  assert.ok((await fs.readFile(t.paths(root,ns).activate,'utf8')).includes('lab has ended'));
 }finally{await fs.rm(root,{recursive:true,force:true})}
});
test('refuses unmanaged namespaces before reading config or requesting a token',async()=>{
 let calls=0;
 await assert.rejects(t.issue({root:'/unused',profile,ns,admin:async()=>{calls++;return {code:0,stdout:'{"metadata":{"labels":{}}}'}}}),/managed lab namespace/);
 assert.equal(calls,1);
});
test('credential errors do not reveal token or admin configuration',async()=>{
 let calls=0;
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'kubelab-test-'));
 try{
 await assert.rejects(t.issue({root,profile,ns,admin:async()=>{
  calls++;if(calls===1)return {code:0,stdout:JSON.stringify({metadata:{labels:{'kubelab.io/managed':'true','kubelab.io/session':ns}}})};
  if(calls===2)return {code:0,stdout:JSON.stringify(raw)};
  return {code:1,stdout:'SECRET_ADMIN_TOKEN',stderr:'SECRET_ADMIN_TOKEN'};
 }}),e=>/learner token/.test(e.message)&&!e.message.includes('SECRET_ADMIN_TOKEN'));
 }finally{await fs.rm(root,{recursive:true,force:true})}
});
