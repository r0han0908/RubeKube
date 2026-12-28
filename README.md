# KubeLab — Hands-on Kubernetes SRE Lab

**Version:** 2.1.0

KubeLab is a local, terminal-first training platform for practicing Kubernetes troubleshooting. It creates real incidents in a dedicated Minikube cluster and lets you investigate, repair and verify them using your own terminal or the web interface.

## Features

- 10 built-in Kubernetes incident scenarios.
- Real Minikube resources and Kubernetes reconciliation.
- Native terminal integration: use your aliases, shortcuts, editors and CLI tools.
- Live resource explorer, optional web terminal and YAML editor.
- Guided troubleshooting, challenge mode, hints and recovery checks.
- Plug-and-play scenario packs with YAML manifests, fault injection and verification rules.
- Offline browser simulator when Minikube is unavailable.

## 1. Prerequisites

Install the following:

| Tool | Purpose |
| --- | --- |
| Node.js 18+ | Runs the local web server |
| Minikube | Creates the dedicated Kubernetes cluster |
| kubectl | Interacts with Kubernetes |
| Docker Desktop or Docker Engine | Default Minikube driver |

On macOS, with Homebrew:

```bash
brew install node minikube kubectl
```

Install Docker Desktop separately and start it. On Linux or Windows, install the equivalent tools for your platform.

Check that everything is available:

```bash
node --version
npm --version
minikube version
kubectl version --client
docker info
```

Allocate at least 2 CPU cores and approximately 4 GB RAM to the cluster. Internet access is needed for the initial Kubernetes and container image downloads.

## 2. Start KubeLab

1. Extract the KubeLab v2.1 ZIP into a permanent local folder.
2. Open a terminal in the extracted folder.
3. Start the server:

```bash
cd kubelab-v2.1
npm start
```

No `npm install` is necessary; the application has no third-party Node.js dependencies.

