const base = (process.env.NEXT_PUBLIC_ANGEL_API_URL || "http://localhost:8000").replace(/\/$/, "");
export const userId = ""; // identity now comes from the session cookie

export async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  // Only declare JSON when there is a body; some servers reject an empty JSON DELETE.
  if (init.body && !(init.body instanceof FormData) && !headers.has("Content-Type")) headers.set("Content-Type", "application/json");

  let response: Response;
  try {
    response = await fetch(`${base}${path}`, { ...init, headers, cache: "no-store", credentials: "include" });
  } catch {
    throw new Error(`Cannot reach the Angel API at ${base}. Check that it is running and allows this site (CORS).`);
  }

  // The body can only be read once, so read it as text and parse it afterwards.
  const text = await response.text();
  let body: any;
  try { body = text ? JSON.parse(text) : undefined; } catch { body = undefined; }

  if (!response.ok) {
    const detail = body?.detail ?? body?.message ?? body?.error;
    // Proxies and unknown routes answer with an HTML page, which is unreadable as a message.
    const isHtml = text.trimStart().startsWith("<");
    const message = typeof detail === "string" ? detail
      : detail ? JSON.stringify(detail)
      : !isHtml ? text
      : response.status === 404 ? `Cannot ${init.method || "GET"} ${path}: the API at ${base} has no such route (404).`
      : response.status === 413 ? "The upload is too large for the server or proxy (413)."
      : "";
    throw new Error(message || `Request failed (${response.status})`);
  }
  if (!text) return undefined as T;
  if (body === undefined) throw new Error(`The API returned a non-JSON response for ${path}.`);
  return body as T;
}

export const withUser = (path: string) => path;

// ---- Endpoint helpers ----
const send = <T = any>(method: string, path: string, data?: object) =>
  api<T>(path, { method, body: data instanceof FormData ? data : data && JSON.stringify(data) });
const get = <T = any>(path: string) => api<T>(path);
const e = encodeURIComponent;

export type Deployment = { id: string; name: string; status: string; hosting_type: string; url?: string };
export type DeploymentLogs = { status: string; logs: string };

export const angel = {
  register: (email: string, password: string) => send("POST", "/api/auth/register", { email, password }),
  login: (email: string, password: string) => send("POST", "/api/auth/login", { email, password }),
  logout: () => send("POST", "/api/auth/logout"),
  me: () => get("/api/auth/me"),
  forgotPassword: (email: string) => send("POST", "/api/auth/forgot-password", { email }),
  resetPassword: (token: string, password: string) => send("POST", "/api/auth/reset-password", { token, password }),
  account: () => get("/api/settings/account"),
  saveAccount: (data: object) => send("PATCH", "/api/settings/account", data),

  repositories: () => get("/api/repositories"),
  addRepository: (data: object) => send("POST", "/api/repositories", data),
  editRepository: (id: string, data: object) => send("PATCH", `/api/settings/repositories/${e(id)}`, data),
  branches: (id: string) => get<string[]>(`/api/repositories/${e(id)}/branches`),
  deleteRepository: (id: string) => send("DELETE", `/api/repositories/${e(id)}`),

  deploy: (data: object) => send("POST", "/api/deployments", data),
  uploadProject: (form: FormData) => send("POST", "/api/projects", form),
  deployZip: (form: FormData) => send<{ id: string; status: string; technologies: string[] }>("POST", "/api/deployments/zip", form),
  deployments: () => get<Deployment[]>("/api/settings/deployments"),
  deployment: (id: string) => get(`/api/deployments/${e(id)}`),
  logs: (id: string) => get<DeploymentLogs>(`/api/deployments/${e(id)}/logs`),
  history: (id: string) => get(`/api/deployments/${e(id)}/history`),
  redeploy: (id: string) => send("POST", `/api/deployments/${e(id)}/redeploy`),
  deleteDeployment: (id: string) => send("DELETE", `/api/deployments/${e(id)}`),
  variables: (id: string) => get(`/api/deployments/${e(id)}/env`),
  setVariable: (id: string, name: string, value: string) => send("PUT", `/api/deployments/${e(id)}/env`, { name, value }),
  removeVariable: (id: string, name: string) => send("DELETE", `/api/settings/projects/${e(id)}/env/${e(name)}`),
  projects: () => get("/api/settings/projects"),
  editProject: (id: string, data: object) => send("PATCH", `/api/settings/projects/${e(id)}`, data),

  domains: () => get("/api/settings/domains"),
  addDomain: (deploymentId: string, domain_name: string) => send("POST", `/api/deployments/${e(deploymentId)}/domains`, { domain_name }),
  domainDns: (id: string) => get(`/api/domains/${e(id)}/dns`),
  verifyDomain: (id: string) => send("POST", `/api/domains/${e(id)}/verify`),
  moveDomain: (id: string, deployment_id: string) => send("POST", `/api/domains/${e(id)}/transfer`, { deployment_id }),
  renameDomain: (id: string, domain_name: string) => send("PATCH", `/api/settings/domains/${e(id)}`, { domain_name }),
  deleteDomain: (id: string) => send("DELETE", `/api/domains/${e(id)}`),
  domainCatalog: () => get("/api/domains/catalog"),
  checkDomain: (name: string) => get(`/api/domains/check?name=${e(name)}`),
  buyDomain: (domain_name: string) => send("POST", "/api/domains/purchase", { domain_name }),
  domainOrders: () => get("/api/domains/orders"),

  databases: () => get("/api/sqlite"),
  createDatabase: (name: string) => send("POST", "/api/sqlite", { name }),
  renameDatabase: (id: string, name: string) => send("PATCH", `/api/settings/sqlite/${e(id)}`, { name }),
  uploadDatabase: (id: string, form: FormData) => send("POST", `/api/sqlite/${e(id)}/upload`, form),
  databaseDownloadUrl: (id: string) => `${base}/api/sqlite/${e(id)}/download`,
  connectDatabase: (deploymentId: string, database_id: string) => send("PUT", `/api/deployments/${e(deploymentId)}/database`, { database_id }),
  deleteDatabase: (id: string) => send("DELETE", `/api/sqlite/${e(id)}`),

  paymentCatalog: () => get("/api/payments/catalog"),
  checkout: (kind: "subscription" | "membership", product_id: string) => send("POST", "/api/payments/checkout", { kind, product_id }),
  payments: () => get("/api/payments/history"),
  memberships: () => get("/api/payments/memberships"),

  publicProjects: () => get("/api/public/projects"),
  health: () => get("/api/health"),
  contact: (data: object) => send("POST", "/api/contact", data),
  support: (message: string) => send("POST", "/api/support/chat", { message }),

  adminUsers: () => get("/api/admin/users"),
  adminEditUser: (id: string, data: object) => send("PATCH", `/api/admin/users/${e(id)}`, data),
  adminPayments: () => get("/api/admin/payments"),
  adminConfirmPayment: (id: string) => send("POST", `/api/admin/payments/${e(id)}/confirm`),
  adminDomainOrders: () => get("/api/admin/domain-orders"),
  adminEditDomainOrder: (id: string, status: "registered" | "refunded") => send("PATCH", `/api/admin/domain-orders/${e(id)}`, { status }),
  adminMessages: () => get("/api/admin/contact-messages"),
};