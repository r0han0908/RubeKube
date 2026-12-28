const $=id=>document.getElementById(id);
const storageKey="kubelab-v1-state";let saved={};try{saved=JSON.parse(localStorage.getItem(storageKey)||"{}")}catch{}
let states=saved.states||{},completed=saved.completed||{},active=scenarios.find(x=>x.id===saved.active)||scenarios[0],view="lab",filter="all",historyIndex=-1;
function state(){return states[active.id]||(states[active.id]=labState())}
function save(){try{localStorage.setItem(storageKey,JSON.stringify({states,completed,active:active.id}))}catch{}}
function el(tag,cls,content){const a=document.createElement(tag);if(cls)a.className=cls;if(content!==undefined)a.textContent=content;return a}
function button(cls,content,action){const b=el("button",cls,content);b.type="button";b.addEventListener("click",action);return b}
function renderNav(){
 const list=$("scenarioList");list.replaceChildren();let filtered=scenarios.filter(s=>filter==="all"||(filter==="done"?completed[s.id]:!completed[s.id]));
 if(!filtered.length)list.append(el("p","side-note","No scenarios here yet."));
 for(const s of filtered){
  const b=button("scenario"+(s.id===active.id&&view==="lab"?" active":"")+(completed[s.id]?" solved":""),"",()=>openScenario(s.id));
  b.title=s.title;const num=el("span","scenario-number",completed[s.id]?"✓":String(scenarios.indexOf(s)+1).padStart(2,"0"));
  const text=el("span","scenario-txt");text.append(el("div","scenario-name",s.title));const meta=el("div","scenario-meta");const diff=el("span",s.difficulty.toLowerCase());diff.append(el("span","difficulty-dot"),document.createTextNode(" "+s.difficulty));meta.append(diff,document.createTextNode("· "+s.category));text.append(meta);b.append(num,text,el("span","scenario-chevron",s.id===active.id&&view==="lab"?"›":""));list.append(b)
 }
 const count=Object.keys(completed).filter(k=>completed[k]).length;$("progressLabel").textContent=count+" / "+scenarios.length;$("progressFill").style.width=count/scenarios.length*100+"%";$("libSolved").textContent=count;
 document.querySelectorAll(".filter").forEach(b=>b.classList.toggle("active",b.dataset.filter===filter))
}
function openScenario(id){active=scenarios.find(x=>x.id===id)||scenarios[0];view="lab";historyIndex=-1;$("lab").hidden=false;$("library").hidden=true;$("topactive").textContent="Incident lab";renderLab();save();if(window.innerWidth<=650)$("main").scrollIntoView({behavior:"smooth"})}
function showLibrary(){view="library";$("lab").hidden=true;$("library").hidden=false;$("topactive").textContent="Scenario library";renderNav();renderCards()}
function renderCards(){const q=$("searchBox").value.toLowerCase().trim(),list=$("scenarioCards");list.replaceChildren();let matches=scenarios.filter(s=>(s.title+" "+s.category+" "+s.difficulty+" "+s.subtitle).toLowerCase().includes(q));if(!matches.length)list.append(el("p","side-note","No matching incidents."));
 for(const s of matches){const b=button("scenario-card","",()=>openScenario(s.id));const top=el("div","cardtop");top.append(el("span","cardcategory",s.category),el("span","badge "+s.difficulty.toLowerCase(),s.difficulty));const bottom=el("div","cardbottom");bottom.append(el("span",completed[s.id]?"beginner":"",completed[s.id]?"✓ Solved":"Open lab"),el("span","",s.severity));b.append(top,el("h3","",s.title),el("p","",s.subtitle),bottom);list.append(b)}
}
function updateTimer(){const st=state(),sec=Math.max(0,Math.floor(((st.finished||Date.now())-st.started)/1000));$("elapsed").textContent=String(Math.floor(sec/60)).padStart(2,"0")+":"+String(sec%60).padStart(2,"0")}
function renderLab(){const s=active,st=state();$("incidentTitle").textContent=s.title;$("incidentDifficulty").textContent=s.difficulty;$("incidentDifficulty").className="badge "+s.difficulty.toLowerCase();$("subtitle").textContent=s.subtitle;$("breadCategory").textContent=s.category;$("namespace").textContent=s.ns;$("severity").textContent=s.severity;$("story").textContent=s.story;$("terminalContext").textContent="kubelab-sandbox · "+s.ns;$("commandInput").value="";renderNav();renderTerminal();renderHints();renderQuick();updateLab();updateTimer()}
function updateLab(){const s=active,st=state();const count=[st.diagnosed,st.fixed,st.verified].filter(Boolean).length;const done=allDone(st);
 if(done&&!st.finished){st.finished=Date.now();completed[s.id]=true;renderNav()}
 $("incidentStatus").textContent=done?"Resolved":st.fixed?"Recovering":"Active incident";$("incidentStatus").className="metric-value "+(st.fixed?"fixed":"critical");$("objectiveCount").textContent=count+" of 3";$("objectiveBadge").textContent=count+"/3";
 $("alertbox").classList.toggle("recovered",st.fixed);$("alertbox").querySelector(".alert-indicator").textContent=st.fixed?"✓":"!";$("alertTitle").textContent=st.fixed?"Corrective action applied":s.alert;$("alertDetail").textContent=st.fixed?(done?s.resolution:"Run a recovery check to validate the correction."):s.detail;
 const objs=$("objectives");objs.replaceChildren();const tasks=[[s.diagnose,"Inspect the relevant cluster evidence.",st.diagnosed],[s.fixTask,s.secondFix&&st.configPatched&&!st.fixed?"ConfigMap patched. Restart the deployment.":"Apply a corrective kubectl command.",st.fixed],[s.verifyTask,"Check the resulting state after the fix.",st.verified]];
 tasks.forEach(([title,desc,pass],i)=>{const a=el("div","objective"+(pass?" complete":"")),txt=el("div");txt.append(el("strong","",title),el("small","",desc));a.append(el("span","check",pass?"✓":String(i+1)),txt);objs.append(a)});
 const box=$("successBox");box.hidden=!done;if(done){box.replaceChildren(el("strong","","✓ Incident resolved!"),el("div","",s.resolution));const next=scenarios[(scenarios.indexOf(s)+1)%scenarios.length];box.append(button("primary",scenarios.indexOf(s)===scenarios.length-1?"Browse scenarios":"Next incident",()=>scenarios.indexOf(s)===scenarios.length-1?showLibrary():openScenario(next.id)))}
 renderResources();renderQuick();updateTimer();save();
}
function renderResources(){const s=active,st=state(),body=$("resourceRows");body.replaceChildren();const ready=deploymentReady(s,st),ds=ready.split("/")[0]===String(s.replicas)?"Available":s.fixType==="dns"&&!st.fixed?"Scaled down":s.fixType==="rollback"&&!st.fixed?"Progress stalled":"Unavailable";
 const rows=[["Deployment",s.app,s.ns,ds,ready,st.fixed?"28s":"35m",ds!=="Available"]];
 if(!(s.fixType==="dns"&&!st.fixed))rows.push(["Pod",podName(s,st),s.ns,podStatus(s,st),podReady(s,st),st.fixed?"28s":"12m",podReady(s,st)!=="1/1"]);
 if(!["cpu","memory"].includes(s.fixType))rows.push(["Service",serviceName(s),s.ns,endpoints(s,st)==="<none>"?"No endpoints":"ClusterIP","—","35m",endpoints(s,st)==="<none>"]);
 if(s.fixType==="config")rows.push(["ConfigMap","catalog-config",s.ns,st.configPatched?"Updated":"Stale value","—","35m",!st.configPatched]);
 if(s.fixType==="storage")rows.push(["PVC","data",s.ns,st.fixed?"Bound · 2Gi":"Full · 1Gi","—","35m",!st.fixed]);
 rows.push(["Node","lab-worker-01","—","Ready","1/1","4h",false]);
 for(const r of rows){const tr=el("tr");r.slice(0,6).forEach((value,i)=>{const td=el("td");if(i===3){const stat=el("span","rowstatus"+(r[6]?" bad":""));stat.append(el("i"),document.createTextNode(value));td.append(stat)}else td.textContent=value;tr.append(td)});body.append(tr)}
}
function renderHints(){const s=active,st=state(),container=$("hints");container.replaceChildren();$("hintCount").textContent=st.hints+" of 3 revealed";$("hintButton").disabled=st.hints>=3;for(let i=0;i<st.hints;i++){const div=el("div","hint",s.hints[i]);if(i===0){div.append(el("code","",s.diagnostic));div.append(button("secondary","Run diagnostic",()=>execute(s.diagnostic)))}if(i===2){div.append(el("code","",s.fix));div.append(button("secondary","Insert remediation",()=>fill(s.fix)));if(s.secondFix){div.append(el("code","",s.secondFix));div.append(button("secondary","Insert restart",()=>fill(s.secondFix)))}div.append(el("code","",s.verify));div.append(button("secondary","Insert verification",()=>fill(s.verify)))}container.append(div)}}
function renderQuick(){const s=active,st=state(),commands=$("quickCommands");commands.replaceChildren();const labels=["kubectl get pods","kubectl get deploy","kubectl get events",s.id==="service"?"kubectl get svc":s.id==="dns"?"kubectl get svc -n kube-system":s.id==="config"?"kubectl get cm":s.id==="storage"?"kubectl get pvc":"kubectl get nodes","help"];
 if(st.fixed)labels.push(s.verify);
 for(const cmd of [...new Set(labels)]){const b=button("quickcmd",cmd,()=>execute(cmd));b.title=cmd;commands.append(b)}
}
function fill(cmd){const i=$("commandInput");i.value=cmd;i.focus();i.setSelectionRange(cmd.length,cmd.length)}
function renderTerminal(){const t=$("terminalOutput"),s=active,st=state();t.replaceChildren();const pre=el("div","welcome","KubeLab interactive Kubernetes sandbox\nContext: kubelab-sandbox | Namespace: "+s.ns+"\nType help for available commands. Start by inspecting cluster resources.");t.append(pre);if(!st.log.length){t.append(el("div","cmdline","sre@kubelab:~$ kubectl get pods"));const mock={...st};t.append(el("div","output",runCommand("kubectl get pods",s,mock).out));t.append(el("div","welcome","\nUse the incident briefing and kubectl commands to investigate."))}else{for(const entry of st.log){t.append(el("div","cmdline","sre@kubelab:~$ "+entry.cmd));if(entry.out)t.append(el("div","output "+(entry.type||""),entry.out))}}t.scrollTop=t.scrollHeight}
function execute(cmd){cmd=cmd.trim();if(!cmd)return;const st=state(),s=active;const result=runCommand(cmd,s,st);if(result.clear){st.log=[]}else{st.history.push(cmd);if(st.history.length>100)st.history.shift();st.log.push({cmd,out:result.out,type:result.type});if(st.log.length>150)st.log.shift()}historyIndex=-1;$("commandInput").value="";renderTerminal();updateLab();$("commandInput").focus({preventScroll:true});}
$("commandForm").addEventListener("submit",e=>{e.preventDefault();execute($("commandInput").value)});
$("commandInput").addEventListener("keydown",e=>{const h=state().history;if(e.key==="ArrowUp"){e.preventDefault();historyIndex=historyIndex<0?h.length-1:Math.max(0,historyIndex-1);if(h[historyIndex]!==undefined)$("commandInput").value=h[historyIndex]}if(e.key==="ArrowDown"){e.preventDefault();if(historyIndex<h.length-1){historyIndex++;$("commandInput").value=h[historyIndex]||""}else{historyIndex=-1;$("commandInput").value=""}}});
$("hintButton").addEventListener("click",()=>{const st=state();if(st.hints<3)st.hints++;renderHints();save()});
$("clearButton").addEventListener("click",()=>{state().log=[];renderTerminal();save()});
$("resetButton").addEventListener("click",()=>{if(confirm("Reset this incident to its original broken state? Your previously solved achievement will be kept.")){states[active.id]=labState();renderLab();save()}});
for(const id of ["homeButton","libraryButton","backLibrary"])$(id).addEventListener("click",showLibrary);
$("searchBox").addEventListener("input",renderCards);
document.querySelectorAll(".filter").forEach(b=>b.addEventListener("click",()=>{filter=b.dataset.filter;renderNav()}));
$("helpButton").addEventListener("click",()=>$("guide").showModal());for(const id of ["closeGuide","guideDone"])$(id).addEventListener("click",()=>$("guide").close());
renderLab();setInterval(()=>{if(view==="lab")updateTimer()},1000);
