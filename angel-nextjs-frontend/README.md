# Angel Hosting — Next.js frontend

The Next.js dashboard connects to the Node.js/Express backend in the sibling `angel-hosting/` directory.

## Development

1. Set `NEXT_PUBLIC_ANGEL_API_URL=http://localhost:8000` in `.env.local`.
2. Install dependencies with `npm install`.
3. Start the dashboard with `npm run dev`.
4. Start the API separately from the repository root with `npm run backend` (after installing `angel-hosting` dependencies).

The frontend uses cookie-based authentication and sends credentials with API requests. For production, serve the frontend and API over HTTPS and configure `ANGEL_CORS_ORIGINS` and `ANGEL_COOKIE_SECURE=1`.
