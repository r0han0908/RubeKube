'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {loadPacks,validatePack}=require('../lib/packs');
const {tokenize,commandArgs}=require('../lib/commands');
const {validNamespace,newNamespace}=require('../lib/cluster');
test('ten unique built-in packs validate and each has manifests and meaningful checks',async()=>{
 const p=(await loadPacks()).filter(x=>x.source==='Built-in');assert.equal(p.length,10);assert.equal(new Set(p.map(x=>x.id)).size,10);
 for(const x of p){assert.equal(validatePack(x).id,x.id);const manifest=JSON.parse(x.manifest);assert.equal(manifest.kind,'List');assert.ok(manifest.items.length>0);assert.ok(x.checks.length>=2);assert.ok(x.hints.length>=2)}
 const rollback=p.find(x=>x.id==='rollout');assert.deepEqual(rollback.waitFor,['frontend']);assert.equal(rollback.faults[0].resource,'deployment');
});
test('pack validation rejects traversal, unsafe fault/check resources and missing checks',async()=>{
 const p=(await loadPacks())[0];
 for(const invalid of [{...p,id:'../../bad'},{...p,checks:[]},{...p,faults:[{resource:'clusterrolebinding',name:'x',patch:{}}]},{...p,checks:[{type:'fieldEquals',resource:'node',name:'node',path:'x',equals:1,label:'x'}]}])assert.throws(()=>validatePack(invalid),/Invalid pack/);
});
test('Kubernetes namespaces are generated uniquely and validated',()=>{
 const n=newNamespace();assert.ok(validNamespace(n));assert.notEqual(n,newNamespace());for(const bad of ['default','kube-system','kubelab-sre-lab','../../x'])assert.equal(validNamespace(bad),false);
});
test('kubectl commands preserve quoted patches and exec arguments without shell',()=>{
 const text='kubectl patch service checkout -p \'{"spec":{"selector":{"app":"checkout"}}}\'';
 assert.deepEqual(tokenize(text),['kubectl','patch','service','checkout','-p','{"spec":{"selector":{"app":"checkout"}}}']);
 assert.deepEqual(commandArgs(text).args,tokenize(text).slice(1));
 assert.deepEqual(commandArgs('kubectl exec pod/foo -- sh -c "echo hello | cat"').args,['exec','pod/foo','--','sh','-c','echo hello | cat']);
 assert.deepEqual(commandArgs('kubectl edit deployment/example').edit,{kind:'deployment',name:'example'});
 assert.deepEqual(commandArgs('kubectl edit service demo').edit,{kind:'service',name:'demo'});
});
test('blocks arbitrary shell, cross-context attempts and host file flags',()=>{
 for(const bad of ['ls /','kubectl get pods; echo x','kubectl get pods | cat','kubectl get pods --context=prod','kubectl get pods --kubeconfig=/tmp/k','kubectl get pods -n kube-system','kubectl get pods -Ak','kubectl get pods --as=admin','kubectl get --raw=/api','kubectl create configmap x --from-file=/etc/passwd','kubectl patch svc x --patch-file=/tmp/x','kubectl get pods -o go-template-file=/tmp/x','kubectl create deployment x --edit','kubectl get pods --watch','kubectl exec pod/foo -it -- sh','kubectl cp /tmp/my-file pod/foo:/tmp','kubectl apply -f /tmp/foo','kubectl proxy','kubectl config use-context prod'])assert.throws(()=>commandArgs(bad),undefined,bad);
});
