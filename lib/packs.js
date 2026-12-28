'use strict';
const fs=require('node:fs/promises');
const path=require('node:path');
const PACKS=path.resolve(__dirname,'..','packs');
const CUSTOM=path.join(PACKS,'custom');
const TYPES=new Set(['deploymentReady','serviceEndpoints','pvcBound','podReady','fieldEquals','arrayContains','resourceExists']);
const KNOWN=new Set(['deployment','deployments','deploy','statefulset','statefulsets','daemonset','daemonsets','replicaset','replicasets','rs','pod','pods','po','service','services','svc','endpoints','ep','endpointslice','endpointslices','configmap','configmaps','cm','secret','secrets','persistentvolumeclaim','persistentvolumeclaims','pvc','job','jobs','cronjob','cronjobs','networkpolicy','networkpolicies','horizontalpodautoscaler','horizontalpodautoscalers','hpa','ingress','ingresses','serviceaccount','serviceaccounts','sa','event','events']);
const slug=/^[a-z0-9](?:[a-z0-9-]{0,47}[a-z0-9])?$/;
const resourceName=/^[a-z0-9](?:[a-z0-9.-]{0,251}[a-z0-9])?$/;
const nonempty=(x,max)=>typeof x==='string'&&x.trim().length>0&&x.length<=max;
function fail(m){throw new Error('Invalid pack: '+m)}
function validatePack(p){
 if(!p||typeof p!=='object'||Array.isArray(p))fail('expected JSON object');
 if(p.version!==1)fail('version must be 1');
 if(!slug.test(p.id||''))fail('id must be a lowercase slug (up to 49 characters)');
 for(const k of ['title','category','description','briefing'])if(!nonempty(p[k],k==='briefing'?4000:k==='description'?500:100))fail(k+' is required');
 if(p.symptoms!==undefined&&!nonempty(p.symptoms,1500))fail('symptoms must be optional nonempty text (max 1500 characters)');
 if(!['Beginner','Intermediate','Advanced'].includes(p.difficulty))fail('difficulty must be Beginner, Intermediate or Advanced');
 if(!Array.isArray(p.hints)||p.hints.length<1||p.hints.length>8||p.hints.some(x=>!nonempty(x,2000)))fail('hints must have 1–8 text entries');
 if(typeof p.manifest!=='string'||p.manifest.length>200000||!p.manifest.trim())fail('manifest must be nonempty YAML or JSON string, max 200KB');
 if(p.waitFor!==undefined&&(!Array.isArray(p.waitFor)||p.waitFor.length>8||p.waitFor.some(n=>!resourceName.test(n))))fail('waitFor must list deployment names');
 if(p.faults!==undefined){if(!Array.isArray(p.faults)||p.faults.length>12)fail('faults must be an array of up to 12 patches');
 for(const f of p.faults){if(!f||!KNOWN.has(f.resource)||!resourceName.test(f.name||'')||!f.patch||typeof f.patch!=='object'||Array.isArray(f.patch)||!['merge','strategic'].includes(f.type||'merge'))fail('each fault needs resource, name, optional merge/strategic type, and patch object');}}
 if(!Array.isArray(p.checks)||p.checks.length<1||p.checks.length>12)fail('checks must have 1–12 entries');
 for(const c of p.checks){if(!c||!TYPES.has(c.type)||!nonempty(c.label,180)||!resourceName.test(c.name||''))fail('check requires valid type, label and name');
  if(['fieldEquals','arrayContains','resourceExists'].includes(c.type)&&!KNOWN.has(c.resource))fail('check uses unsupported resource type');
  if(['deploymentReady','serviceEndpoints'].includes(c.type)&&c.min!==undefined&&(!Number.isInteger(c.min)||c.min<1||c.min>100))fail('check min must be 1–100');
  if(['fieldEquals','arrayContains'].includes(c.type)&&(!nonempty(c.path,200)||!/^[-a-zA-Z0-9_]+(?:\.[-a-zA-Z0-9_]+)*$/.test(c.path)))fail(c.type+' needs a dot-delimited JSON path');
  if(c.type==='fieldEquals'&&!Object.hasOwn(c,'equals'))fail('fieldEquals needs an equals value');
  if(c.type==='arrayContains'&&(!c.match||typeof c.match!=='object'||Array.isArray(c.match)||!Object.keys(c.match).length))fail('arrayContains needs a match object');
 }
 return p;
}
async function loadPacks(){
 const out=[];
 for(const [folder,source] of [[PACKS,'Built-in'],[CUSTOM,'Community']]){
  let names;try{names=await fs.readdir(folder)}catch(e){if(e.code==='ENOENT')continue;throw e}
  for(const name of names.filter(n=>n.endsWith('.json')).sort()){
   try{const p=validatePack(JSON.parse(await fs.readFile(path.join(folder,name),'utf8')));
    if(out.some(existing=>existing.id===p.id))throw Error('duplicate pack id');
    out.push({...p,source});
   }catch(e){console.warn('Skipping pack '+name+': '+e.message)}
  }
 }
 return out;
}
async function installPack(p){
 validatePack(p);let all=await loadPacks();if(all.some(x=>x.id===p.id&&x.source==='Built-in'))fail('cannot overwrite a built-in pack; change its id');
 await fs.mkdir(CUSTOM,{recursive:true});
 const data={...p};delete data.source;
 const target=path.join(CUSTOM,p.id+'.json');
 const tmp=target+'.'+require('node:crypto').randomBytes(6).toString('hex')+'.tmp';
 await fs.writeFile(tmp,JSON.stringify(data,null,2)+'\n',{flag:'wx'});
 await fs.rename(tmp,target);return data;
}
module.exports={validatePack,loadPacks,installPack,slug,resourceName,KNOWN};
