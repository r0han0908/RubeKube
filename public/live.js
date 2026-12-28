'use strict';
const $=id=>document.getElementById(id);
let challenge=false;
let token='',packs=[],selected=null,cluster={},lab=null,job=null,rows=[],filter='all',page='lab',workspace='connect',pending=false,resourceBusy=false,refreshBusy=false,log=[],history=[],historyIndex=-1,hints={},editing=null,resourceKey='',lastJob='',lastNamespace='',completed={};
try{completed=JSON.parse(localStorage.getItem('kubelab-live-completed')||'{}')}catch{}
function el(tag,cls,text){const x=document.createElement(tag);if(cls)x.className=cls;if(text!==undefined)x.textContent=text;return x}
function btn(cls,text,fn){const b=el('button',cls,text);b.type='button';b.addEventListener('click',fn);return b}
function selectedPack(){return packs.find(p=>p.id===selected)}
function formatTime(ms){const secs=Math.floor(Math.max(0,ms)/1000);return String(Math.floor(secs/60)).padStart(2,'0')+':'+String(secs%60).padStart(2,'0')}
function active(){return !!lab&&lab.id===selected&&lab.phase==='ready'&&cluster.ready}
function jobRunning(){return job?.state==='running'}
const blocked=()=>pending||jobRunning();
async function request(path,data){
 const opt=data===undefined?{cache:'no-store'}:{method:'POST',headers:{'Content-Type':'application/json','X-KubeLab-Token':token},body:JSON.stringify(data)};
 const r=await fetch('/api'+path,opt);let j;try{j=await r.json()}catch{throw Error('Local API unavailable. Start the server with npm start.')}
 if(!r.ok||j.error)throw Error(j.error||'API request failed');return j
}
function note(id,text,tone){const x=$(id);x.textContent=text;x.classList.toggle('good',tone==='good');x.classList.toggle('bad',tone==='bad')}
function error(text){note('verifyMessage',text,'bad')}
function saveCompleted(){try{localStorage.setItem('kubelab-live-completed',JSON.stringify(completed))}catch{}}
function renderNav(){
 const list=$('packList'),q=$('packSearch').value.toLowerCase();list.replaceChildren();
 const shown=packs.filter(p=>(filter==='all'||filter==='builtin'&&p.source==='Built-in'||filter==='custom'&&p.source==='Community')&&(p.title+' '+p.category+' '+p.description).toLowerCase().includes(q));
 for(const p of shown){
  const button=btn('scenario'+(p.id===selected&&page==='lab'?' active':'')+(completed[p.id]?' solved':''),'',()=>selectPack(p.id));
  const icon=el('span','scenario-number',completed[p.id]?'✓':p.source==='Community'?'C':String(packs.indexOf(p)+1).padStart(2,'0'));
  const wrap=el('span','scenario-txt');const meta=el('span','scenario-meta');const diff=el('span',p.difficulty.toLowerCase());diff.append(el('span','difficulty-dot'),document.createTextNode(' '+p.difficulty));meta.append(diff,document.createTextNode(p.category+' · '+p.source));wrap.append(el('div','scenario-name',p.title),meta);button.append(icon,wrap);list.append(button);
 }
 if(!shown.length)list.append(el('p','side-note','No matching scenarios.'));
 const n=packs.filter(p=>completed[p.id]).length;$('packCount').textContent=packs.length;$('scoreLabel').textContent=n+' / '+packs.length;$('scoreFill').style.width=(packs.length?n/packs.length*100:0)+'%';
 document.querySelectorAll('.filter').forEach(x=>x.classList.toggle('active',x.dataset.filter===filter))
}
function selectPack(id){selected=id;workspace='connect';showPage('lab');note('connectMessage','');editing=null;resourceKey='';rows=[];log=[];history=[];historyIndex=-1;note('verifyMessage','');const p=selectedPack();$('yamlText').value=p?.manifest||'';lineCount();$('editorTitle').textContent='Initial scenario manifest';$('editorMeta').textContent='Preview · launch to edit live resources';note('yamlOutput','Launch this scenario before making live changes.');renderPack();renderWorkspace();renderTerminal();renderResources();fetchResources();}
function showPage(next){page=next;$('liveLab').hidden=next!=='lab';$('studio').hidden=next!=='studio';$('navLab').classList.toggle('selected',next==='lab');$('navStudio').classList.toggle('selected',next==='studio');renderNav()}
function renderPack(){
 const p=selectedPack();if(!p)return;
 $('packTitle').textContent=p.title;$('category').textContent=p.category;$('difficulty').textContent=p.difficulty;$('difficulty').className='badge '+p.difficulty.toLowerCase();$('source').textContent=p.source;$('packDescription').textContent=p.description;$('briefing').textContent=challenge?(p.symptoms||p.description)+' Diagnose the root cause, remediate it, and verify recovery.':p.briefing;
 $('challengeMode').setAttribute('aria-pressed',String(challenge));$('challengeMode').textContent=challenge?'Challenge on':'Challenge mode';
 renderNav();renderChecks();renderHints();renderStatus();
}
function renderChecks(){
 const p=selectedPack();if(!p)return;const results=lab?.id===selected?lab.checks||[]:[];
 const root=$('checks');root.replaceChildren();
 p.checks.forEach((c,i)=>{const r=results[i],pass=r?.pass;const row=el('div','objective'+(pass?' complete':'')),txt=el('div');txt.append(el('strong','',challenge&&!(lab?.id===selected&&lab.solved)?'Recovery check '+(i+1):c.label),el('small','',challenge&&!(lab?.id===selected&&lab.solved)?(r?(r.pass?'Passed':'Not passing · inspect live resources'):'Not verified'):(r?r.detail:'Not verified')));row.append(el('span','check',pass?'✓':r?'×':String(i+1)),txt);root.append(row)});
 $('checkCount').textContent=results.filter(c=>c.pass).length+' / '+p.checks.length;
 const b=completed[p.id];$('bestTime').textContent=b&&typeof b==='object'?'Personal best: '+formatTime(b.ms)+' · '+b.hints+' hints used':'';
}
function renderHints(){
 const p=selectedPack();if(!p)return;const count=hints[p.id]||0;$('hintLabel').textContent=count+' of '+p.hints.length+' revealed';$('hintBtn').disabled=count>=p.hints.length;const root=$('hintItems');root.replaceChildren();
 p.hints.slice(0,count).forEach(h=>root.append(el('div','hint',h)));
}
function renderStatus(){
 const ready=!!cluster.ready;
 $('clusterPill').classList.toggle('ready',ready);$('clusterPill').replaceChildren(el('i'),document.createTextNode(ready?'Minikube connected':'Minikube offline'));
 $('workspaceMode').classList.toggle('offline',!ready);$('workspaceMode').replaceChildren(el('span','statusdot'),document.createTextNode(ready?' Minikube':' Offline'));
 $('setupTitle').textContent=ready?'Dedicated Minikube cluster connected':'Connect to a dedicated Minikube cluster';
 $('setupDescription').textContent=ready?'Launch an incident to create a fresh, isolated namespace. Real resources, real Kubernetes reconciliation.':cluster.detail||'Install Minikube, kubectl and a driver such as Docker, then start the isolated profile.';
 const tool=$('toolStatus');tool.replaceChildren();if(cluster.minikube!==undefined){tool.append(el('span','toolbit '+(cluster.minikube?'ok':'bad'),'Minikube '+(cluster.minikube?'✓':'missing')),el('span','toolbit '+(cluster.kubectl?'ok':'bad'),'kubectl '+(cluster.kubectl?'✓':'missing')),el('span','toolbit','Driver: '+(cluster.driver||'docker')),el('span','toolbit',cluster.profile||'Dedicated profile'))}else tool.append(el('span','toolbit',cluster.detail||'Checking local tools'));
 $('startCluster').hidden=ready;$('startCluster').disabled=blocked()||cluster.minikube===false||cluster.kubectl===false;
 $('refreshCluster').disabled=blocked();$('stopCluster').hidden=!ready;$('stopCluster').disabled=blocked();$('launchLab').disabled=!ready||blocked()||!selected||active();$('launchLab').textContent=active()?'Scenario running':lab?'Switch & launch':'Launch scenario';
 $('cleanupLab').hidden=!lab;$('cleanupLab').disabled=!ready||blocked();$('resetLab').hidden=!(lab&&lab.id===selected);$('resetLab').disabled=!ready||blocked();
 const liveMatch=lab?.id===selected;
 $('namespaceVal').textContent=liveMatch?lab.namespace:'—';$('namespaceVal').title=liveMatch?lab.namespace:'';
 const s=$('incidentState');s.textContent=liveMatch?lab.solved?'Resolved':lab.phase==='ready'?'Active incident':lab.phase==='failed'?'Setup failed':'Provisioning':'Not started';
 s.className='metric-value '+(liveMatch&&lab.solved?'fixed':liveMatch?'critical':'');
 $('terminalContext').textContent=liveMatch?lab.namespace:(cluster.profile||'Dedicated profile')+' · no active scenario';
 $('verifyLab').disabled=!active()||blocked();$('refreshResources').disabled=!active()||blocked();
 $('cmd').disabled=!active()||blocked();$('cmdForm').querySelector('button').disabled=!active()||blocked();
 for(const id of ['validateYaml','diffYaml','applyYaml','replaceYaml'])$(id).disabled=!active()||blocked()||id==='replaceYaml'&&!editing;
 $('resourceStatus').textContent=active()?'Live · '+rows.length+' resources':'Launch this incident to inspect resources';
 updateResourceButtons();renderConnection();renderJob();updateTime();
}

