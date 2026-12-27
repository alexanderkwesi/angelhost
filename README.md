# Angel Hosting — updated source bundle

This is an update to the existing Angel Hosting application. It keeps the Express API, Next.js dashboard, session authentication, billing, deployment worker, domain workflows and hosted SQLite storage.

## Included in this update

- Backend-enforced administrator bypass for plan feature gates and deployment/domain/SQLite quotas. Administrators can manage resources across accounts. Repository records have no separate repository-count cap.
- Public HTTPS repository connections for GitHub, GitLab and Bitbucket, with remote branch discovery and branch selection at deployment time.
- Static hosting for ready-to-serve HTML/CSS/JavaScript and built frontend output such as React/Vite `dist`, CRA `build` and Next.js static export `out` directories.
- Docker-based dynamic builds/runtimes for supported Node.js and Python projects, including Express and FastAPI configurations that listen on `0.0.0.0:8000`.
- Build/runtime logs, queued deployment processing and repository redeployment.
- Custom domain connection, DNS verification, domain settings, configured HTTPS gateway integration and paid domain checkout through Flutterwave.
- Hosted SQLite creation, integrity-checked upload, backup download, attachment to dynamic apps and environment-provided connection strings.
- Settings sections for account/profile, deployments, projects, repositories, domains and SQLite databases.
- Expanded in-app documentation and SQLite connection examples.

## Important deployment boundaries

- Repository cloning currently supports public GitHub, GitLab and Bitbucket HTTPS repositories. Private-repository OAuth/token authorization is not implemented in this bundle.
- Docker must be installed and available to the API host for built frontend projects and dynamic applications. A prebuilt static site can be published without Docker.
- Custom-domain HTTPS depends on the production gateway/reverse-proxy and certificate automation being configured. Domain name registration itself is manually fulfilled by an operator after verified payment.
- Domain availability checks are preliminary. The registrar is authoritative.
- A domain order is not created as paid until a verified Flutterwave webhook is received or an administrator confirms the payment after checking the provider dashboard.
- SQLite is suitable for modest write concurrency and a single application instance. It is not a distributed multi-writer database.

## Local development

1. Install Node.js 22.10+ (the API package declares this engine).
2. Copy `angel-hosting/.env.example` to `angel-hosting/.env` and configure the required secrets and service URLs.
3. Set `ANGEL_SECRET_KEY` to a random secret of at least 32 characters.
4. Set `ANGEL_ENCRYPTION_KEY` to a base64-encoded 32-byte key (for example, `openssl rand -base64 32`).
5. Install backend and frontend dependencies:

   ```bash
   npm --prefix angel-hosting install
   npm --prefix angel-nextjs-frontend install
   ```

6. Start the API and frontend in separate terminals:

   ```bash
   cd angel-hosting && npm run dev
   cd angel-nextjs-frontend && npm run dev
   ```

7. API health: `http://localhost:8000/api/health`; frontend: `http://localhost:3000`.

## Docker and production

Use `angel-hosting/docker-compose.yml` and `angel-hosting/Caddyfile` as the starting point. Review all volume mounts, public hostnames, CORS origins, cookie security, gateway routing and TLS automation before production. Docker socket access is effectively root-equivalent. Run only on a trusted host and isolate untrusted customer workloads.

Configure the payment provider values documented in `angel-hosting/.env.example`, including `FLW_WEBHOOK_SECRET_HASH`, `FLW_DOMAIN_PAYMENT_LINK` or `FLW_DOMAIN_LINKS_JSON`, and the correct currency. Keep all secret values server-side. Never commit `.env` files.

## Documentation

The in-app `/docs` page covers account access, Git sources, static and dynamic hosting, build/runtime logs, domain payment and DNS, SQLite connection strings, environment variables, settings and troubleshooting. Backend-specific notes are in `angel-hosting/README-NODEJS.md` and `angel-hosting/README-PAYMENTS-SQLITE.md`.
