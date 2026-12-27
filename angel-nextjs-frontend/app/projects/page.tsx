"use client";
import { useEffect, useState } from "react";
import { api } from "@/lib/api";

type Project = { name: string; url: string };

export default function Projects() {
  const [items, setItems] = useState<Project[]>([]);
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");
  const [query, setQuery] = useState("");
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    setStatus("loading");
    api<Project[]>("/api/public/projects")
      .then((data) => { setItems(data); setStatus("ready"); })
      .catch(() => setStatus("error"));
  }, [attempt]);

  const q = query.trim().toLowerCase();
  const shown = items.filter((p) => `${p.name} ${p.url}`.toLowerCase().includes(q));

  return (
    <div className="page-wrap projects">
      <style>{css}</style>

      <header className="hero">
        <h1>Projects on Angel</h1>
        <p>
          Explore public sites and apps hosted on Angel. Open any project to see it
          running live.
        </p>
      </header>

      <section aria-labelledby="directory-title">
        <div className="toolbar">
          <h2 id="directory-title">
            Public directory
            {status === "ready" && (
              <span className="count">
                {items.length} {items.length === 1 ? "project" : "projects"}
              </span>
            )}
          </h2>
          {items.length > 0 && (
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search by name or address"
              aria-label="Search projects"
            />
          )}
        </div>

        {status === "loading" && <p className="notice" role="status">Loading projects…</p>}

        {status === "error" && (
          <div className="notice" role="alert">
            <p>We couldn’t load the projects. Check your connection and try again.</p>
            <button type="button" onClick={() => setAttempt((n) => n + 1)}>Try again</button>
          </div>
        )}

        {status === "ready" && !items.length && (
          <div className="notice">
            <p><strong>No public projects yet.</strong></p>
            <p>Projects will appear here once they are deployed and made public.</p>
          </div>
        )}

        {status === "ready" && items.length > 0 && !shown.length && (
          <p className="notice">No projects match “{query}”. Try a different search.</p>
        )}

        <ul className="list">
          {shown.map((p) => (
            <li key={p.url}>
              <span className="avatar" aria-hidden="true">{p.name.charAt(0).toUpperCase()}</span>
              <div className="info">
                <b>{p.name}</b>
                <a href={p.url} target="_blank" rel="noreferrer">{p.url}</a>
              </div>
              <a className="visit" href={p.url} target="_blank" rel="noreferrer"
                 aria-label={`Visit ${p.name}`}>
                Visit site
              </a>
            </li>
          ))}
        </ul>
      </section>

      <section className="about" aria-labelledby="about-title">
        <h2 id="about-title">What you can host</h2>
        <div className="columns">
          <div>
            <h3>Static sites</h3>
            <p>Portfolios, landing pages and documentation built from HTML, CSS and JavaScript.</p>
          </div>
          <div>
            <h3>Dynamic pages</h3>
            <p>Apps that respond to visitors, with content generated as it is requested.</p>
          </div>
          <div>
            <h3>Repository deployments</h3>
            <p>Bring your code in from a repository and deploy it as a project.</p>
          </div>
        </div>
      </section>
    </div>
  );
}

const css = `
.projects { --accent: #4f46e5; --line: color-mix(in srgb, currentColor 14%, transparent);
  max-width: 60rem; margin: 0 auto; padding: 2rem 1.25rem 4rem; line-height: 1.6; }
.projects .hero { padding: clamp(2rem, 6vw, 3.5rem); border-radius: 1.25rem; color: #fff;
  background: #25215e; margin-bottom: 3rem; }
.projects .hero h1 { margin: 0 0 .75rem; font-size: clamp(2rem, 6vw, 3.25rem);
  line-height: 1.1; letter-spacing: -.02em; color: inherit; }
.projects .hero p { margin: 0; max-width: 34rem; font-size: 1.1rem; opacity: .85; }
.projects .toolbar { display: flex; flex-wrap: wrap; gap: 1rem; align-items: center;
  justify-content: space-between; margin-bottom: 1rem; }
.projects h2 { margin: 0; font-size: 1.35rem; }
.projects .count { margin-left: .75rem; font-size: .9rem; font-weight: 400; opacity: .65; }
.projects input { flex: 0 1 18rem; min-width: 0; padding: .65rem .9rem; font: inherit;
  color: inherit; background: transparent; border: 1px solid var(--line); border-radius: .6rem; }
.projects .list { list-style: none; padding: 0; margin: 0; }
.projects .list li { display: flex; align-items: center; gap: 1rem; padding: 1.1rem .25rem;
  border-bottom: 1px solid var(--line); }
.projects .avatar { flex: none; display: grid; place-items: center; width: 2.75rem; height: 2.75rem;
  border-radius: .7rem; font-weight: 700; color: #fff; background: var(--accent); }
.projects .info { flex: 1; min-width: 0; display: flex; flex-direction: column; }
.projects .info a { font-size: .9rem; opacity: .7; color: inherit; overflow-wrap: anywhere; }
.projects .visit, .projects button { flex: none; padding: .5rem 1rem; border-radius: .6rem;
  border: 1px solid var(--line); background: transparent; color: inherit; font: inherit;
  font-size: .9rem; font-weight: 600; text-decoration: none; cursor: pointer; }
.projects .visit:hover, .projects button:hover { background: var(--accent); color: #fff; }
.projects a:focus-visible, .projects button:focus-visible, .projects input:focus-visible {
  outline: 3px solid var(--accent); outline-offset: 2px; }
.projects .notice { padding: 2.5rem 1.5rem; text-align: center; border: 1px dashed var(--line);
  border-radius: .9rem; }
.projects .about { margin-top: 4rem; }
.projects .columns { display: grid; gap: 1.5rem; margin-top: 1.25rem;
  grid-template-columns: repeat(auto-fit, minmax(14rem, 1fr)); }
.projects .columns > div { border-top: 3px solid var(--accent); padding-top: .9rem; }
.projects h3 { margin: 0 0 .35rem; font-size: 1.05rem; }
.projects .columns p { margin: 0; opacity: .75; }
@media (max-width: 30rem) { .projects .visit { display: none; } }
`;