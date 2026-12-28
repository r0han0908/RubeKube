'use strict';
// Generates the versioned declarative packs. Edit the JSON files directly to customize.
const fs=require('node:fs');const path=require('node:path');
const busy='busybox:1.36.1',nginx='nginx:1.27-alpine';
const dep=(name,container,replicas=1,extra={})=>({apiVersion:'apps/v1',kind:'Deployment',metadata:{name},spec:{replicas,selector:{matchLabels:{app:name}},template:{metadata:{labels:{app:name}},spec:{automountServiceAccountToken:false,containers:[{name:'app',...container}],...extra}}}});
const shell=(script,extra={})=>({image:busy,command:['sh','-c',script],...extra});
const web=(extra={})=>({image:nginx,ports:[{containerPort:80}],...extra});
const service=(name,selector=name,port=80)=>({apiVersion:'v1',kind:'Service',metadata:{name},spec:{selector:{app:selector},ports:[{name:'http',port,targetPort:80}]}});
const cm=(name,data)=>({apiVersion:'v1',kind:'ConfigMap',metadata:{name},data});
const pvc=(storageClassName)=>({apiVersion:'v1',kind:'PersistentVolumeClaim',metadata:{name:'data'},spec:{accessModes:['ReadWriteOnce'],storageClassName,resources:{requests:{storage:'128Mi'}}}});
const manifest=(...items)=>JSON.stringify({apiVersion:'v1',kind:'List',items},null,2);
const ready=(name,min=1)=>({type:'deploymentReady',name,min,label:name+' deployment reaches desired replicas'});
const ep=(name)=>({type:'serviceEndpoints',name,min:1,label:name+' service has a ready backend'});
const array=(resource,name,path,match,label)=>({type:'arrayContains',resource,name,path,match,label});
const field=(resource,name,path,equals,label)=>({type:'fieldEquals',resource,name,path,equals,label});
const pack=(id,title,category,difficulty,description,briefing,hints,objects,checks,extra={})=>({version:1,id,title,category,difficulty,description,briefing,hints,manifest:manifest(...objects),checks,...extra});
const p=[
pack('crashloop','CrashLoopBackOff','Workloads','Beginner','Repair a repeatedly crashing application.','The payments API exits during startup when DB_HOST is missing. Restore the dependency configuration and wait for Kubernetes to reconcile the Deployment.',
['Inspect kubectl logs deployment/payments-api --previous and describe a failing pod.','The startup script requires DB_HOST=postgres. Use the YAML editor or set env.','kubectl set env deployment/payments-api DB_HOST=postgres; then check rollout status.'],
[dep('payments-api',shell('if [ "$DB_HOST" != postgres ]; then echo "ERROR: DB_HOST must be postgres" >&2; exit 1; fi; echo "payments ready"; exec sleep 36000'))],
[ready('payments-api'),array('deployment','payments-api','spec.template.spec.containers.0.env',{name:'DB_HOST',value:'postgres'},'DB_HOST is postgres')]),
pack('image','ImagePullBackOff','Workloads','Beginner','Recover from an invalid image tag.','The shop API uses a nonexistent nginx image tag. The approved stable image is nginx:1.27-alpine. Fix the release and verify that the container actually starts.',
['Describe the pod and inspect image-pull events.','Compare the container image field with the approved stable image.','kubectl set image deployment/shop-api app=nginx:1.27-alpine, or change the image in YAML.'],
[dep('shop-api',web({image:'nginx:kubelab-tag-does-not-exist'})),service('shop-api')],
[ready('shop-api'),field('deployment','shop-api','spec.template.spec.containers.0.image',nginx,'Deployment uses approved image'),ep('shop-api')]),
pack('oom','OOMKilled worker','Resources','Intermediate','Correct a memory limit that terminates the worker.','The report worker writes a 40 MiB batch into a memory-backed filesystem and sleeps. Its 24Mi memory limit is too small. Give it the approved limit of 128Mi and request of 64Mi.',
['Look at pod last state and resource limits using describe. The worker allocates 40Mi in /dev/shm.','The configured memory limit is 24Mi. A tested lab setting is 128Mi limit and 64Mi request.','kubectl set resources deployment/report-worker -c app --limits=memory=128Mi --requests=memory=64Mi'],
[dep('report-worker',shell('dd if=/dev/zero of=/dev/shm/report-batch bs=1M count=40 && exec sleep 36000',{resources:{requests:{memory:'16Mi'},limits:{memory:'24Mi'}}}))],
[ready('report-worker'),field('deployment','report-worker','spec.template.spec.containers.0.resources.limits.memory','128Mi','Memory limit is 128Mi'),field('deployment','report-worker','spec.template.spec.containers.0.resources.requests.memory','64Mi','Memory request is 64Mi')]),
pack('pending','Pod stuck Pending','Scheduling','Intermediate','Resolve an impossible CPU reservation.','The batch processor requests 100 CPU cores, exceeding the dedicated lab cluster’s allocatable capacity. Lower the request to the validated 100m and confirm scheduling.',
['Describe the Pending pod and find the FailedScheduling event.','The scheduler considers resource requests. The workload requests 100 CPU cores.','kubectl set resources deployment/batch-processor -c app --requests=cpu=100m'],
[dep('batch-processor',shell('exec sleep 36000',{resources:{requests:{cpu:'100'}}}))],
[ready('batch-processor'),field('deployment','batch-processor','spec.template.spec.containers.0.resources.requests.cpu','100m','CPU request reduced to 100m')]),
pack('service','Service has no endpoints','Networking','Intermediate','Repair a Service selector mismatch.','Checkout is healthy but its Service still selects app=checkout-old. Restore the selector app=checkout so the Service gets a Ready endpoint.',
['kubectl get pods --show-labels and kubectl describe svc checkout.','The selector must match the deployment pod labels.','Patch with kubectl patch service checkout -p \'{"spec":{"selector":{"app":"checkout"}}}\' or edit the Service YAML.'],
[dep('checkout',web()),service('checkout','checkout-old')],
[ready('checkout'),field('service','checkout','spec.selector.app','checkout','Service selector matches checkout'),ep('checkout')]),
pack('readiness','Readiness probe failure','Workloads','Intermediate','Restore a real HTTP readiness check.','Gateway runs nginx on port 80, but the readiness probe targets port 8081. Do not remove the probe; fix the HTTP port and confirm the Service is routing.',
['Look at readiness failures in pod events and describe.','The web server listens on port 80. Preserve the HTTP GET probe and correct port.','Edit deployment gateway, set readinessProbe.httpGet.port to 80, and apply.'],
[dep('gateway',web({readinessProbe:{httpGet:{path:'/',port:8081},periodSeconds:3,timeoutSeconds:1}})),service('gateway')],
[ready('gateway'),field('deployment','gateway','spec.template.spec.containers.0.readinessProbe.httpGet.port',80,'Readiness probe targets port 80'),ep('gateway')]),
pack('config','Stale ConfigMap values','Configuration','Intermediate','Recover from stale configuration in existing pods.','The catalog-api loads INVENTORY_URL from catalog-config using envFrom. The app expects http://inventory:8080; the ConfigMap still references a retired host. Correct the ConfigMap and restart the deployment.',
['kubectl get configmap catalog-config -o yaml and read startup logs.','Update INVENTORY_URL to http://inventory:8080. Existing environment variables are not refreshed in running pods.','Patch the ConfigMap and run kubectl rollout restart deployment/catalog-api.'],
[cm('catalog-config',{INVENTORY_URL:'http://inventory-old:8080'}),dep('catalog-api',shell('if [ "$INVENTORY_URL" != "http://inventory:8080" ]; then echo "ERROR: stale INVENTORY_URL=$INVENTORY_URL"; exit 1; fi; echo catalog-ready; exec sleep 36000',{envFrom:[{configMapRef:{name:'catalog-config'}}]}))],
[ready('catalog-api'),field('configmap','catalog-config','data.INVENTORY_URL','http://inventory:8080','ConfigMap points to current inventory')]),
pack('dns','Service DNS lookup failure','Networking','Advanced','Troubleshoot a real namespaced DNS lookup.','The order client tries to resolve inventory-retired, a nonexistent service. The actual Service is inventory. Repair the hostname, not CoreDNS; the failure is limited to this lab namespace.',
['Check the order-client startup logs and kubectl get svc.','The client runs nslookup against INVENTORY_HOST. Change it to inventory.','kubectl set env deployment/order-client INVENTORY_HOST=inventory'],
[dep('inventory',web()),service('inventory'),dep('order-client',shell('echo "Resolving $INVENTORY_HOST"; nslookup "$INVENTORY_HOST" || exit 1; exec sleep 36000',{env:[{name:'INVENTORY_HOST',value:'inventory-retired'}]}))],
[ready('inventory'),ep('inventory'),ready('order-client'),array('deployment','order-client','spec.template.spec.containers.0.env',{name:'INVENTORY_HOST',value:'inventory'},'Client uses correct DNS name')]),
pack('storage','PVC stuck Pending','Storage','Advanced','Diagnose volume provisioning failure.','The database lab has a new, empty PVC named data that references a nonexistent StorageClass kubelab-missing. Minikube’s default storage provisioner normally provides standard. Inspect the Pending PVC, confirm no bound volume exists, scale the deployment to zero, delete only this unused lab claim, recreate it with storageClassName: standard, then scale back to one.',
['kubectl describe pvc data; look for provisioning errors. The claim is new and has no bound data.','StorageClass is immutable on an existing PVC. Re-create the unbound claim with the standard StorageClass. Never delete a populated production PVC as a repair.','Scale deployment/database to 0; delete the unbound PVC data. Once it is gone, create a PVC named data with accessModes ReadWriteOnce, storageClassName standard, and 128Mi requested storage using New manifest. Scale the deployment back to 1.'],
[pvc('kubelab-missing'),dep('database',shell('echo "volume mounted"; exec sleep 36000',{volumeMounts:[{name:'data',mountPath:'/data'}]}),1,{volumes:[{name:'data',persistentVolumeClaim:{claimName:'data'}}]})],
[{type:'pvcBound',name:'data',label:'PVC data is Bound'},field('pvc','data','spec.storageClassName','standard','PVC uses the standard StorageClass'),ready('database')]),
pack('rollout','Failed deployment rollout','Deployments','Advanced','Roll back a genuine Deployment revision.','The frontend baseline runs the stable nginx image. KubeLab waits for the healthy baseline, then injects a bad image revision. The approved recovery is to undo the rollout and restore the previous pod template.',
['kubectl rollout history deployment/frontend and kubectl describe deployment frontend.','Observe the extra ReplicaSet and failed new pods. Revision 1 is the stable baseline.','kubectl rollout undo deployment/frontend, then kubectl rollout status deployment/frontend.'],
[dep('frontend',web(),2),service('frontend')],
[ready('frontend',2),field('deployment','frontend','spec.template.spec.containers.0.image',nginx,'Stable image restored'),ep('frontend')],
{waitFor:['frontend'],faults:[{resource:'deployment',name:'frontend',type:'strategic',patch:{spec:{template:{spec:{containers:[{name:'app',image:'nginx:kubelab-broken-release'}]}}}}}]})
];
const symptoms={
 crashloop:'The payments API is unavailable. Pods repeatedly restart after a configuration change.',
 image:'The shop API release is stalled. New replicas never start.',
 oom:'The report worker is terminated shortly after starting its batch. Jobs are not completing.',
 pending:'The night batch processor remains Pending despite a healthy cluster.',
 service:'Checkout workloads seem healthy, but clients cannot connect through the Service.',
 readiness:'The gateway processes are running but traffic does not reach Ready replicas.',
 config:'The catalog application fails shortly after a dependency migration.',
 dns:'The order client is failing startup name resolution, while inventory is deployed.',
 storage:'The database workload cannot start because its new empty data claim is not provisioned.',
 rollout:'A frontend deployment is stalled. Old replicas remain available, but new replicas are failing.'
};
for(const x of p)x.symptoms=symptoms[x.id];
for(let i=0;i<p.length;i++)fs.writeFileSync(path.join(__dirname,String(i+1).padStart(2,'0')+'-'+p[i].id+'.json'),JSON.stringify(p[i],null,2)+'\n');