function connection(){return active()?lab.connection:null}
function renderConnection(){
 const c=connection(),valid=!!c&&c.namespace===lab.namespace&&Date.parse(c.expiresAt)>Date.now();
 const state=$('connectState');state.textContent=valid?'Credential ready':active()?(c?'Credential expired':'No terminal credential yet'):'Launch a scenario first';
 state.classList.toggle('ready',valid);
 $('connectionExpiry').textContent=valid?'Expires '+new Date(c.expiresAt).toLocaleTimeString([], {hour:'2-digit',minute:'2-digit'}):'';
 const shell=$('shellSelect').value,command=valid?c.commands?.[shell]||'':'';
 if($('connectCommand').value!==command)$('connectCommand').value=command;
 $('copyConnection').disabled=!command||blocked();$('copyChecks').disabled=!valid||blocked();$('connectRefresh').disabled=!active()||blocked();
 $('connectRefresh').textContent=c?'Refresh credentials':'Connect terminal';
 $('connectNote').textContent=valid?'Paste this command in a dedicated tab in your terminal. It uses only this scenario’s namespace.':active()?(lab.connectionError||'Generate your namespace-scoped terminal credential. Your normal kubeconfig stays untouched.'):'Launch the scenario to generate the shell connection command. Your normal kubeconfig stays untouched.';
 $('leaveCommand').textContent=shell==='posix'?'kubelab_leave':'Close this terminal tab';
}
async function copyText(text,field){
 if(!text)return;
 try{await navigator.clipboard.writeText(text);note('connectMessage','Copied.','good')}
 catch(e){if(field){field.focus();field.select();note('connectMessage','Command selected. Copy it using your keyboard.')}else note('connectMessage','Clipboard unavailable; select the displayed commands manually.','bad')}
}
async function connectExternal(){
 if(!active()||blocked())return;
 pending=true;renderStatus();note('connectMessage','Creating a short-lived learner credential…');
 try{const j=await request('/terminal/connect',{});lab.connection=j.connection;lab.connectionError=null;note('connectMessage','Terminal credential ready. Copy the command.','good')}
 catch(e){note('connectMessage',e.message,'bad')}
 finally{pending=false;renderStatus()}
}

