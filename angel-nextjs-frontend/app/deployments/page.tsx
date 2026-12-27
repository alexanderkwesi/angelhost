"use client";

import { FormEvent, useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { api } from "@/lib/api";
import { Activity, AlertCircle, CheckCircle2, ChevronDown, Clock3, ExternalLink, FileCode2, GitBranch, Layers3, Plus, RefreshCw, Rocket, Server, Terminal, Trash2, XCircle } from "lucide-react";

type Repository = { id: string; name: string; clone_url: string | null; default_branch: string };
type Deployment = {
  id: string; repository_id?: string; deployment_name: string; hosting_type: string; framework?: string;
  build_command?: string; output_directory?: string; runtime_command?: string; deployment_url?: string;
  status: string; created_at?: string; updated_at?: string;
};
type Database = { id: string; name: string; status?: string };
type LogResult = { status: string; logs: string };
type EnvResult = { variables: string[] };

const statusClass = (status: string) => /ready|success|live|published/i.test(status) ? "ready" : /fail|error/i.test(status) ? "failed" : /build|deploy|queue|pending|starting/i.test(status) ? "working" : "neutral";

export default function DeploymentsPage() {
  const [repositories, setRepositories] = useState<Repository[]>([]);
  const [deployments, setDeployments] = useState<Deployment[]>([]);
  const [databases, setDatabases] = useState<Database[]>([]);
  const [selectedRepo, setSelectedRepo] = useState("");
  const [deploymentName, setDeploymentName] = useState("");
  const [branch, setBranch] = useState("main");
  const [hostingType, setHostingType] = useState<"static" | "dynamic" | "backend">("static");
  const [frontendDir, setFrontendDir] = useState("");
  const [frontendBuild, setFrontendBuild] = useState("");
  const [frontendOutput, setFrontendOutput] = useState("dist");
  const [backendDir, setBackendDir] = useState("");
  const [backendStart, setBackendStart] = useState("npm start");
  const [databaseId, setDatabaseId] = useState("");
  const [isPublic, setIsPublic] = useState(true);
  const [creating, setCreating] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [activeDeployment, setActiveDeployment] = useState("");
  const [logs, setLogs] = useState("");
  const [logsLoading, setLogsLoading] = useState(false);
  const [envNames, setEnvNames] = useState<string[]>([]);
  const [envKey, setEnvKey] = useState("");
  const [envValue, setEnvValue] = useState("");
  const [envSaving, setEnvSaving] = useState(false);

  const loadAll = useCallback(async () => {
    setLoading(true);
    const results = await Promise.allSettled([
      api<Repository[]>("/api/repositories"),
      api<Deployment[]>("/api/deployments"),
      api<Database[]>("/api/sqlite")
    ]);
    if (results[0].status === "fulfilled") setRepositories(results[0].value);
    if (results[1].status === "fulfilled") setDeployments(results[1].value);
    if (results[2].status === "fulfilled") setDatabases(results[2].value);
    const failed = results.find(result => result.status === "rejected");
    if (failed?.status === "rejected") setError(failed.reason instanceof Error ? failed.reason.message : "Some deployment data could not be loaded.");
    else setError("");
    setLoading(false);
  }, []);

  useEffect(() => {
    void loadAll();
    const requested = new URLSearchParams(window.location.search).get("repository");
    if (requested) setSelectedRepo(requested);
  }, [loadAll]);
  useEffect(() => {
    const repo = repositories.find(item => item.id === selectedRepo);
    if (!repo) return;
    setDeploymentName(current => current || repo.name);
    setBranch(repo.default_branch || "main");
  }, [repositories, selectedRepo]);

  const selectedDeployment = useMemo(() => deployments.find(item => item.id === activeDeployment), [deployments, activeDeployment]);
  // True when the open build log shows that Docker could not be reached.
  const dockerDown = /dockerDesktopLinuxEngine|docker daemon|Docker is not available/i.test(logs);

  async function createDeployment(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setError(""); setNotice("");
    if (!selectedRepo) { setError("Connect or select a repository before creating a deployment."); return; }
    if (hostingType === "dynamic" && !frontendDir.trim()) { setError("Enter the frontend directory. Use . if the frontend is at the repository root."); return; }
    if (hostingType !== "static" && !backendDir.trim()) { setError("Enter the backend directory. Use . if the backend is at the repository root."); return; }
    if (hostingType !== "static" && !backendStart.trim()) { setError("Enter the backend start command, for example npm start."); return; }
    setCreating(true);
    try {
      const payload = {
        repository_id: selectedRepo,
        deployment_name: deploymentName.trim() || repositories.find(r => r.id === selectedRepo)?.name || "Angel application",
        branch: branch.trim() || "main",
        frontend_dir: hostingType === "backend" ? "" : frontendDir.trim() || (hostingType === "static" ? "." : ""),
        frontend_build: hostingType === "backend" ? "" : frontendBuild.trim(),
        frontend_output: hostingType === "backend" ? "" : frontendOutput.trim(),
        backend_dir: hostingType !== "static" ? backendDir.trim() : "",
        backend_start: hostingType !== "static" ? backendStart.trim() : "",
        output_directory: hostingType === "static" ? frontendOutput.trim() : "",
        database_id: databaseId || "",
        public: isPublic,
        ...(hostingType === "backend" ? { hosting_type: "backend" } : {})
      };
      const created = await api<Deployment>("/api/deployments", { method: "POST", body: JSON.stringify(payload) });
      setDeployments(current => [created, ...current.filter(item => item.id !== created.id)]);
      openDeployment(created.id);
      setNotice(`Deployment ${created.deployment_name} has been queued. Open its logs to follow the build.`);
      setDeploymentName("");
    } catch (e) { setError(e instanceof Error ? e.message : "Could not create deployment."); }
    finally { setCreating(false); }
  }

  function openDeployment(id: string) {
    if (id === activeDeployment) return;
    setLogs(""); setEnvNames([]); setEnvKey(""); setEnvValue("");
    setActiveDeployment(id);
  }

  async function showLogs(deployment: Deployment) {
    openDeployment(deployment.id);
    setActiveDeployment(deployment.id); setLogsLoading(true); setError("");
    try {
      const result = await api<LogResult>(`/api/deployments/${encodeURIComponent(deployment.id)}/logs`);
      setLogs(result.logs || "No build output has been recorded yet.");
      setDeployments(current => current.map(item => item.id === deployment.id ? { ...item, status: result.status } : item));
    } catch (e) { setError(e instanceof Error ? e.message : "Unable to retrieve deployment logs."); }
    finally { setLogsLoading(false); }
  }

  async function redeploy(deployment: Deployment) {
    setError(""); setNotice("");
    try {
      const result = await api<Deployment>(`/api/deployments/${encodeURIComponent(deployment.id)}/redeploy`, { method: "POST", body: JSON.stringify({}) });
      setDeployments(current => current.map(item => item.id === deployment.id ? { ...item, ...result } : item));
      setNotice(`${deployment.deployment_name} has been queued for redeployment.`);
      await showLogs({ ...deployment, ...result });
    } catch (e) { setError(e instanceof Error ? e.message : "Redeployment failed."); }
  }

  async function removeDeployment(deployment: Deployment) {
    if (!window.confirm(`Delete deployment ${deployment.deployment_name}? This also removes its deployment configuration.`)) return;
    try {
      await api(`/api/deployments/${encodeURIComponent(deployment.id)}`, { method: "DELETE" });
      setDeployments(current => current.filter(item => item.id !== deployment.id));
      if (activeDeployment === deployment.id) { setActiveDeployment(""); setLogs(""); }
      setNotice(`${deployment.deployment_name} was deleted.`); setError("");
    } catch (e) { setError(e instanceof Error ? e.message : "Could not delete deployment."); }
  }

  async function loadEnv(deploymentId: string) {
    openDeployment(deploymentId); setError("");
    try { const result = await api<EnvResult>(`/api/deployments/${encodeURIComponent(deploymentId)}/env`); setEnvNames(result.variables || []); }
    catch (e) { setError(e instanceof Error ? e.message : "Could not load environment variable names."); }
  }

  async function saveEnv(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (!activeDeployment) return;
    setEnvSaving(true); setError(""); setNotice("");
    try {
      await api(`/api/deployments/${encodeURIComponent(activeDeployment)}/env`, { method: "PUT", body: JSON.stringify({ name: envKey.trim(), value: envValue }) });
      setEnvNames(current => current.includes(envKey.trim()) ? current : [...current, envKey.trim()]);
      setEnvKey(""); setEnvValue(""); setNotice("Environment variable saved securely. Restart/redeploy the application if required.");
    } catch (e) { setError(e instanceof Error ? e.message : "Could not save environment variable."); }
    finally { setEnvSaving(false); }
  }

  return (
    <main className="page-wrap hosting-page">
      <div className="page-heading">
        <div><div className="eyebrow">APPLICATION DELIVERY</div><h1>Deployments</h1><p>Build, publish and monitor applications connected to your repositories.</p></div>
        <div className="hosting-heading-actions"><Link href="/repositories" className="pill"><GitBranch size={15} /> Repositories</Link><button className="cta" onClick={() => void loadAll()} type="button"><RefreshCw size={15} /> Refresh</button></div>
      </div>

      {error && <div className="hosting-alert error" role="alert"><AlertCircle size={16} /> {error}</div>}
      {notice && <div className="hosting-alert success" role="status"><CheckCircle2 size={16} /> {notice}</div>}

      <section className="hosting-panel hosting-create-panel">
        <div className="hosting-panel-heading"><div><span className="hosting-icon"><Plus size={18} /></span><div><h2>Create a deployment</h2><p>Select a repository and define how Angel should build and run it.</p></div></div></div>
        <details className="hosting-config-box" open={dockerDown}>
          <summary><b>{dockerDown ? "Docker is not running. Follow these steps, then redeploy." : "Deployment help: build failing because of Docker?"}</b></summary>
          <p className="hosting-hint">Backend apps and projects that need a build use Docker on the Angel server. Ready-made static sites do not. If you don’t manage the server, send these steps to your Angel administrator.</p>
          <ol className="hosting-hint">
            <li>Open <b>Docker Desktop</b> on the server and wait until it says <b>Engine running</b>.</li>
            <li>In a new PowerShell window, run <code>docker version</code>. You should see both a <b>Client</b> and a <b>Server</b> section.</li>
            <li>If <b>Server</b> is missing, run <code>wsl --update</code>, restart Docker Desktop and check that it is using <b>Linux containers</b>.</li>
            <li>Come back to this page and select the redeploy button (circular arrows) next to your deployment.</li>
          </ol>
        </details>
        {repositories.length === 0 ? <div className="hosting-empty compact"><GitBranch size={25} /><b>No repository connected</b><span>Connect a public Git repository before creating a deployment.</span><Link href="/repositories" className="cta"><Plus size={15} /> Add repository</Link></div> : (
          <form className="hosting-form hosting-deploy-form" onSubmit={createDeployment}>
            <div className="hosting-form-grid">
              <label>Source repository<select value={selectedRepo} onChange={e => { setSelectedRepo(e.target.value); setDeploymentName(""); }} required><option value="">Select a repository</option>{repositories.map(repo => <option value={repo.id} key={repo.id}>{repo.name}</option>)}</select></label>
              <label>Deployment name<input value={deploymentName} onChange={e => setDeploymentName(e.target.value)} placeholder="my-application" maxLength={120} /></label>
              <label>Branch to deploy<div className="hosting-input-icon"><GitBranch size={15} /><input value={branch} onChange={e => setBranch(e.target.value)} placeholder="main" required /></div></label>
            </div>
            <div className="hosting-type-tabs" role="group" aria-label="Hosting type">
              <button type="button" className={hostingType === "static" ? "selected" : ""} onClick={() => setHostingType("static")}><Layers3 size={17} /><span><b>Static hosting</b><small>HTML, CSS, JavaScript, React, static Next.js</small></span></button>
              <button type="button" className={hostingType === "dynamic" ? "selected" : ""} onClick={() => setHostingType("dynamic")}><Server size={17} /><span><b>Dynamic hosting</b><small>Node.js, Express, Python and FastAPI</small></span></button>
              <button type="button" className={hostingType === "backend" ? "selected" : ""} onClick={() => setHostingType("backend")}><Terminal size={17} /><span><b>Backend only</b><small>APIs and services without a frontend</small></span></button>
            </div>
            {hostingType === "static" ? <div className="hosting-config-box">
              <h3><FileCode2 size={16} /> Static build configuration</h3>
              <div className="hosting-form-grid">
                <label>Project directory<input value={frontendDir} onChange={e => setFrontendDir(e.target.value)} placeholder="." /></label>
                <label>Build output directory<input value={frontendOutput} onChange={e => setFrontendOutput(e.target.value)} placeholder="dist, build or out" /></label>
              </div>
              <label>Build command (optional)<input value={frontendBuild} onChange={e => setFrontendBuild(e.target.value)} placeholder="npm run build" /></label>
              <p className="hosting-hint">Angel installs dependencies automatically when a package manifest is present. Leave the build command empty to use the package build script automatically. Common output folders: Vite <code>dist</code>, Create React App <code>build</code>, Next.js static export <code>out</code>. Plain HTML sites can use <code>.</code> as the project and output directory.</p>
            </div> : hostingType === "backend" ? <div className="hosting-config-box">
              <h3><Server size={16} /> Backend configuration</h3>
              <p className="hosting-hint">Angel builds and starts only your backend files. No frontend is installed or built.</p>
              <div className="hosting-form-grid">
                <label>Backend project directory<input value={backendDir} onChange={e => setBackendDir(e.target.value)} placeholder="backend, api or . for repository root" required /></label>
                <label>Backend start command<input value={backendStart} onChange={e => setBackendStart(e.target.value)} placeholder="npm start / python app.py" required /></label>
              </div>
              <p className="hosting-hint">The folder path is relative to the repository root. The backend must listen on 0.0.0.0 and use the PORT environment variable (8000 inside the container). Python projects should include requirements.txt.</p>
            </div> : <div className="hosting-config-box">
              <h3><Layers3 size={16} /> Full-stack deployment configuration</h3>
              <p className="hosting-hint">Angel deploys the frontend and backend together. It installs frontend dependencies and builds the website while it builds and starts the backend service. Your frontend is served at the project URL; requests to /api/* are routed to the running backend.</p>
              <div className="hosting-form-grid">
                <label>Frontend project directory<input value={frontendDir} onChange={e => setFrontendDir(e.target.value)} placeholder="frontend (or . for repository root)" required /></label>
                <label>Frontend output directory<input value={frontendOutput} onChange={e => setFrontendOutput(e.target.value)} placeholder="dist, build or out" required /></label>
                <label>Frontend build command<input value={frontendBuild} onChange={e => setFrontendBuild(e.target.value)} placeholder="npm run build (automatic default)" /></label>
                <label>Backend project directory<input value={backendDir} onChange={e => setBackendDir(e.target.value)} placeholder="backend or api" required /></label>
                <label>Backend start command<input value={backendStart} onChange={e => setBackendStart(e.target.value)} placeholder="npm start / python app.py" required /></label>
              </div>
              <p className="hosting-hint">All folder paths are relative to the repository root. Frontend dependencies are installed automatically (npm install when no lockfile-specific package manager is detected), then the build command runs. The backend start command is used as the container's runtime command after its dependencies and image are built. The backend must listen on 0.0.0.0 and use the PORT environment variable (8000 inside the container). Python projects should include requirements.txt.</p>
            </div>}
            <div className="hosting-form-grid hosting-extra-options">
              <label>Attach hosted SQLite database <select value={databaseId} onChange={e => setDatabaseId(e.target.value)}><option value="">No database</option>{databases.map(database => <option key={database.id} value={database.id}>{database.name} ({database.status || "ready"})</option>)}</select></label>
              <label className="hosting-checkbox"><input type="checkbox" checked={isPublic} onChange={e => setIsPublic(e.target.checked)} /> Make this project publicly discoverable</label>
            </div>
            <div className="hosting-form-footer"><span className="hosting-hint">You can manage environment variables after the deployment is created.</span><button className="cta" type="submit" disabled={creating}>{creating ? <><RefreshCw size={15} className="spin" /> Starting…</> : <><Rocket size={15} /> Deploy project</>}</button></div>
          </form>
        )}
      </section>

      <section className="hosting-panel hosting-deployment-list">
        <div className="hosting-panel-heading hosting-list-heading"><div><span className="hosting-icon"><Activity size={18} /></span><div><h2>Recent deployments <span className="hosting-count">{deployments.length}</span></h2><p>Current status of your hosted projects.</p></div></div></div>
        {loading ? <div className="hosting-empty">Loading deployments…</div> : deployments.length === 0 ? <div className="hosting-empty"><Rocket size={27} /><b>No deployments yet</b><span>Choose a repository above to publish your first project.</span></div> : <div className="hosting-deployment-items">{deployments.map(deployment => <article className={`hosting-deployment ${activeDeployment === deployment.id ? "active" : ""}`} key={deployment.id}>
          <div className="hosting-deployment-mark">{deployment.hosting_type === "dynamic" || deployment.hosting_type === "backend" ? <Server size={19} /> : <Layers3 size={19} />}</div>
          <div className="hosting-deployment-main"><div className="hosting-deployment-title"><b>{deployment.deployment_name}</b><span className={`hosting-status ${statusClass(deployment.status)}`}>{deployment.status || "unknown"}</span></div><div className="hosting-deployment-meta"><span>{deployment.hosting_type || "static"} hosting</span>{deployment.framework && <><i>·</i><span>{deployment.framework}</span></>}<i>·</i><span>{deployment.output_directory || deployment.runtime_command || "Repository deployment"}</span></div>{deployment.deployment_url && <a className="hosting-live-url" href={deployment.deployment_url} target="_blank" rel="noreferrer"><ExternalLink size={13} /> {deployment.deployment_url}</a>}</div>
          <div className="hosting-deployment-actions"><button type="button" onClick={() => void showLogs(deployment)} title="View build logs"><Terminal size={16} /> Logs</button><button type="button" onClick={() => void loadEnv(deployment.id)} title="Manage environment variables">Env</button><button type="button" onClick={() => void redeploy(deployment)} title="Redeploy"><RefreshCw size={15} /></button><button type="button" onClick={() => void removeDeployment(deployment)} title="Delete deployment"><Trash2 size={15} /></button></div>
        </article>)}</div>}
      </section>

      {activeDeployment && <section className="hosting-panel hosting-detail-panel">
        <div className="hosting-panel-heading hosting-list-heading"><div><span className="hosting-icon"><Terminal size={18} /></span><div><h2>{selectedDeployment?.deployment_name || "Deployment details"}</h2><p>Build output and runtime configuration.</p></div></div><button className="hosting-icon-button" type="button" onClick={() => { setActiveDeployment(""); setLogs(""); }} aria-label="Close deployment details"><XCircle size={17} /></button></div>
        <div className="hosting-detail-tabs"><button type="button" className="selected" onClick={() => selectedDeployment && void showLogs(selectedDeployment)}><Terminal size={14} /> Build logs</button><button type="button" onClick={() => void loadEnv(activeDeployment)}>Environment variables</button></div>
        {logsLoading ? <div className="hosting-empty compact">Loading build logs…</div> : <pre className="hosting-log-view">{logs || "Select Logs on a deployment to retrieve its latest build output."}</pre>}
        <form className="hosting-env-form" onSubmit={saveEnv}>
          <h3>Environment variables</h3><p>Values are encrypted by the Angel API. Existing values are never returned to the browser.</p>
          <div className="hosting-env-fields"><label>Variable name<input value={envKey} onChange={e => setEnvKey(e.target.value)} placeholder="NODE_ENV" pattern="[A-Za-z_][A-Za-z0-9_]*" required /></label><label>Value<input type="password" value={envValue} onChange={e => setEnvValue(e.target.value)} placeholder="Enter a value" required autoComplete="new-password" /></label><button className="cta" type="submit" disabled={envSaving}>{envSaving ? "Saving…" : "Save variable"}</button></div>
          <div className="hosting-env-list">{envNames.length ? envNames.map(variable => <span key={variable}>{variable} <CheckCircle2 size={12} /></span>) : <small>No environment variable names loaded. Select Env again to refresh.</small>}</div>
        </form>
      </section>}
      <div className="hosting-footnote"><Clock3 size={14} /> Build and deployment status updates are provided by the Angel deployment worker. Refresh to retrieve the latest state.</div>
    </main>
  );
}