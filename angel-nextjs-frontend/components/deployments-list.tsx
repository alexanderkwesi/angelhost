"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "@/lib/api";

type DeploymentDialog =
  | { kind: "variable"; id: string; name: string; value: string }
  | { kind: "delete"; id: string; name: string; value: string };

export function DeploymentsList() {
  const [items, setItems] = useState<any[]>([]);
  const [dbs, setDbs] = useState<any[]>([]);
  const [open, setOpen] = useState("");
  const [log, setLog] = useState("");
  const [note, setNote] = useState("");
  const [dialog, setDialog] = useState<DeploymentDialog | null>(null);
  const [busy, setBusy] = useState(false);
  const loading = useRef(false);

  const load = useCallback(async () => {
    if (loading.current) return;

    loading.current = true;
    try {
      const data = await api<any[]>("/api/deployments");
      setItems(Array.isArray(data) ? data : []);
    } catch (e: any) {
      setNote(e?.message || "Unable to load deployments.");
    } finally {
      loading.current = false;
    }
  }, []);

  useEffect(() => {
    let active = true;
    let timer: ReturnType<typeof setTimeout>;

    const refresh = async () => {
      if (!active) return;
      await load();
      if (active) timer = window.setTimeout(refresh, 5000);
    };

    timer = window.setTimeout(refresh, 0);

    api<any[]>("/api/sqlite")
      .then((data) => {
        if (active) setDbs(Array.isArray(data) ? data : []);
      })
      .catch(() => {
        if (active) setDbs([]);
      });

    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [load]);

  useEffect(() => {
    if (!open) return;

    let active = true;
    let timer: ReturnType<typeof setTimeout>;

    const get = async () => {
      try {
        const response = await api<any>(`/api/deployments/${open}/logs`);
        if (active) {
          setLog(typeof response?.logs === "string" ? response.logs : "");
        }
      } catch (e: any) {
        if (active) setLog(e?.message || "Unable to load deployment logs.");
      }

      if (active) timer = setTimeout(get, 3000);
    };

    setLog("");
    void get();

    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [open]);

  const act = async (path: string, init: RequestInit) => {
    try {
      const response = await api<any>(path, init);
      setNote(
        response?.connection_string
          ? `DATABASE_URL=${response.connection_string}`
          : "Action completed successfully."
      );
      await load();
    } catch (e: any) {
      setNote(e?.message || "The action could not be completed.");
    }
  };

  const submitDialog = async () => {
    if (!dialog || busy) return;

    setBusy(true);
    try {
      if (dialog.kind === "variable") {
        const name = (dialog.name ?? "").trim();

        if (!name) {
          setNote("Enter a variable name.");
          return;
        }

        await act(`/api/deployments/${dialog.id}/env`, {
          method: "PUT",
          body: JSON.stringify({
            name,
            value: dialog.value ?? "",
          }),
        });
      } else {
        await act(`/api/deployments/${dialog.id}`, { method: "DELETE" });
      }

      setDialog(null);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="table-card hosting-deployments-card">
      {note && (
        <div className="form-message" role="status">
          {note}
          <button
            type="button"
            aria-label="Dismiss message"
            onClick={() => setNote("")}
          >
            ×
          </button>
        </div>
      )}

      {!items.length && <p className="hosting-empty">No deployments yet.</p>}

      {items.map((d) => (
        <div className="hosting-deployment-row" key={d.id}>
          <div className="hosting-deployment-summary">
            <b>{d.deployment_name}</b>
            <span
              className={`hosting-status ${
                ["live", "success"].includes(d.status)
                  ? "ready"
                  : ["failed"].includes(d.status)
                    ? "failed"
                    : "working"
              }`}
            >
              {d.status}
            </span>
            {d.deployment_url && (
              <a href={d.deployment_url} target="_blank" rel="noreferrer">
                {d.deployment_url}
              </a>
            )}
            <small>
              Project ID: {d.id}
              {d.owner ? ` · ${d.owner}` : ""}
            </small>
          </div>

          <div className="hosting-deployment-actions">
            <button
              type="button"
              onClick={() => setOpen(open === d.id ? "" : d.id)}
            >
              {open === d.id ? "Hide logs" : "View logs"}
            </button>
            <button
              type="button"
              onClick={() =>
                act(`/api/deployments/${d.id}/redeploy`, { method: "POST" })
              }
            >
              Redeploy
            </button>
            <button
              type="button"
              onClick={() =>
                setDialog({ kind: "delete", id: d.id, name: "", value: "" })
              }
            >
              Delete
            </button>
            <button
              type="button"
              onClick={() =>
                setDialog({ kind: "variable", id: d.id, name: "", value: "" })
              }
            >
              Set variable
            </button>

            {d.hosting_type === "dynamic" && (
              <select
                aria-label="Connect database"
                defaultValue=""
                onChange={(e) =>
                  e.target.value &&
                  act(`/api/deployments/${d.id}/database`, {
                    method: "PUT",
                    body: JSON.stringify({ database_id: e.target.value }),
                  })
                }
              >
                <option value="">Connect database…</option>
                {dbs.map((database) => (
                  <option key={database.id} value={database.id}>
                    {database.name}
                  </option>
                ))}
              </select>
            )}
          </div>

          {open === d.id && (
            <pre className="hosting-log-view">
              {log || "Waiting for deployment logs…"}
            </pre>
          )}
        </div>
      ))}

      {dialog && (
        <div
          className="hosting-modal-backdrop"
          role="presentation"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget && !busy) setDialog(null);
          }}
        >
          <section
            className="hosting-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="hosting-dialog-title"
          >
            <h2 id="hosting-dialog-title">
              {dialog.kind === "variable"
                ? "Add environment variable"
                : "Delete deployment?"}
            </h2>

            {dialog.kind === "variable" ? (
              <>
                <p>
                  Enter the variable name and value. The value is stored
                  securely.
                </p>
                <label>
                  Variable name
                  <input
                    autoFocus
                    value={dialog.name ?? ""}
                    onChange={(e) =>
                      setDialog((current) =>
                        current?.kind === "variable"
                          ? { ...current, name: e.target.value }
                          : current
                      )
                    }
                    placeholder="e.g. API_KEY"
                  />
                </label>
                <label>
                  Variable value
                  <input
                    value={dialog.value ?? ""}
                    onChange={(e) =>
                      setDialog((current) =>
                        current?.kind === "variable"
                          ? { ...current, value: e.target.value }
                          : current
                      )
                    }
                    placeholder="Enter value"
                  />
                </label>
              </>
            ) : (
              <p>
                This permanently deletes the deployment and its configuration.
                This action cannot be undone.
              </p>
            )}

            <div className="hosting-modal-actions">
              <button
                type="button"
                onClick={() => setDialog(null)}
                disabled={busy}
              >
                Cancel
              </button>
              <button
                type="button"
                className={dialog.kind === "delete" ? "danger" : "primary"}
                onClick={submitDialog}
                disabled={busy}
              >
                {busy
                  ? "Please wait…"
                  : dialog.kind === "delete"
                    ? "Delete deployment"
                    : "Save variable"}
              </button>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