function renderJob(){
 const panel=$('jobPanel');panel.hidden=!job;if(!job)return;
 $('jobTitle').textContent=job.label;$('jobState').textContent=job.state;$('jobIndicator').style.background=job.state==='failed'?'#ff7f8d':job.state==='succeeded'?'#4bd69e':'#ffb860';
 const output=$('jobOutput');if(output.textContent!==(job.log||'Waiting for operation…')){output.textContent=job.log||'Waiting for operation…';output.scrollTop=output.scrollHeight}
}
function updateTime(){const live=lab?.id===selected;if(!live){$('timeVal').textContent='—';return}
 const secs=Math.max(0,Math.floor(((lab.solved&&lab.finished?lab.finished:Date.now())-lab.started)/1000));
 $('timeVal').textContent=String(Math.floor(secs/60)).padStart(2,'0')+':'+String(secs%60).padStart(2,'0')
}
async function status(){
 if(refreshBusy)return;refreshBusy=true;
 try{
  const j=await request('/status');cluster=j.cluster;lab=j.lab;job=j.job;
  const namespace=lab?.namespace||'';
  if(namespace!==lastNamespace){lastNamespace=namespace;if(lab?.id){hints[lab.id]=0;renderHints()}rows=[];resourceKey='';editing=null;log=[];history=[];renderTerminal();renderResources();if(lab?.id===selected){$('editorTitle').textContent='Initial scenario manifest';$('yamlText').value=selectedPack()?.manifest||'';lineCount()}}
  if(lab?.solved&&!completed[lab.id]){completed[lab.id]=true;saveCompleted();renderNav()}
  if(job&&job.id+job.state!==lastJob){lastJob=job.id+job.state;if(job.state==='failed')error(job.error||'Operation failed');if(job.state==='succeeded'){note('verifyMessage','');if(active())fetchResources()}}
  renderChecks();renderStatus();
 }catch(e){if(!token)cluster.detail=e.message;error(e.message);}
 finally{refreshBusy=false}
}
async function init(){
 try{const j=await request('/bootstrap');token=j.token;packs=j.packs;cluster=j.cluster;lab=j.lab;job=j.job;selected=lab?.id&&packs.some(p=>p.id===lab.id)?lab.id:packs[0]?.id;lastNamespace=lab?.namespace||'';selectPack(selected);renderStatus();setInterval(status,1800);setInterval(()=>{if(page==='lab'&&active()&&!blocked())fetchResources()},5500);setInterval(updateTime,1000)}
 catch(e){cluster.detail='Local backend not reachable. Run npm start from the project directory, then reload.';renderStatus();$('packTitle').textContent='Start the local server'}
}
async function jobAction(path,data={}){
 pending=true;renderStatus();try{const j=await request(path,data);job=j.job;renderJob();await status()}catch(e){error(e.message)}finally{pending=false;renderStatus()}
}
function renderWorkspace(){
 for(const [name,id] of [['connect','tabConnect'],['terminal','tabTerminal'],['yaml','tabYaml'],['resources','tabResources']])$(id).classList.toggle('current',workspace===name);
 $('connectView').hidden=workspace!=='connect';$('terminalView').hidden=workspace!=='terminal';$('yamlView').hidden=workspace!=='yaml';$('resourceView').hidden=workspace!=='resources';
}
function switchWorkspace(x){workspace=x;renderWorkspace();if(x==='terminal')$('cmd').focus({preventScroll:true})}
function renderTerminal(){
 const output=$('terminalLog');output.replaceChildren(el('div','welcome','KubeLab live terminal\nContext: '+(cluster.profile||'Dedicated profile')+'\nNamespace: '+(lab?.id===selected?lab.namespace:'select and launch an incident')+'\nType help for supported commands. Commands execute against real Minikube after launch.'));
 for(const item of log){output.append(el('div','cmdline','sre@kubelab$ '+item.cmd));if(item.text)output.append(el('div','output '+(item.tone||''),item.text))}
 output.scrollTop=output.scrollHeight;
}
function appendLog(cmd,text,tone){log.push({cmd,text,tone});if(log.length>120)log.shift();renderTerminal()}
function help(){return 'kubectl get pods|deployments|svc|endpoints|events|pvc|cm\nkubectl describe RESOURCE NAME\nkubectl logs POD or deployment/NAME [--previous]\nkubectl edit deployment/NAME  (opens the YAML workspace)\nkubectl set env|image|resources deployment/NAME ...\nkubectl patch RESOURCE NAME -p \'{...}\'\nkubectl scale deploy/NAME --replicas=2\nkubectl rollout status|history|restart|undo deployment/NAME\nkubectl exec POD -- COMMAND\nkubectl delete RESOURCE NAME\nUse the YAML editor for kubectl apply, replace and diff.\nNo host shell, alternate context/namespace, or interactive streams.\nType clear to clear this terminal.'}
async function execute(command,{quiet=false}={}){
 const cmd=command.trim();if(!cmd)return;
 if(cmd==='clear'){log=[];renderTerminal();$('cmd').value='';return}
 if(cmd==='help'||cmd==='kubectl help'){appendLog(cmd,help());$('cmd').value='';return}
 if(!active()||blocked()){appendLog(cmd,'Launch the selected incident first.','error');return}
 if(!quiet)switchWorkspace('terminal');pending=true;renderStatus();$('cmd').value='';history.push(cmd);historyIndex=-1;
 try{
  const j=await request('/terminal',{command:cmd});
  if(j.edit){editing=j.edit;$('editorTitle').textContent=j.edit.kind+'/'+j.edit.name;$('editorMeta').textContent='Live resource · '+lab.namespace;$('yamlText').value=j.yaml;lineCount();note('yamlOutput','Loaded current resource YAML. Validate, diff, and apply your changes.');switchWorkspace('yaml');appendLog(cmd,'Opened YAML editor for '+j.edit.kind+'/'+j.edit.name);return j}
  const text=(j.stdout||'')+(j.stderr?'\n'+j.stderr:'')||'(no output)';appendLog(cmd,text,j.code===0?'':'error');if(quiet)note('actionOutput',text,j.code===0?'good':'bad');return j
 }catch(e){appendLog(cmd,e.message,'error');if(quiet)note('actionOutput',e.message,'bad')}
 finally{pending=false;renderStatus();fetchResources();if(workspace==='terminal')$('cmd').focus({preventScroll:true})}
}
const quick=['kubectl get pods','kubectl get deploy','kubectl get svc','kubectl get endpoints','kubectl get events --sort-by=.lastTimestamp','help'];for(const c of quick)$('quickList').append(btn('quickcmd',c,()=>execute(c)));
async function fetchResources(){
 if(!active()||resourceBusy||blocked())return;resourceBusy=true;
 try{const j=await request('/resources');if(active()){rows=j.rows||[];renderResources()}}catch(e){$('resourceStatus').textContent=e.message}
 finally{resourceBusy=false;renderStatus()}
}
function age(time){if(!time)return '—';const s=Math.max(0,Math.round((Date.now()-new Date(time).getTime())/1000));return s<60?s+'s':s<3600?Math.floor(s/60)+'m':Math.floor(s/3600)+'h'}
function ref(row){return row.kind.toLowerCase()+'/'+row.name}
function renderResources(){
 const root=$('liveRows');root.replaceChildren();$('resourceEmpty').hidden=!!rows.length;
 for(const r of rows){
  const tr=el('tr');tr.append(el('td','',r.kind),el('td','',r.name));const td=el('td'),st=el('span','rowstatus '+(r.tone==='bad'?'bad':r.tone==='warn'?'warn':''));st.append(el('i'),document.createTextNode(r.status));td.append(st);tr.append(td,el('td','',r.ready),el('td','',age(r.created)));
  const actions=el('td');actions.append(btn('rowbtn','YAML',()=>openYaml(r)),btn('rowbtn','Inspect',()=>{resourceKey=ref(r);renderResourceSelect();switchWorkspace('resources')}));tr.append(actions);root.append(tr)
 }
 renderResourceSelect();$('resourceStatus').textContent=active()?'Live · '+rows.length+' resources':'Launch this incident to inspect resources';
}
function renderResourceSelect(){
 const select=$('resourceSelect');select.replaceChildren();for(const r of rows){const o=el('option','',r.kind+' / '+r.name);o.value=ref(r);select.append(o)}
 if(!rows.some(r=>ref(r)===resourceKey))resourceKey=rows[0]?ref(rows[0]):'';select.value=resourceKey;
 updateResourceButtons()
}
function currentResource(){return rows.find(r=>ref(r)===resourceKey)}
function updateResourceButtons(){const r=currentResource(),ok=active()&&!blocked()&&!!r;$('selectedResource').textContent=r?r.status+' · '+r.ready+' · '+r.namespace:'No resource selected';$('resourceSelect').disabled=!ok;
 for(const id of ['describeResource','editResource','deleteResource'])$(id).disabled=!ok;
 $('logsResource').disabled=!ok||!['Pod','Deployment','StatefulSet','Job','ReplicaSet','DaemonSet'].includes(r?.kind);
 $('deploymentActions').hidden=r?.kind!=='Deployment';
 for(const id of ['scaleForm','imageForm'])$(id).querySelector('button').disabled=!ok;
 $('restartResource').disabled=!ok;$('rollbackResource').disabled=!ok;
}
async function openYaml(r){
 if(!active()||blocked())return;pending=true;renderStatus();try{const k=r.kind.toLowerCase();const j=await request('/yaml?kind='+encodeURIComponent(k)+'&name='+encodeURIComponent(r.name));editing={kind:k,name:r.name};$('editorTitle').textContent=k+'/'+r.name;$('editorMeta').textContent='Live resource · '+lab.namespace;$('yamlText').value=j.yaml;lineCount();note('yamlOutput','Loaded live YAML. Validate and diff before applying.');switchWorkspace('yaml')}catch(e){error(e.message)}finally{pending=false;renderStatus()}
}
function lineCount(){const n=$('yamlText').value.split('\n').length;$('lineCount').textContent=n+' '+(n===1?'line':'lines')}
function newManifest(){
 editing=null;$('editorTitle').textContent='New manifest';$('editorMeta').textContent=active()?'Create or apply resources in '+lab.namespace:'Preview · launch to apply';
 $('yamlText').value=selected==='storage'?'apiVersion: v1\nkind: PersistentVolumeClaim\nmetadata:\n  name: data\nspec:\n  accessModes:\n    - ReadWriteOnce\n  storageClassName: standard\n  resources:\n    requests:\n      storage: 128Mi\n':'apiVersion: v1\nkind: ConfigMap\nmetadata:\n  name: my-config\ndata:\n  EXAMPLE: "hello"\n';
 lineCount();note('yamlOutput','Write or paste a namespaced Kubernetes manifest.');renderStatus();switchWorkspace('yaml')
}
async function manifestAction(mode){
 if(!active()||blocked())return;pending=true;renderStatus();note('yamlOutput',mode==='diff'?'Fetching live diff…':'Sending manifest to Kubernetes…');
 try{const j=await request('/manifest',{yaml:$('yamlText').value,mode}),text=(j.stdout||'')+(j.stderr?'\n'+j.stderr:'')||'No changes';note('yamlOutput',text,j.code===0||mode==='diff'&&j.code===1?'good':'bad')}
 catch(e){note('yamlOutput',e.message,'bad')}
 finally{pending=false;renderStatus();fetchResources()}
}
async function verify(){
 if(!active()||blocked())return;pending=true;renderStatus();note('verifyMessage','Checking live Kubernetes state…');
 try{const j=await request('/verify',{});lab.checks=j.checks;lab.solved=j.solved;renderChecks();note('verifyMessage',j.solved?'✓ Incident resolved. All live checks passed.':'Some checks are not passing yet. Review the reported values and retry. ',j.solved?'good':'bad');if(j.solved){const ms=Date.now()-lab.started,prev=completed[selected];if(!prev||typeof prev!=='object'||ms<prev.ms)completed[selected]={ms,hints:hints[selected]||0};saveCompleted();renderNav();renderChecks()}}
 catch(e){error(e.message)}finally{pending=false;renderStatus();fetchResources()}
}
function exportJson(data,name){const copy={...data};delete copy.source;const blob=new Blob([JSON.stringify(copy,null,2)+'\n'],{type:'application/json'}),url=URL.createObjectURL(blob),a=el('a');a.href=url;a.download=name+'.json';a.click();URL.revokeObjectURL(url)}
const example={version:1,id:'my-service-incident',title:'Broken service selector',category:'Networking',difficulty:'Beginner',description:'Restore a service selector to connect to its backend.',briefing:'The demo pods are healthy; the demo service selects the wrong label. Restore app=demo so the service receives traffic.',hints:['Compare the labels and selectors.','Set the service selector to app=demo.'],manifest:'apiVersion: apps/v1\nkind: Deployment\nmetadata:\n  name: demo\nspec:\n  replicas: 1\n  selector:\n    matchLabels:\n      app: demo\n  template:\n    metadata:\n      labels:\n        app: demo\n    spec:\n      containers:\n        - name: app\n          image: nginx:1.27-alpine\n---\napiVersion: v1\nkind: Service\nmetadata:\n  name: demo\nspec:\n  selector:\n    app: broken\n  ports:\n    - port: 80\n      targetPort: 80\n',waitFor:[],faults:[],checks:[{type:'deploymentReady',name:'demo',label:'Demo deployment ready',min:1},{type:'serviceEndpoints',name:'demo',label:'Demo service has endpoints',min:1}]};
function setStudio(p){$('studioTitle').value=p.title;$('studioId').value=p.id;$('studioCategory').value=p.category;$('studioDifficulty').value=p.difficulty;$('studioDescription').value=p.description;$('studioBriefing').value=p.briefing;$('studioSymptoms').value=p.symptoms||'';$('studioHints').value=(p.hints||[]).join('\n');$('studioManifest').value=p.manifest;$('studioWait').value=(p.waitFor||[]).join(', ');$('studioFaults').value=JSON.stringify(p.faults||[],null,2);$('studioChecks').value=JSON.stringify(p.checks||[],null,2);note('studioStatus','')}
function studioPack(){
 return {version:1,id:$('studioId').value.trim(),title:$('studioTitle').value.trim(),category:$('studioCategory').value.trim(),difficulty:$('studioDifficulty').value,description:$('studioDescription').value.trim(),briefing:$('studioBriefing').value.trim(),...($('studioSymptoms').value.trim()?{symptoms:$('studioSymptoms').value.trim()}:{}),hints:$('studioHints').value.split('\n').map(s=>s.trim()).filter(Boolean),manifest:$('studioManifest').value,waitFor:$('studioWait').value.split(',').map(s=>s.trim()).filter(Boolean),faults:JSON.parse($('studioFaults').value||'[]'),checks:JSON.parse($('studioChecks').value||'[]')}
}
$('challengeMode').addEventListener('click',()=>{challenge=!challenge;renderPack()});$('randomPack').addEventListener('click',()=>{const unfinished=packs.filter(p=>!completed[p.id]&&p.id!==selected),pool=unfinished.length?unfinished:packs.filter(p=>p.id!==selected);if(pool.length){filter='all';$('packSearch').value='';selectPack(pool[Math.floor(Math.random()*pool.length)].id)}});
$('navLab').addEventListener('click',()=>showPage('lab'));$('navStudio').addEventListener('click',()=>showPage('studio'));$('newPack').addEventListener('click',()=>{setStudio(example);showPage('studio')});$('packSearch').addEventListener('input',renderNav);document.querySelectorAll('.filter').forEach(b=>b.addEventListener('click',()=>{filter=b.dataset.filter;renderNav()}));
$('refreshCluster').addEventListener('click',async()=>{pending=true;renderStatus();try{const j=await request('/cluster/refresh',{});cluster=j.cluster;renderStatus()}catch(e){error(e.message)}finally{pending=false;renderStatus()}});
$('startCluster').addEventListener('click',()=>jobAction('/cluster/start'));
$('stopCluster').addEventListener('click',()=>{if(confirm('Stop the dedicated Minikube profile? The cluster and lab data are kept on disk.'))jobAction('/cluster/stop')});
$('launchLab').addEventListener('click',()=>{if(!lab||confirm('Replace the current lab with this incident? Its namespace and workloads will be deleted.'))jobAction('/lab/start',{id:selected})});
$('cleanupLab').addEventListener('click',()=>{if(confirm('Delete the active KubeLab namespace and all its resources?'))jobAction('/lab/cleanup')});
$('resetLab').addEventListener('click',()=>{if(confirm('Reset this lab by deleting its namespace and recreating the initial fault?'))jobAction('/lab/reset')});
$('verifyLab').addEventListener('click',verify);$('hintBtn').addEventListener('click',()=>{hints[selected]=(hints[selected]||0)+1;renderHints()});
$('editPack').addEventListener('click',()=>{const p=selectedPack();if(p){setStudio(p.source==='Built-in'?{...p,id:p.id+'-custom',title:p.title+' (custom)'}:p);showPage('studio')}});
$('exportPack').addEventListener('click',()=>{const p=selectedPack();if(p)exportJson(p,p.id)});
$('tabConnect').addEventListener('click',()=>switchWorkspace('connect'));$('shellSelect').addEventListener('change',()=>{note('connectMessage','');renderConnection()});$('copyConnection').addEventListener('click',()=>copyText($('connectCommand').value,$('connectCommand')));$('copyChecks').addEventListener('click',()=>copyText((connection()?.check||'kubectl config current-context\nkubectl get pods')+'\nkubectl get events --sort-by=.lastTimestamp'));$('connectRefresh').addEventListener('click',connectExternal);
$('tabTerminal').addEventListener('click',()=>switchWorkspace('terminal'));$('tabYaml').addEventListener('click',()=>switchWorkspace('yaml'));$('tabResources').addEventListener('click',()=>switchWorkspace('resources'));$('clearTerm').addEventListener('click',()=>{log=[];renderTerminal()});
$('cmdForm').addEventListener('submit',e=>{e.preventDefault();execute($('cmd').value)});
$('cmd').addEventListener('keydown',e=>{if(e.key==='ArrowUp'){e.preventDefault();historyIndex=historyIndex<0?history.length-1:Math.max(0,historyIndex-1);$('cmd').value=history[historyIndex]||''}if(e.key==='ArrowDown'){e.preventDefault();if(historyIndex<history.length-1){historyIndex++;$('cmd').value=history[historyIndex]||''}else{historyIndex=-1;$('cmd').value=''}}});
$('newYaml').addEventListener('click',newManifest);$('yamlText').addEventListener('input',lineCount);$('yamlText').addEventListener('keydown',e=>{if(e.key==='Tab'){e.preventDefault();const x=e.target,a=x.selectionStart,b=x.selectionEnd;x.setRangeText('  ',a,b,'end');lineCount()}});
for(const [id,mode] of [['validateYaml','validate'],['diffYaml','diff'],['replaceYaml','replace'],['applyYaml','apply']])$(id).addEventListener('click',()=>manifestAction(mode));
$('refreshResources').addEventListener('click',fetchResources);$('resourceSelect').addEventListener('change',()=>{resourceKey=$('resourceSelect').value;updateResourceButtons()});
function resourceAction(cmd){const r=currentResource();if(r)execute(cmd(r),{quiet:true})}
$('describeResource').addEventListener('click',()=>resourceAction(r=>'kubectl describe '+ref(r)));
$('logsResource').addEventListener('click',()=>resourceAction(r=>'kubectl logs '+ref(r)+' --tail=100'));
$('editResource').addEventListener('click',()=>{const r=currentResource();if(r)openYaml(r)});
$('deleteResource').addEventListener('click',()=>{const r=currentResource();if(r&&confirm('Delete '+ref(r)+' from the lab namespace?'))resourceAction(r=>'kubectl delete '+ref(r)+' --wait=false')});
$('scaleForm').addEventListener('submit',e=>{e.preventDefault();resourceAction(r=>'kubectl scale '+ref(r)+' --replicas='+$('replicaInput').value)});
$('imageForm').addEventListener('submit',e=>{e.preventDefault();const container=$('containerInput').value.trim(),image=$('imageInput').value.trim();if(!/^[a-z0-9-]+$/.test(container)||!/^[a-zA-Z0-9._:/@-]+$/.test(image)){note('actionOutput','Invalid container name or image reference.','bad');return}resourceAction(r=>'kubectl set image '+ref(r)+' '+container+'='+image)});
$('restartResource').addEventListener('click',()=>resourceAction(r=>'kubectl rollout restart '+ref(r)));
$('rollbackResource').addEventListener('click',()=>{if(confirm('Roll back this deployment to its previous revision?'))resourceAction(r=>'kubectl rollout undo '+ref(r))});
$('studioForm').addEventListener('submit',e=>e.preventDefault());$('loadExample').addEventListener('click',()=>setStudio(example));$('importPack').addEventListener('click',()=>$('importFile').click());$('importFile').addEventListener('change',async()=>{try{const f=$('importFile').files[0];if(!f)return;if(f.size>400000)throw Error('Pack too large');setStudio(JSON.parse(await f.text()));note('studioStatus','Imported definition. Review it before saving.','good')}catch(e){note('studioStatus',e.message,'bad')}finally{$('importFile').value=''}});
$('downloadStudio').addEventListener('click',()=>{try{const p=studioPack();exportJson(p,p.id||'scenario-pack')}catch(e){note('studioStatus',e.message,'bad')}});
$('saveStudio').addEventListener('click',async()=>{if(!$('studioForm').reportValidity())return;try{const p=studioPack();if(packs.some(x=>x.id===p.id&&x.source==='Community')&&!confirm('Replace the existing custom pack?'))return;$('saveStudio').disabled=true;const j=await request('/packs/install',{pack:p});packs=j.packs;filter='custom';selectPack(j.pack.id);note('verifyMessage','Custom scenario installed. Start the cluster and launch it.','good')}catch(e){note('studioStatus',e.message,'bad')}finally{$('saveStudio').disabled=false}});
$('guideBtn').addEventListener('click',()=>$('guideDialog').showModal());for(const id of ['closeGuide','doneGuide'])$(id).addEventListener('click',()=>$('guideDialog').close());
setStudio(example);init();
