"use client";

import { useState } from "react";
import type { FormEvent } from "react";
import Link from "next/link";
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Code2,
  FileArchive,
  Github,
  GitBranch,
  Info,
  LoaderCircle,
  UploadCloud,
  Zap,
} from "lucide-react";
import { angel } from "@/lib/api";

const MAX_ZIP = 500 * 1024 * 1024;

type Feedback = {
  type: "success" | "error";
  message: string;
};

export default function NewDeployment() {
  const [source, setSource] = useState<"git" | "zip">("git");
  const [file, setFile] = useState<File | null>(null);
  const [name, setName] = useState("");
  const [repo, setRepo] = useState("");
  const [method, setMethod] = useState("dynamic");
  const [branch, setBranch] = useState("main");
  const [framework, setFramework] = useState("auto");
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<Feedback | null>(null);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setFeedback(null);

    try {
      if (source === "zip") {
        if (!file) throw new Error("Choose a ZIP file before continuing.");
        if (!file.name.toLowerCase().endsWith(".zip")) {
          throw new Error("The selected file must be a .zip archive.");
        }
        if (file.size >= MAX_ZIP) {
          throw new Error("Your ZIP file must be smaller than 500 MB.");
        }

        const form = new FormData();
        form.append("name", name);
        form.append("framework", framework === "auto" ? "" : framework);
        form.append("file", file);

        const result = await angel.deployZip(form);
        const detected = result.technologies?.length
          ? ` Detected technologies: ${result.technologies.join(", ")}.`
          : "";

        setFeedback({
          type: "success",
          message: `“${name}” was saved with status “${result.status}”.${detected} It will be available after the build worker processes the deployment.`,
        });
        return;
      }

      const repository = await angel.addRepository({
        name,
        clone_url: repo,
        default_branch: branch,
      });

      const deployment = await angel.deploy({
        repository_id: repository.id,
        deployment_name: name,
        hosting_type: method,
        framework: framework === "auto" ? null : framework,
      });

      setFeedback({
        type: "success",
        message: `“${deployment.deployment_name || name}” was saved with status “${deployment.status}”. The request is queued; the isolated build worker still needs to build and publish the project before it is live.`,
      });
    } catch (error) {
      setFeedback({
        type: "error",
        message:
          error instanceof Error
            ? error.message.includes("Cannot POST")
              ? "The API server doesn't have this upload route yet. Register it in server.js and restart the API."
              : error.message
            : "We couldn't create the deployment. Please try again.",
      });
    } finally {
      setBusy(false);
    }
  }

  function chooseSource(nextSource: "git" | "zip") {
    setSource(nextSource);
    setFeedback(null);
    setFile(null);
    if (nextSource === "zip") setMethod("dynamic");
  }

  return (
    <div className="w-full page-wrap" style={{ maxWidth: "1040px", margin: "0 auto", padding: "clamp(1.25rem, 3vw, 2.5rem)" }}>
      <header className="topbar">
        <nav className="crumb" aria-label="Breadcrumb">
          <span>Workspace</span>
          <span aria-hidden="true">/</span>
          <Link href="/deployments">Deployments</Link>
          <span aria-hidden="true">/</span>
          <span aria-current="page">New deployment</span>
        </nav>
      </header>

      <main className="form-layout" style={{ display: "flex", flexDirection: "column", gap: "1.5rem", maxWidth: "860px", margin: "0 auto" }}>
        <div className="page-heading compact" style={{ padding: "1.5rem 0 0.25rem" }}>
          <div>
            <div className="eyebrow muted" style={{ letterSpacing: "0.12em", fontWeight: 700, marginBottom: "0.65rem" }}>LET&apos;S GET YOU LIVE</div>
            <h1 style={{ margin: 0, fontSize: "clamp(2rem, 4vw, 2.65rem)", lineHeight: 1.1, letterSpacing: "-0.04em" }}>New deployment</h1>
            <p style={{ maxWidth: "650px", lineHeight: 1.7, margin: "0.85rem 0 0", opacity: 0.78 }}>
              Bring your project online by connecting a Git repository or
              uploading a ZIP archive.
            </p>
          </div>
        </div>

        <form className="form-card" onSubmit={submit} style={{ display: "flex", flexDirection: "column", gap: "1.75rem", padding: "clamp(1.15rem, 3vw, 2rem)", borderRadius: "20px", width: "100%", boxSizing: "border-box" }}>
          <section aria-labelledby="project-details-heading" style={{ display: "flex", flexDirection: "column", gap: "0.85rem" }}>
            <div className="field-label" id="project-details-heading" style={{ fontSize: "0.95rem", fontWeight: 750, letterSpacing: "-0.01em", marginBottom: "0.15rem" }}>
              1. Project details
            </div>
            <label htmlFor="project-name">
              Project name
              <input
                id="project-name"
                required
                value={name ?? ""}
                onChange={(event) => setName(event.target.value)}
                placeholder="my-awesome-project"
                autoComplete="off"
                aria-describedby="project-name-help"
              />
            </label>
            <small className="field-help" id="project-name-help">
              Choose a clear name so you can identify this deployment in your
              workspace.
            </small>
          </section>

          <section aria-labelledby="source-heading" style={{ display: "flex", flexDirection: "column", gap: "0.85rem" }}>
            <div className="field-label" id="source-heading" style={{ fontSize: "0.95rem", fontWeight: 750, letterSpacing: "-0.01em", marginBottom: "0.15rem" }}>
              2. Choose a source
            </div>
            <p className="field-help">
              Select where Angel should get your project files.
            </p>
            <div className="method-grid" style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 230px), 1fr))", gap: "0.9rem", margin: "0.25rem 0" }}>
              <button
                type="button"
                aria-pressed={source === "git"}
                className={`method-card ${source === "git" ? "selected" : ""}`}
                style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", textAlign: "left", gap: "0.65rem", minHeight: "138px", padding: "1.15rem", borderRadius: "14px" }}
                onClick={() => chooseSource("git")}
              >
                <Github aria-hidden="true" size={21} />
                <b>Git repository</b>
                <small>
                  Connect a repository URL and choose the branch to deploy.
                </small>
              </button>
              <button
                type="button"
                aria-pressed={source === "zip"}
                className={`method-card ${source === "zip" ? "selected" : ""}`}
                style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", textAlign: "left", gap: "0.65rem", minHeight: "138px", padding: "1.15rem", borderRadius: "14px" }}
                onClick={() => chooseSource("zip")}
              >
                <FileArchive aria-hidden="true" size={21} />
                <b>ZIP upload</b>
                <small>
                  Upload a project archive. Maximum file size: 500 MB.
                </small>
              </button>
            </div>

            {source === "git" ? (
              <div key="git" className="form-fields" style={{ display: "grid", gridTemplateColumns: "1fr", gap: "0.85rem", marginTop: "0.35rem" }}>
                <label htmlFor="repository-url">
                  Git repository URL
                  <input
                    id="repository-url"
                    required
                    type="url"
                    value={repo ?? ""}
                    onChange={(event) => setRepo(event.target.value)}
                    placeholder="https://github.com/you/project"
                    autoComplete="url"
                    aria-describedby="repository-help"
                  />
                </label>
                <small className="field-help" id="repository-help">
                  Use the clone URL for the repository you want to publish.
                </small>
                <label htmlFor="repository-branch">
                  <span>
                    <GitBranch
                      size={15}
                      aria-hidden="true"
                      style={{ display: "inline", verticalAlign: "middle" }}
                    />{" "}
                    Branch
                  </span>
                  <input
                    id="repository-branch"
                    value={branch ?? ""}
                    onChange={(event) => setBranch(event.target.value)}
                    placeholder="main"
                    aria-describedby="branch-help"
                  />
                </label>
                <small className="field-help" id="branch-help">
                  The branch Angel should use as the deployment source.
                </small>
              </div>
            ) : (
              <div key="zip" className="form-fields" style={{ display: "grid", gridTemplateColumns: "1fr", gap: "0.85rem", marginTop: "0.35rem" }}>
                <label htmlFor="deployment-zip">
                  Project ZIP file
                  <input
                    id="deployment-zip"
                    required
                    type="file"
                    accept=".zip,application/zip"
                    onChange={(event) =>
                      setFile(event.target.files?.[0] ?? null)
                    }
                    aria-describedby="zip-help"
                  />
                </label>
                <small className="field-help" id="zip-help">
                  {file
                    ? `${file.name} · ${(file.size / (1024 * 1024)).toFixed(1)} MB`
                    : "Choose a .zip archive smaller than 500 MB."}
                </small>
              </div>
            )}
          </section>

          <section aria-labelledby="hosting-heading" style={{ display: "flex", flexDirection: "column", gap: "0.85rem" }}>
            <div className="field-label" id="hosting-heading" style={{ fontSize: "0.95rem", fontWeight: 750, letterSpacing: "-0.01em", marginBottom: "0.15rem" }}>
              3. Select a hosting method
            </div>
            <p className="field-help">
              This determines how your project is expected to run.
            </p>
            <div className="method-grid" style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 230px), 1fr))", gap: "0.9rem", margin: "0.25rem 0" }}>
              <button
                type="button"
                aria-pressed={method === "dynamic"}
                className={`method-card ${method === "dynamic" ? "selected" : ""}`}
                style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", textAlign: "left", gap: "0.65rem", minHeight: "138px", padding: "1.15rem", borderRadius: "14px" }}
                onClick={() => setMethod("dynamic")}
              >
                <Zap aria-hidden="true" size={21} />
                <b>Dynamic hosting</b>
                <small>
                  For server-rendered apps, APIs, and projects that need
                  runtime features.
                </small>
              </button>
              <button
                type="button"
                aria-pressed={method === "github_pages"}
                disabled={source === "zip"}
                className={`method-card ${method === "github_pages" ? "selected" : ""}`}
                style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", textAlign: "left", gap: "0.65rem", minHeight: "138px", padding: "1.15rem", borderRadius: "14px" }}
                onClick={() => setMethod("github_pages")}
              >
                <Github aria-hidden="true" size={21} />
                <b>GitHub Pages</b>
                <small>
                  For static-compatible frontend builds published through
                  GitHub. Requires a Git source.
                </small>
              </button>
            </div>
            {source === "zip" && (
              <small className="field-help">
                GitHub Pages is unavailable for ZIP uploads. Dynamic hosting
                is selected for this source.
              </small>
            )}
          </section>

          <section aria-labelledby="framework-heading" style={{ display: "flex", flexDirection: "column", gap: "0.85rem" }}>
            <div className="field-label" id="framework-heading" style={{ fontSize: "0.95rem", fontWeight: 750, letterSpacing: "-0.01em", marginBottom: "0.15rem" }}>
              4. Framework
            </div>
            <label htmlFor="framework">
              <span>
                <Code2
                  size={15}
                  aria-hidden="true"
                  style={{ display: "inline", verticalAlign: "middle" }}
                />{" "}
                Project framework
              </span>
              <select
                id="framework"
                value={framework ?? "auto"}
                onChange={(event) => setFramework(event.target.value)}
                aria-describedby="framework-help"
              >
                <option value="auto">Auto-detect framework</option>
                <optgroup label="Node.js">
                  <option>Node.js</option>
                  <option>Express</option>
                  <option>NestJS</option>
                  <option>Fastify</option>
                  <option>Koa</option>
                  <option>Hono</option>
                  <option>AdonisJS</option>
                </optgroup>
                <optgroup label="Python">
                  <option>Python</option>
                  <option>FastAPI</option>
                  <option>Django</option>
                  <option>Flask</option>
                  <option>Streamlit</option>
                </optgroup>
                <optgroup label="Frontend and full-stack">
                  <option>Next.js</option>
                  <option>React</option>
                  <option>Vite</option>
                  <option>Vue</option>
                  <option>Nuxt</option>
                  <option>Angular</option>
                  <option>Svelte</option>
                  <option>SvelteKit</option>
                  <option>Remix</option>
                  <option>Astro</option>
                  <option>Gatsby</option>
                  <option>SolidJS</option>
                </optgroup>
                <optgroup label="PHP">
                  <option>PHP</option>
                  <option>Laravel</option>
                  <option>Symfony</option>
                  <option>WordPress</option>
                </optgroup>
                <optgroup label="Ruby, Go, Java, Rust, .NET">
                  <option>Ruby on Rails</option>
                  <option>Sinatra</option>
                  <option>Go</option>
                  <option>Gin</option>
                  <option>Java</option>
                  <option>Spring Boot</option>
                  <option>Rust</option>
                  <option>Actix Web</option>
                  <option>ASP.NET Core</option>
                </optgroup>
                <optgroup label="Other">
                  <option>Static HTML</option>
                  <option>Docker</option>
                  <option>Other</option>
                </optgroup>
              </select>
            </label>
            <small className="field-help" id="framework-help">
              Choose a framework manually, or let Angel attempt to detect it
              from your project files.
            </small>
          </section>

          <div className="info-note" role="note" style={{ display: "flex", alignItems: "flex-start", gap: "0.85rem", padding: "1rem 1.15rem", borderRadius: "14px", lineHeight: 1.65 }}>
            <Info size={18} aria-hidden="true" />
            <span>
              <strong>Before you deploy:</strong> make sure your source contains
              the project files and configuration needed to build successfully.
              Creating a deployment saves or queues it; it does not confirm that
              the build has completed.
            </span>
          </div>

          <button
            className="btn btn-primary submit-btn"
            style={{ display: "inline-flex", alignItems: "center", justifyContent: "center", gap: "0.6rem", minHeight: "50px", padding: "0.85rem 1.25rem", borderRadius: "12px", width: "100%", marginTop: "0.15rem" }}
            type="submit"
            disabled={busy}
          >
            {busy ? (
              <>
                <LoaderCircle className="spin" size={17} aria-hidden="true" />
                {source === "zip" ? "Uploading project…" : "Creating deployment…"}
              </>
            ) : (
              <>
                Create deployment
                <ArrowRight size={17} aria-hidden="true" />
              </>
            )}
          </button>

          {feedback && (
            <div
              className={`form-message ${feedback.type}`}
              style={{ display: "flex", alignItems: "flex-start", gap: "0.7rem", padding: "1rem 1.1rem", borderRadius: "12px", lineHeight: 1.6 }}
              role={feedback.type === "error" ? "alert" : "status"}
              aria-live={feedback.type === "error" ? "assertive" : "polite"}
            >
              {feedback.type === "success" ? (
                <CheckCircle2 size={18} aria-hidden="true" />
              ) : (
                <AlertCircle size={18} aria-hidden="true" />
              )}
              <span>{feedback.message}</span>
            </div>
          )}
        </form>

        <p className="back-link" style={{ margin: "0.25rem 0 1rem" }}>
          <Link href="/deployments">
            <ArrowLeft size={14} aria-hidden="true" />
            Back to deployments
          </Link>
        </p>
      </main>
    </div>
  );
}