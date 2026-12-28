const aliases={po:"pod",pods:"pod",deploy:"deployment",deployments:"deployment",svc:"service",services:"service",ep:"endpoints",endpoint:"endpoints",cm:"configmap",configmaps:"configmap",events:"event",nodes:"node",pvc:"pvc",persistentvolumeclaim:"pvc",persistentvolumeclaims:"pvc",sc:"storageclass",storageclasses:"storageclass",rs:"replicaset",replicasets:"replicaset",ns:"namespace",namespaces:"namespace",endpointlices:"endpointslice",endpointslices:"endpointslice"};
const kindOf=x=>aliases[x]||x;
function labState(){return {diagnosed:false,fixed:false,verified:false,configPatched:false,hints:0,started:Date.now(),finished:0,history:[],log:[]}}
const allDone=st=>st.diagnosed&&st.fixed&&st.verified;
function healthyPod(s,st){return st.fixed||s.fixType==="selector"||s.fixType==="storage"}
function podReady(s,st){return healthyPod(s,st)?"1/1":s.ready}
function podStatus(s,st){return healthyPod(s,st)?"Running":s.status}
function deploymentReady(s,st){if(s.fixType==="dns"&&!st.fixed)return "0/0";if(s.fixType==="rollback"&&!st.fixed)return "1/3";return (healthyPod(s,st)?s.replicas:0)+"/"+s.replicas}
function podName(s,st){return st.fixed&&!["selector","storage","dns"].includes(s.fixType)?s.app+"-7c54b69b4c-9k2fq":s.pod}
function serviceName(s){return s.service||s.app}
function endpoints(s,st){if(s.fixType==="storage")return "10.244.0.17:5432";if(s.fixType==="selector"&&!st.fixed)return "<none>";if(!healthyPod(s,st))return s.fixType==="rollback"?"10.244.0.14:8080":"<none>";return Array.from({length:s.replicas},(_,i)=>"10.244.0."+(21+i)+":"+(s.fixType==="dns"?53:8080)).join(",")}
function patchedJSON(command){const start=command.indexOf("{"),end=command.lastIndexOf("}");if(start<0||end<start)return null;try{return JSON.parse(command.slice(start,end+1))}catch{return null}}
function runCommand(raw,s,st){
 const cmd=raw.trim();const ret=(out,type="")=>({out,type});const error=x=>ret(x,"error");const normalized=cmd.replace(/\s+/g," ").trim();
 if(!cmd)return ret("");
 if(cmd==="clear")return {out:"",clear:true};
 if(cmd==="help"||cmd==="kubectl help"||cmd==="kubectl --help")return ret("KubeLab simulated command reference\n\n kubectl get pods|deploy|svc|endpoints|events|nodes|pvc|cm|sc\n kubectl describe pod|deployment|service|pvc|node NAME\n kubectl logs POD or deployment/NAME [--previous]\n kubectl get RESOURCE NAME -o yaml\n kubectl rollout history|status|restart|undo deployment/NAME\n kubectl set env|image|resources deployment/NAME ...\n kubectl patch RESOURCE NAME -p '{...}'\n kubectl scale deployment/NAME --replicas=N\n kubectl exec deployment/NAME -- df -h /data\n kubectl exec -n production dns-probe -- nslookup kubernetes.default\n\n Context: "+s.ns+" (simulated). Use -n NAMESPACE, -A, clear, help, or ↑/↓ for history.\n Unsupported commands never execute.");
 if(cmd==="pwd")return ret("/home/sre");
 if(cmd==="whoami")return ret("sre");
 if(cmd==="kubectl config current-context")return ret("kubelab-sandbox");
 if(cmd==="kubectl config view --minify")return ret("apiVersion: v1\nkind: Config\ncurrent-context: kubelab-sandbox\ncontexts:\n- name: kubelab-sandbox\n  context:\n    cluster: simulated-cluster\n    namespace: "+s.ns+"\n    user: sre");
 if(cmd==="kubectl version"||cmd==="kubectl version --client")return ret("Client Version: v1.31.0 (simulated)\nKustomize Version: v5.4.2\nServer Version: v1.31.0 (simulated)");
 if(!/^kubectl(?:\s|$)/.test(cmd))return error("bash: command not supported in this simulated terminal. Type help.");
 let tokens=normalized.split(" ").slice(1), ns=s.ns, all=false;
 tokens=tokens.filter((t,i,a)=>{if(t==="-A"||t==="--all-namespaces"){all=true;return false}if(t==="-n"||t==="--namespace"){ns=a[i+1];return false}if(i&&(a[i-1]==="-n"||a[i-1]==="--namespace"))return false;if(t.startsWith("--namespace=")){ns=t.split("=")[1];return false}if(t.startsWith("-n=")){ns=t.split("=")[1];return false}return true});
 let verb=tokens[0]||"",resource=tokens[1]||"",kind=kindOf(resource.split("/")[0]),name=resource.includes("/")?resource.split("/")[1]:tokens[2]&&!tokens[2].startsWith("-")?tokens[2]:"";
 const target=name===s.app||name.startsWith(s.app+"-")||name===s.pod;
 const diag=()=>{if(!st.fixed)st.diagnosed=true};
 const verify=()=>{if(st.fixed)st.verified=true};
 const fix=msg=>{st.fixed=true;st.verified=false;return ret(msg,"ok")};
 const currentPod=podName(s,st), currentImg=st.fixed&&s.goodImage?s.goodImage:s.image;
 const podCheck=()=>{if(s.fixType==="pending"||s.fixType==="image"||s.fixType==="oom"||s.fixType==="readiness"){verify()}else if(st.fixed&&!["selector","storage","dns"].includes(s.fixType))verify()};
 const nsLabel=all?"NAMESPACE   ":"",prefix=all?s.ns.padEnd(12):"";
 if(ns!==s.ns&&!all&&!(s.fixType==="dns"&&ns==="production"&&verb==="exec")&&!["node","namespace","storageclass"].includes(kind))return error("No resources found in "+ns+" namespace. Current lab resources are in "+s.ns+".");
 if(verb==="get"){
  const yaml=/(?:-o\s+|--output=)yaml/.test(cmd),wide=/(?:-o\s+|--output=)wide/.test(cmd);
  if(kind==="pod"){
   if(name&&!target&&name!==currentPod)return error('Error from server (NotFound): pods "'+name+'" not found');
   if(st.fixed)podCheck();
   let data=nsLabel+"NAME                                          READY   STATUS             RESTARTS   AGE"+(wide?"    IP            NODE":"")+(cmd.includes("--show-labels")?"    LABELS":"");
   if(s.fixType==="dns"&&!st.fixed)return ret("No resources found in kube-system namespace.");
   if(yaml)return ret("apiVersion: v1\nkind: Pod\nmetadata:\n  name: "+currentPod+"\n  namespace: "+s.ns+"\n  labels:\n    app: "+s.app+"\nspec:\n  containers:\n  - name: "+s.container+"\n    image: "+currentImg+"\nstatus:\n  phase: "+(podStatus(s,st)==="Pending"?"Pending":"Running")+"\n  containerStatuses:\n  - ready: "+(podReady(s,st)==="1/1")+"\n    restartCount: "+(healthyPod(s,st)?0:6)+"\n    state:\n      "+(healthyPod(s,st)?"running: {}":"waiting:\n        reason: "+podStatus(s,st)));
   const rows=name?1:s.replicas;
   for(let i=0;i<rows;i++){const pn=i?currentPod.replace(/[^-]+$/,"v"+(8273+i)):currentPod;data+="\n"+prefix+pn.padEnd(46)+podReady(s,st).padEnd(8)+podStatus(s,st).padEnd(19)+(healthyPod(s,st)?"0":"6").padEnd(11)+(st.fixed?"28s":"12m")+(wide?"    "+(podStatus(s,st)==="Pending"?"<none>        <none>":"10.244.0."+(21+i)+"    lab-worker-01"):"")+(cmd.includes("--show-labels")?"    app="+s.app:"")}
   return ret(data);
  }
  if(kind==="deployment"||kind==="replicaset"){
   if(name&&!target)return error('Error from server (NotFound): '+kind+' "'+name+'" not found');
   if(s.fixType==="dns"||s.fixType==="rollout")diag();
   if(st.fixed&&kind==="deployment"&&!["selector","storage","dns"].includes(s.fixType))verify();
   if(yaml)return ret("apiVersion: apps/v1\nkind: Deployment\nmetadata:\n  name: "+s.app+"\n  namespace: "+s.ns+"\nspec:\n  replicas: "+(s.fixType==="dns"&&!st.fixed?0:s.replicas)+"\n  selector:\n    matchLabels:\n      app: "+s.app+"\n  template:\n    metadata:\n      labels:\n        app: "+s.app+"\n    spec:\n      containers:\n      - name: "+s.container+"\n        image: "+currentImg+"\n        "+(st.fixed?s.healthy:s.problem)+"\nstatus:\n  readyReplicas: "+deploymentReady(s,st).split("/")[0]);
   const ready=deploymentReady(s,st);return ret(nsLabel+"NAME                      READY   UP-TO-DATE   AVAILABLE   AGE\n"+prefix+(kind==="replicaset"?s.app+"-6dfcc4677d":s.app).padEnd(26)+ready.padEnd(8)+(s.fixType==="dns"&&!st.fixed?0:s.replicas).toString().padEnd(13)+ready.split("/")[0].padEnd(12)+"35m");
  }
  if(kind==="service"||kind==="endpoints"||kind==="endpointslice"){
   if(name&&name!==serviceName(s))return error('Error from server (NotFound): '+kind+' "'+name+'" not found');
   if(s.fixType==="selector"||s.fixType==="dns")diag();
   if(kind!=="service"&&["selector","dns"].includes(s.fixType))verify();
   if(yaml)return ret("apiVersion: v1\nkind: "+(kind==="service"?"Service":"Endpoints")+"\nmetadata:\n  name: "+serviceName(s)+"\n  namespace: "+s.ns+(kind==="service"?"\nspec:\n  selector:\n    app: "+(s.fixType==="selector"&&!st.fixed?"checkout-v1":s.app)+"\n  ports:\n  - port: "+(s.fixType==="dns"?53:80)+"\n    targetPort: "+(s.fixType==="dns"?53:8080):"\nsubsets: "+endpoints(s,st)));
   return ret(kind==="service"?nsLabel+"NAME               TYPE        CLUSTER-IP      EXTERNAL-IP   PORT(S)     AGE\n"+prefix+serviceName(s).padEnd(19)+"ClusterIP   "+(s.fixType==="dns"?"10.96.0.10":"10.96.42.21")+"     <none>        "+(s.fixType==="dns"?"53/UDP,53/TCP":"80/TCP")+"      35m":nsLabel+"NAME               ENDPOINTS                                   AGE\n"+prefix+serviceName(s).padEnd(19)+endpoints(s,st).padEnd(44)+"35m");
  }
  if(kind==="event"){if(!st.fixed&&["crashloop","image","oom","pending","readiness","rollout","dns"].includes(s.id))diag();return ret("LAST SEEN   TYPE      REASON                  OBJECT\n2m          "+(st.fixed?"Normal    SuccessfulCreate        deployment/"+s.app:"Warning   "+s.event+"\n            Object: "+s.app));}
  if(kind==="node"){return ret("NAME            STATUS   ROLES           AGE   VERSION"+(wide?"   INTERNAL-IP   OS-IMAGE":"")+"\nlab-worker-01   Ready    control-plane   4h    v1.31.0"+(wide?"   192.168.49.2  Linux":""))}
  if(kind==="namespace")return ret("NAME          STATUS   AGE\ndefault       Active   4h\nkube-system   Active   4h"+(s.ns!=="kube-system"?"\n"+s.ns.padEnd(14)+"Active   35m":""));
  if(kind==="configmap"){
   if(s.fixType!=="config"||name&&name!=="catalog-config")return ret("No matching ConfigMaps found.");
   diag();const url=st.configPatched?"http://inventory:8080":"http://inventory-old:8080";return ret(yaml?"apiVersion: v1\nkind: ConfigMap\nmetadata:\n  name: catalog-config\n  namespace: catalog\ndata:\n  INVENTORY_URL: "+url:"NAME             DATA   AGE\ncatalog-config   1      35m");
  }
  if(kind==="pvc"){if(s.fixType!=="storage"||name&&name!=="data")return ret("No matching PVCs found.");diag();return ret(yaml?"apiVersion: v1\nkind: PersistentVolumeClaim\nmetadata:\n  name: data\n  namespace: database\nspec:\n  accessModes: [ReadWriteOnce]\n  storageClassName: fs-expandable\n  resources:\n    requests:\n      storage: "+(st.fixed?"2Gi":"1Gi")+"\nstatus:\n  phase: Bound\n  capacity:\n    storage: "+(st.fixed?"2Gi":"1Gi"):"NAME   STATUS   VOLUME        CAPACITY   ACCESS MODES   STORAGECLASS    AGE\ndata   Bound    pvc-2a7f51    "+(st.fixed?"2Gi":"1Gi")+"        RWO            fs-expandable   35m")}
  if(kind==="storageclass")return ret("NAME                       PROVISIONER            RECLAIMPOLICY   VOLUMEBINDINGMODE   ALLOWVOLUMEEXPANSION\nfs-expandable               lab.csi.example        Retain          Immediate           true");
  if(kind==="all")return ret(runCommand("kubectl get pods",s,st).out+"\n\n"+runCommand("kubectl get deploy",s,st).out+"\n\n"+runCommand("kubectl get svc",s,st).out);
  return error("error: unsupported resource type in this simulation: "+resource);
 }
 if(verb==="describe"){
  if(kind==="pod"||kind==="deployment"){
   if(name&&!target&&name!==currentPod)return error('Error from server (NotFound): '+kind+' "'+name+'" not found');
   if(["crashloop","image","oom","pending","readiness","dns","rollout"].includes(s.id))diag();
   if(s.fixType==="dns"&&kind==="pod"&&!st.fixed)return ret("No resources found in kube-system namespace.");
   if(kind==="deployment")return ret("Name:                   "+s.app+"\nNamespace:              "+s.ns+"\nSelector:               app="+s.app+"\nReplicas:               "+deploymentReady(s,st)+" ready\nPod Template:\n  Containers:\n   "+s.container+":\n    Image: "+currentImg+"\n    "+(st.fixed?s.healthy:s.problem)+"\nConditions:\n  Available: "+(healthyPod(s,st)?"True":"False")+"\n  Progressing: "+(st.fixed?"True":s.id==="rollout"?"False (ProgressDeadlineExceeded)":"True")+"\nEvents:\n  "+(st.fixed?"Normal  ScalingReplicaSet  Scaled up new ReplicaSet":s.event));
   return ret("Name:           "+currentPod+"\nNamespace:      "+s.ns+"\nNode:           "+(s.status==="Pending"&&!st.fixed?"<none>":"lab-worker-01")+"\nLabels:         app="+s.app+"\nStatus:         "+(s.status==="Pending"&&!st.fixed?"Pending":"Running")+"\nContainers:\n  "+s.container+":\n    Image:      "+currentImg+"\n    State:      "+(healthyPod(s,st)?"Running":s.status==="Running"?"Running":"Waiting\n      Reason: "+s.status)+"\n    Ready:      "+(podReady(s,st)==="1/1")+(s.reason&&!st.fixed?"\n    Last State: Terminated\n      Reason:   "+s.reason+"\n      Exit Code: "+(s.reason==="OOMKilled"?"137":"1"):"")+"\n    Restart Count: "+(healthyPod(s,st)?0:6)+"\n    "+(st.fixed?s.healthy:s.problem)+"\nEvents:\n  Type     Reason     Message\n  "+(st.fixed?"Normal   Started    Started container "+s.container:s.event));
  }
  if(kind==="service"){if(name&&name!==serviceName(s))return error("Error from server (NotFound): service not found");if(["selector","dns"].includes(s.fixType))diag();return ret("Name:              "+serviceName(s)+"\nNamespace:         "+s.ns+"\nSelector:          app="+(s.fixType==="selector"&&!st.fixed?"checkout-v1":s.app)+"\nType:              ClusterIP\nIP:                "+(s.fixType==="dns"?"10.96.0.10":"10.96.42.21")+"\nPort:              "+(s.fixType==="dns"?"dns 53/UDP":"http 80/TCP")+"\nTargetPort:        "+(s.fixType==="dns"?53:8080)+"\nEndpoints:         "+endpoints(s,st)+"\nEvents:            <none>")}
  if(kind==="node"){if(s.fixType==="cpu")diag();return ret("Name:               lab-worker-01\nConditions:         Ready=True\nCapacity:\n  cpu: 2\n  memory: 8192Mi\nAllocatable:\n  cpu: 2\n  memory: 7680Mi\nAllocated resources:\n  cpu requests: 1100m\n  memory requests: 2048Mi")}
  if(kind==="pvc")return runCommand("kubectl get pvc "+name+" -o yaml",s,st);
  if(kind==="configmap")return runCommand("kubectl get configmap "+name+" -o yaml",s,st);
  return error("error: describe is not modeled for "+kind);
 }
 if(verb==="logs"){
  const ref=tokens[1]||"";if(!ref)return error("error: expected POD or TYPE/NAME");
  if(!ref.includes(s.app))return error("Error from server (NotFound): pod or deployment not found");
  if(["crashloop","config","oom","rollout","readiness","storage"].includes(s.id))diag();
  return ret(st.fixed?"2026-12-28T10:30:01Z INFO Service initialized successfully\n2026-12-28T10:30:02Z INFO Ready; health check passed":s.logs,s.logs.startsWith("Error")&&!st.fixed?"error":"");
 }
 if(verb==="rollout"){
  const action=tokens[1],ref=tokens[2]||"",refname=ref.includes("/")?ref.split("/")[1]:tokens[3];
  if(refname!==s.app)return error('Error from server (NotFound): deployment "'+(refname||"")+'" not found');
  if(action==="history"){if(s.fixType==="rollback")diag();return ret("deployment.apps/"+s.app+"\nREVISION  CHANGE-CAUSE\n1         "+(s.goodImage||"initial stable deployment")+"\n2         "+s.image+(st.fixed&&s.fixType==="rollback"?"\n3         "+s.goodImage+" (rollback)":""))}
  if(action==="status"){if(s.fixType==="rollback")diag();if(st.fixed&&!["selector","dns","storage"].includes(s.fixType))verify();return ret(st.fixed||healthyPod(s,st)?'deployment "'+s.app+'" successfully rolled out':'Waiting for deployment "'+s.app+'" rollout to finish: 0 of '+s.replicas+' updated replicas are available...\n'+(s.fixType==="rollback"?"error: deployment exceeded its progress deadline":"Rollout not ready (simulation returns without blocking)."))}
  if(action==="undo"&&s.fixType==="rollback"){if(cmd.includes("--to-revision")&&!/--to-revision(?:=|\s+)1(?:\s|$)/.test(cmd))return error("error: revision is not the previous healthy revision");return fix("deployment.apps/"+s.app+" rolled back")}
  if(action==="restart"){if(s.fixType==="config"&&st.configPatched)return fix("deployment.apps/"+s.app+" restarted");return ret("deployment.apps/"+s.app+" restarted\nWarning: the underlying incident remains unresolved.","error")}
  return error("error: unsupported rollout action for this scenario");
 }
 if(verb==="set"){
  const action=tokens[1],ref=tokens[2]||"",refname=ref.includes("/")?ref.split("/")[1]:tokens[3];if(refname!==s.app)return error("Error from server (NotFound): deployment not found");
  if(action==="env"&&s.fixType==="env"&&/(?:^|\s)DB_HOST=postgres(?:\s|$)/.test(cmd))return fix("deployment.apps/"+s.app+" env updated");
  if(action==="image"&&s.fixType==="image"&&tokens.includes(s.container+"="+s.goodImage))return fix("deployment.apps/"+s.app+" image updated");
  if(action==="resources"&&s.fixType==="memory"&&/--limits(?:=|\s+)memory=512Mi(?:,|\s|$)/.test(cmd)&&/--requests(?:=|\s+)memory=256Mi(?:,|\s|$)/.test(cmd))return fix("deployment.apps/"+s.app+" resource requirements updated");
  if(action==="resources"&&s.fixType==="cpu"&&/--requests(?:=|\s+)cpu=(?:500m|0\.5)(?:,|\s|$)/.test(cmd))return fix("deployment.apps/"+s.app+" resource requirements updated");
  return error("Changes not applied: the requested values do not match the lab's remediation target. Check incident evidence or hints.");
 }
 if(verb==="patch"){
  const p=patchedJSON(cmd);if(!p)return error("error: valid JSON patch payload required (-p '{...}')");
  if(s.fixType==="selector"&&kind==="service"&&name===s.service&&p.spec?.selector?.app==="checkout")return fix("service/"+s.service+" patched");
  if(s.fixType==="probe"&&kind==="deployment"&&name===s.app){const c=p.spec?.template?.spec?.containers?.find?.(c=>c.name===s.container);if(c?.readinessProbe?.httpGet?.port===8080&&c?.readinessProbe?.httpGet?.path==="/healthz")return fix("deployment.apps/"+s.app+" patched")}
  if(s.fixType==="config"&&kind==="configmap"&&name==="catalog-config"&&p.data?.INVENTORY_URL==="http://inventory:8080"){st.configPatched=true;return ret("configmap/catalog-config patched\nExisting pods still have their original environment. Restart the deployment.","ok")}
  if(s.fixType==="storage"&&kind==="pvc"&&name==="data"&&p.spec?.resources?.requests?.storage==="2Gi")return fix("persistentvolumeclaim/data patched\nSimulated volume expansion complete; verify filesystem usage.");
  return error("Patch not applied: target or corrective value does not match the modeled incident.");
 }
 if(verb==="scale"){
  if(s.fixType==="dns"&&kind==="deployment"&&name===s.app&&/--replicas(?:=|\s+)2(?:\s|$)/.test(cmd))return fix("deployment.apps/coredns scaled");
  return error("Scale not applied: scaling does not resolve this incident or replica count is invalid.");
 }
 if(verb==="exec"){
  if(s.fixType==="storage"&&cmd.includes(s.app)&&/\bdf\b/.test(cmd)&&cmd.includes("/data")){diag();verify();return ret("Filesystem      Size  Used Avail Use% Mounted on\n/dev/sda1       "+(st.fixed?"2.0G  1.0G  1.0G  50%":"1.0G  1.0G     0 100%")+" /data")}
  if(s.fixType==="dns"&&/\b(nslookup|dig)\b/.test(cmd)){diag();verify();return ret(st.fixed?"Server: 10.96.0.10\nAddress: 10.96.0.10:53\n\nName: kubernetes.default.svc.cluster.local\nAddress: 10.96.0.1":";; connection timed out; no servers could be reached",st.fixed?"ok":"error")}
  return error("Exec is simulated only for scenario-specific filesystem or DNS checks.");
 }
 if(verb==="top"){if(kind==="node")return ret("NAME            CPU(cores)   CPU%   MEMORY(bytes)   MEMORY%\nlab-worker-01   535m         26%    2050Mi          27%");if(kind==="pod")return ret("NAME                                          CPU(cores)   MEMORY(bytes)\n"+currentPod.padEnd(46)+"120m         "+(s.fixType==="memory"&&!st.fixed?"118Mi":"325Mi"));return error("error: specify pod or node")}
 return error("error: command not implemented in the sandbox. Type help for supported commands. Use hints for the exact corrective action.");
}
