"use client";

import { FormEvent, useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { api } from "@/lib/api";
import { SiBitbucket, SiGithub, SiGitlab } from "react-icons/si";
import { GitBranch, Link2, Plus, RefreshCw, Trash2, ExternalLink, Rocket, Search, CircleHelp } from "lucide-react";

type Repository = {
  id: string;
  name: string;
  clone_url: string | null;
  default_branch: string;
  provider?: string;
  owner?: string;
};

function providerFor(url: string | null) {
  if (!url) return "Repository";
  try {
    const host = new URL(url).hostname.toLowerCase();
    if (host.includes("github")) return "GitHub";
    if (host.includes("gitlab")) return "GitLab";
    if (host.includes("bitbucket")) return "Bitbucket";
  } catch { /* show generic provider */ }
  return "Git repository";
}

function ProviderIcon({ provider }: { provider: string }) {
  if (provider === "GitLab") return <SiGitlab size={19} />;
  if (provider === "GitHub") return <SiGithub size={19} />;
  if (provider === "Bitbucket") return <SiBitbucket size={19} />;
  return <GitBranch size={19} />;
}

export default function RepositoriesPage() {
  const [repositories, setRepositories] = useState<Repository[]>([]);
  const [name, setName] = useState("");
  const [cloneUrl, setCloneUrl] = useState("");
  const [branch, setBranch] = useState("main");
  const [filter, setFilter] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const loadRepositories = useCallback(async () => {
    setLoading(true);
    try {
      setRepositories(await api<Repository[]>("/api/repositories"));
      setError("");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unable to load repositories.");
    } finally { setLoading(false); }
  }, []);

  useEffect(() => { void loadRepositories(); }, [loadRepositories]);

  const filtered = useMemo(() => repositories.filter(repo =>
    `${repo.name} ${repo.clone_url || ""} ${repo.default_branch}`.toLowerCase().includes(filter.toLowerCase())
  ), [repositories, filter]);

  async function addRepository(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(""); setNotice("");
    if (!/^https:\/\//i.test(cloneUrl.trim())) {
      setError("Enter the HTTPS clone URL of a public GitHub, GitLab or Bitbucket repository.");
      return;
    }
    setSaving(true);
    try {
      const created = await api<Repository>("/api/repositories", {
        method: "POST",
        body: JSON.stringify({ name: name.trim(), clone_url: cloneUrl.trim(), default_branch: branch.trim() || "main" })
      });
      setRepositories(current => [created, ...current]);
      setName(""); setCloneUrl(""); setBranch("main");
      setNotice(`${created.name} has been added. You can now create a deployment from it.`);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not add repository.");
    } finally { setSaving(false); }
  }

  async function removeRepository(repo: Repository) {
    if (!window.confirm(`Remove ${repo.name} from Angel Hosting?`)) return;
    setError(""); setNotice("");
    try {
      await api(`/api/repositories/${encodeURIComponent(repo.id)}`, { method: "DELETE" });
      setRepositories(current => current.filter(item => item.id !== repo.id));
      setNotice(`${repo.name} was removed.`);
    } catch (e) { setError(e instanceof Error ? e.message : "Could not remove repository."); }
  }

  return (
    <main className="page-wrap hosting-page">
      <div className="page-heading">
        <div>
          <div className="eyebrow">SOURCE CONTROL</div>
          <h1>Repositories</h1>
          <p>Connect a source repository, choose its branch and use it as the source for an Angel deployment.</p>
        </div>
        <Link className="cta" href="/deployments"><Rocket size={16} /> View deployments</Link>
      </div>

      <section className="hosting-provider-row" aria-label="Supported providers">
        <div><SiGithub size={21} /><span><b>GitHub</b><small>Public HTTPS repositories</small></span></div>
        <div><SiGitlab size={21} /><span><b>GitLab</b><small>Public HTTPS repositories</small></span></div>
        <div><SiBitbucket size={21} /><span><b>Bitbucket</b><small>Public HTTPS repositories</small></span></div>
      </section>

      {error && <div className="hosting-alert error" role="alert">{error}</div>}
      {notice && <div className="hosting-alert success" role="status">{notice}</div>}

      <div className="hosting-two-column">
        <section className="hosting-panel">
          <div className="hosting-panel-heading"><div><span className="hosting-icon"><Plus size={18} /></span><div><h2>Add a repository</h2><p>Enter the HTTPS clone URL and the branch to deploy.</p></div></div></div>
          <form className="hosting-form" onSubmit={addRepository}>
            <label>Repository name<input value={name} onChange={e => setName(e.target.value)} placeholder="my-web-application" maxLength={120} required /></label>
            <label>HTTPS clone URL<input type="url" value={cloneUrl} onChange={e => setCloneUrl(e.target.value)} placeholder="https://github.com/owner/project.git" required /></label>
            <label>Default branch<div className="hosting-input-icon"><GitBranch size={16} /><input value={branch} onChange={e => setBranch(e.target.value)} placeholder="main" required /></div></label>
            <div className="hosting-hint"><CircleHelp size={15} /> Use the repository's HTTPS clone URL. The branch must exist and be accessible without interactive authentication.</div>
            <button className="cta hosting-submit" type="submit" disabled={saving}>{saving ? <><RefreshCw size={16} className="spin" /> Adding…</> : <><Plus size={16} /> Add repository</>}</button>
          </form>
        </section>

        <section className="hosting-panel hosting-guide">
          <div className="hosting-panel-heading"><div><span className="hosting-icon"><Link2 size={18} /></span><div><h2>Connect your source</h2><p>How to find your repository URL.</p></div></div></div>
          <ol className="hosting-steps">
            <li><b>Open your Git provider</b><span>Choose the GitHub, GitLab or Bitbucket project you want to host.</span></li>
            <li><b>Copy the HTTPS clone URL</b><span>Use the provider's Clone or Code menu and select HTTPS.</span></li>
            <li><b>Choose the branch</b><span>Enter the branch Angel should clone, for example <code>main</code> or <code>production</code>.</span></li>
            <li><b>Create a deployment</b><span>Open Deployments, select this repository and configure the build and runtime.</span></li>
          </ol>
          <p className="hosting-warning">Private repository OAuth and SSH-key connections are not available in this version. Do not paste access tokens or passwords into the URL.</p>
        </section>
      </div>

      <section className="hosting-panel hosting-repo-list">
        <div className="hosting-panel-heading hosting-list-heading">
          <div><span className="hosting-icon"><GitBranch size={18} /></span><div><h2>Connected repositories <span className="hosting-count">{repositories.length}</span></h2><p>Repositories available to your account.</p></div></div>
          <button className="hosting-icon-button" type="button" onClick={() => void loadRepositories()} aria-label="Refresh repositories"><RefreshCw size={16} /></button>
        </div>
        <div className="hosting-search"><Search size={16} /><input value={filter} onChange={e => setFilter(e.target.value)} placeholder="Search repositories" aria-label="Search repositories" /></div>
        {loading ? <div className="hosting-empty">Loading repositories…</div> : filtered.length === 0 ? (
          <div className="hosting-empty"><GitBranch size={27} /><b>{repositories.length ? "No matching repositories" : "No repositories connected yet"}</b><span>{repositories.length ? "Try another search term." : "Add a repository above to start deploying your code."}</span></div>
        ) : <div className="hosting-repository-items">{filtered.map(repo => {
          const provider = providerFor(repo.clone_url);
          return <article className="hosting-repository" key={repo.id}>
            <div className="hosting-repo-provider"><ProviderIcon provider={provider} /></div>
            <div className="hosting-repo-main"><b>{repo.name}</b><span>{repo.clone_url || "No clone URL supplied"}</span><small><GitBranch size={12} /> {repo.default_branch || "main"} <i>·</i> {provider}</small></div>
            <div className="hosting-repo-actions">
              {repo.clone_url && <a href={repo.clone_url.replace(/\.git$/, "")} target="_blank" rel="noreferrer" aria-label={`Open ${repo.name}`}><ExternalLink size={16} /></a>}
              <Link href={`/deployments?repository=${encodeURIComponent(repo.id)}`} className="hosting-deploy-link"><Rocket size={14} /> Deploy</Link>
              <button type="button" onClick={() => void removeRepository(repo)} aria-label={`Remove ${repo.name}`} title="Remove repository"><Trash2 size={16} /></button>
            </div>
          </article>;
        })}</div>}
      </section>
    </main>
  );
}