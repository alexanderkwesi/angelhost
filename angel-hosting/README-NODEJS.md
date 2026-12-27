# Angel Hosting — Node.js backend

The Express API works with the Next.js dashboard and uses the existing SQLite application database and table names. Keep the API and worker on one trusted host with persistent storage.

## Run locally

- Node.js 22.10+
- Copy `.env.example` to `.env`.
- Set `ANGEL_SECRET_KEY` to a random secret of at least 32 characters.
- Set `ANGEL_ENCRYPTION_KEY` to a base64-encoded 32-byte key (`openssl rand -base64 32`).
- Run `npm install`, then `npm start`.
- API health: `GET http://localhost:8000/api/health`.
- Optional site gateway: `node src/gateway.js` (port 8100).

## Hosting capabilities

- Ready-made static HTML sites and prebuilt `dist/`, `build/` or `out/` folders publish without Docker.
- Static frontend projects that need a build and dynamic Node.js/Python apps run through `src/worker.js` in Docker.
- React/Vite commonly uses `npm run build` and `dist`; Create React App commonly uses `npm run build` and `build`; Next.js static export uses `output: 'export'` and `out`.
- Express/Node and FastAPI/Python apps must listen on `0.0.0.0:8000`.
- Git sources support public HTTPS repositories on GitHub, GitLab and Bitbucket. Branches can be listed and selected before deployment. Private-repository OAuth/token support is not included.
- Builds install project dependencies, execute the configured build/start commands and write logs under each deployment. Redeploy fetches the configured branch. A failed redeploy leaves the previous release online.

## SQLite connection strings

When a hosted SQLite database is attached to a dynamic deployment, Angel mounts it at `/data/<database-id>.sqlite3` and injects:

- `DATABASE_URL=sqlite:////data/<database-id>.sqlite3` (SQLAlchemy URL)
- `SQLITE_PATH=/data/<database-id>.sqlite3` (filesystem path)

Python SQLAlchemy: `create_engine(os.environ['DATABASE_URL'])`.

Python sqlite3: `sqlite3.connect(os.environ['SQLITE_PATH'])`.

Node better-sqlite3: `new Database(process.env.SQLITE_PATH)`.

Node sqlite3: `new sqlite3.Database(process.env.SQLITE_PATH)`.

The `/data` path is inside the application container. Do not use the host-side storage path in application code. SQLite is not intended for multiple independent writer replicas.

## Administrator access

Administrator privileges are checked server-side. Administrators bypass plan feature gates and configured deployment/domain/SQLite quotas, can manage resources across accounts and are not subject to configured app resource limits. Domain purchases still require payment. Authentication protections and DNS ownership checks still apply.

## Domain purchases

Domain extension prices are configured by `ANGEL_DOMAIN_PRICES_JSON` (defaults are in `src/domain-sales.js`). Customers check availability, then pay through the configured Flutterwave link. Only a verified webhook or explicit administrator confirmation marks the payment successful and creates the paid domain order. Registration is manual: register the paid name with the registrar and mark it registered on the Admin page. `needs_refund` orders require a provider-side refund.

## Payment and mail configuration

Flutterwave links and webhook settings are documented in `.env.example`. A valid `FLW_WEBHOOK_SECRET_HASH` enables automatic payment activation. Without it, an administrator must verify receipt in the provider dashboard before confirming a pending transaction. Password-reset email requires SMTP settings. Never expose secrets in frontend variables or commit `.env`.

## Security and operations

- Docker socket access is root-equivalent; only expose it to a trusted API/worker host.
- Use persistent, backed-up volumes for `storage`, `repositories`, `deployments` and `sqlite_databases`.
- Set `ANGEL_CORS_ORIGINS` to the actual frontend origins and enable secure cookies behind HTTPS.
- Configure the reverse proxy and TLS certificate automation before offering custom-domain HTTPS.
- The in-memory worker queue is designed for a single API instance. Do not scale API instances horizontally without replacing it with a shared durable queue.