4. Open [http://localhost:8080](http://localhost:8080).
5. Click **Check setup**, then **Start Minikube**.
6. Wait until the dedicated cluster is connected.
7. Select an incident and click **Launch scenario**.

KubeLab creates a fresh namespace, installs the scenario's manifests and prepares restricted learner credentials. The first launch may take several minutes.

## 3. Use your own terminal

1. Open the **Your terminal** tab in the KubeLab dashboard.
2. Select your shell (Bash/Zsh, Fish or PowerShell).
3. Copy the generated connection command.
4. Paste it into a new tab in Terminal, iTerm2, Warp, VS Code or your preferred terminal.
5. Confirm the context before running commands:

```bash
kubectl config current-context
kubectl get pods
kubectl get events --sort-by=.lastTimestamp
```

The context must match the incident's `kubelab-<session>` namespace shown in the dashboard.

If you already use aliases, continue to use them:

```bash
k get pods
k get deploy
k get svc
k edit deployment payments-api
```

Here, `k` assumes that you have configured it as an alias for `kubectl`. Normal shell completion, pipes, scripts, editors and interactive Kubernetes commands remain available. Your aliases must respect the active `KUBECONFIG`; commands hardcoding another context or config can override it.

You can also retrieve the connection command from the project directory:

```bash
npm run lab:connect
```

Paste the command it prints into your shell. For Fish or PowerShell, add `-- --fish` or `-- --powershell` respectively.

When finished, run `kubelab_leave` in Bash/Zsh to restore the previous kubeconfig. In Fish or PowerShell, close the dedicated terminal tab.

## 4. Practice an incident

### Example: CrashLoopBackOff

Launch the **CrashLoopBackOff** scenario. The payments API fails at startup because its `DB_HOST` environment variable is missing.

Investigate the workload from your connected terminal:

```bash
kubectl get pods
kubectl describe deployment payments-api
kubectl logs deployment/payments-api --previous
```

Repair the application:

```bash
kubectl set env deployment/payments-api DB_HOST=postgres
kubectl rollout status deployment/payments-api
```

Alternatively, run `kubectl edit deployment payments-api` and add the environment variable in the YAML.

Return to the browser and click **Verify recovery**. The incident is solved when both the deployment readiness and the required environment variable checks pass.

### Other ways to fix incidents

- **YAML editor:** open a resource's YAML, modify it, click **Validate**, optionally **Diff**, then **Apply manifest**. Use **Replace** only when editing a loaded resource and intending a full replacement.
- **Web terminal:** run supported non-interactive kubectl commands.
- **Resource actions:** use controls to inspect, edit, scale, change images, restart or roll back compatible resources.

Enable **Challenge mode** to hide explicit solutions in the incident briefing.

## 5. Included scenarios

| # | Incident | Learning objective |
| --- | --- | --- |
| 1 | CrashLoopBackOff | Troubleshoot startup errors and environment variables |
| 2 | ImagePullBackOff | Diagnose image and registry issues |
| 3 | OOMKilled worker | Adjust container resource requests and limits |
| 4 | Pod stuck Pending | Diagnose scheduling constraints |
| 5 | Service has no endpoints | Repair Service selectors |
| 6 | Readiness probe failure | Diagnose health check configuration |
| 7 | Stale ConfigMap values | Update configuration and restart workloads |
| 8 | Service DNS lookup failure | Troubleshoot Service discovery |
| 9 | PVC stuck Pending | Diagnose storage provisioning |
| 10 | Failed deployment rollout | Recover a broken release using rollback |

The DNS and PVC incidents use local, namespaced faults rather than altering cluster-wide DNS or existing production volumes.

## 6. Architecture

```mermaid
flowchart TD
    UI["Web dashboard / Scenario Studio"] --> API["Local Node.js HTTP API"]
    PACKS["Built-in and custom scenario packs"] --> API
    API --> ENGINE["Scenario engine / Cluster adapter"]
    ENGINE --> ADMIN["Dedicated Minikube admin context"]
    ENGINE --> LEARNER["Namespaced learner operations"]
    ADMIN --> K8S["Minikube Kubernetes API"]
    LEARNER --> K8S
    ENGINE --> AUTH["Short-lived learner kubeconfig"]
    AUTH --> TERM["Your native terminal"]
    TERM --> K8S
    K8S --> CHECKS["Resource inspection and recovery checks"]
    CHECKS --> API
```

### Components

| Component | Responsibility |
| --- | --- |
| Web UI | Select scenarios, display incident briefing, resources, hints and recovery state |
| Node.js API | Coordinate scenario lifecycle and browser operations |
| Scenario engine | Load packs, create namespaces, deploy manifests, inject faults and evaluate checks |
| Minikube | Run the actual Kubernetes workloads |
| Native terminal | Connect directly to Kubernetes using a namespace-scoped kubeconfig |
| Scenario Studio | Create, import, edit and export reusable scenario definitions |

### Scenario lifecycle

```text
Select scenario
    -> Create unique namespace, learner RBAC and quota
    -> Validate and apply Kubernetes manifests
    -> Optionally wait for a healthy baseline
    -> Inject declared faults
    -> Generate terminal access
    -> Investigate and repair the incident
    -> Verify actual Kubernetes state
    -> Reset or remove the namespace
```

The dashboard polls live resources, so changes from your native terminal appear without manually synchronizing state.

## 7. Create a custom scenario (plugin)

Scenarios are declarative JSON packs, not executable host-side plugins.

1. Open **Scenario studio** and choose **Load example**, or click **Create scenario**.
2. Enter a unique ID, title, description, difficulty, incident briefing and hints.
3. Enter the initial Kubernetes manifest as YAML or JSON.
4. Optionally add deployment names to wait for and fault patches to inject after the healthy baseline.
5. Define recovery checks.
6. Click **Save scenario pack**.
7. Find your scenario in the **Custom** filter and launch it.
8. Use **Export pack JSON** to share it. Other users can install it with **Import JSON**.

You can also install trusted packs by placing JSON files in `packs/custom/` and refreshing the application.

### Example pack

Save the following as `packs/custom/my-config-incident.json` (create the folder if needed):

```json
{
  "version": 1,
  "id": "my-config-incident",
  "title": "Incorrect feature configuration",
  "category": "Configuration",
  "difficulty": "Beginner",
  "description": "Repair a broken feature flag.",
  "briefing": "Restore FEATURE_ENABLED to true.",
  "symptoms": "A feature stopped working after a configuration change.",
  "hints": ["Inspect the ConfigMap.", "Correct the feature flag."],
  "manifest": "apiVersion: v1\nkind: ConfigMap\nmetadata:\n  name: feature-config\ndata:\n  FEATURE_ENABLED: 'false'\n",
  "waitFor": [],
  "faults": [],
  "checks": [
    {
      "type": "fieldEquals",
      "resource": "configmap",
      "name": "feature-config",
      "path": "data.FEATURE_ENABLED",
      "equals": "true",
      "label": "Feature flag enabled"
    }
  ]
}
```

Do not hard-code namespaces into your manifests. KubeLab assigns the namespace on launch.

Supported recovery check types:

- `deploymentReady` — desired replicas ready and updated.
- `serviceEndpoints` — a minimum number of ready endpoints.
- `pvcBound` — persistent volume claim is bound.
- `podReady` — Pod Ready condition is true.
- `resourceExists` — a named resource exists.
- `fieldEquals` — matches a specific JSON field.
- `arrayContains` — matches an item in an array.

All checks must pass for the incident to be marked resolved.

## 8. Project structure

```text
kubelab-v2.1/
├── server.js                  # Local HTTP API and web server
├── cli.js                     # Connection and cluster management CLI
├── package.json
├── lib/
│   ├── cluster.js             # Minikube lifecycle and scenario engine
│   ├── terminal-access.js     # Native terminal credential management
│   ├── packs.js               # Pack discovery and validation
│   ├── commands.js            # Web-terminal command guardrails
│   └── process.js             # Child process execution
├── packs/
│   ├── 01-crashloop.json ...   # Ten built-in definitions
│   └── custom/                # Installed user-defined scenarios
├── public/                    # Web dashboard and offline simulator
├── scripts/smoke-live.js
├── tests/
└── .kubelab-runtime/          # Generated locally; never commit/share
```

## 9. Configuration and safety

Defaults: port 8080, Docker driver, 2 CPUs and 4096 MB of cluster memory.

To change them on macOS/Linux:

```bash
PORT=8081 KUBELAB_CPUS=4 KUBELAB_MEMORY=6144 KUBELAB_DRIVER=docker npm start
```

On PowerShell, set variables with e.g. `$env:PORT=8081` before running `npm start`.

KubeLab uses a dedicated Minikube profile derived from the project path, separate from your regular kubeconfig. Each scenario has a restricted ServiceAccount, Role/RoleBinding, resource quotas and Baseline Pod Security enforcement. The native terminal receives a short-lived token (requested lifetime: four hours); refresh credentials in the dashboard if it expires.

Keep the generated runtime folder private. Only use trusted scenario packs and never connect this lab backend to a production cluster or publicly expose it. It is designed for local single-user training, not untrusted multi-tenant workloads. Cluster-wide administration is intentionally outside the learner role.

## 10. Reset, stop and clean up

- **Reset:** delete the current namespace and recreate the incident.
- **End lab:** delete the active namespace and its resources.
- **Stop cluster:** shut down dedicated Minikube while preserving its on-disk state.
- **Ctrl+C:** stop the web server only.

After resetting or switching incidents, paste the new terminal connection command. Old terminal sessions remain pinned to their old namespace.

From the project directory, stop the dedicated cluster:

```bash
npm run cluster:stop
```

To permanently delete **only** the dedicated KubeLab cluster and its lab data, stop the web server first:

```bash
npm run cluster:delete -- --confirm
```

Moving the project folder changes the dedicated profile name. Stop the old profile before starting from a new folder to avoid running two clusters.

## 11. Testing and troubleshooting

Run automated tests:

```bash
npm test
```

The v2.1 release passed 30 automated tests (simulator, API, pack validation, command guards and terminal credentials). Real Minikube was unavailable in the development environment, so live end-to-end testing remains to be validated locally.

With the dedicated cluster running and no active practice lab, run the optional integration smoke test:

```bash
npm run smoke:live
```

| Problem | What to check |
| --- | --- |
| Start Minikube is unavailable | Install Minikube and kubectl, start Docker and click Check setup |
| Server not reachable | Run `npm start` from the extracted project directory |
| Terminal credential expired | Click Refresh credentials in the dashboard |
| Wrong terminal context | Copy the current scenario's connection command again |
| Pod takes a long time to start | Check image pulls, scheduling and pod events |
| Recovery checks fail | Inspect the live resources and allow Kubernetes to reconcile |
| No Minikube available | Open the offline Simulator |

## 12. Future roadmap (not yet implemented)

- Timed chaos injection and multi-failure incident chains.
- Prometheus/Grafana observability and alert-driven incidents.
- Advanced Helm, GitOps, autoscaling and RBAC scenarios.
- Community scenario registry and automated scenario testing.
- Interview mode, scoring and team-based exercises.
