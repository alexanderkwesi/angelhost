"use client";
import { useEffect, useState } from "react";
import { api } from "@/lib/api";

// Folder, build and database settings shared by ZIP and repository deployments.
export function ProjectFields() {
  const [dbs, setDbs] = useState<any[]>([]);
  useEffect(() => { api<any[]>("/api/sqlite").then(setDbs).catch(() => {}); }, []);
  return <>
    <label>Frontend folder (static pages)<input name="frontend_dir" placeholder="frontend (use . for the root)" /></label>
    <label>Frontend build command<input name="frontend_build" placeholder="auto" /></label>
    <label>Frontend output folder<input name="frontend_output" placeholder="auto: dist, build or out" /></label>
    <label>Backend folder (dynamic pages: Node or Python)<input name="backend_dir" placeholder="optional (use . for the root)" /></label>
    <label>Backend start command<input name="backend_start" placeholder="auto; must listen on 0.0.0.0:8000" /></label>
    <label>SQLite database<select name="database_id"><option value="">None</option>{dbs.map(d => <option key={d.id} value={d.id}>{d.name}{d.owner ? ` (${d.owner})` : ""}</option>)}</select></label>
    <label><input name="public" type="checkbox" defaultChecked /> List in the public project directory</label>
  </>;
}
