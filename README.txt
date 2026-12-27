ANGEL HOSTING - FULL-STACK DEPLOYMENT FIX

Files to replace in your existing project:

1. angel-nextjs-frontend/app/deployments/page.tsx
2. angel-hosting/src/worker.js

What changed:
- Dynamic deployment now asks for both the frontend folder and backend folder.
- Dynamic deployment also asks for the frontend output directory and frontend build command.
- The frontend folder is installed with npm install and then built (default: npm run build).
- The backend Docker image is built and its configured backend start command is used as the container runtime command.
- Frontend build and backend image build/start are launched concurrently for a full-stack deployment.
- The frontend is published on the deployment's existing unique Angel Hosting project URL.
- The existing Angel Sites gateway serves frontend files and proxies /api/* requests to the backend container.
- If the frontend fails after the new backend has started, the worker removes only that failed release's new backend container/image and preserves the previous live backend during redeployment.

Expected repository layout example:

  repository-root/
    frontend/       # React/Vite/Next static-export frontend
      package.json
      ...
    backend/        # Node/Express or Python backend
      package.json  # or requirements.txt
      ...

Suggested deployment values:
  Frontend directory: frontend
  Frontend build command: npm run build
  Frontend output directory: dist (Vite), build (CRA), or out (Next static export)
  Backend directory: backend
  Backend start command: npm start (Node) or python app.py (Python, if applicable)

The backend must bind to 0.0.0.0 and listen on the PORT supplied by Angel (8000 inside the runtime container).
Frontend requests to backend endpoints should use /api/... because the existing gateway routes /api/* to the backend and serves other paths from the frontend.

The server's existing projectParts() already accepts frontend_dir, frontend_build, frontend_output, backend_dir and backend_start, so no server.js route change is needed for this UI/worker update.

After replacing the files, rebuild/restart the Angel API service and deploy a test repository. This patch has syntax validation only; a live Docker deployment must still be tested on your hosting server.
