# Hosting CipherStream

The easiest showcase deployment is a single VPS running Docker Compose.

## Recommended VPS Setup

1. Point a domain to the server.
2. Install Docker and Docker Compose.
3. Clone the repo.
4. Copy `.env.example` to `.env`.
5. Set:

```env
APP_HOST=your-domain.example
ACME_EMAIL=you@example.com
PUBLIC_API_URL=https://your-domain.example
VITE_API_URL=https://your-domain.example/api
CORS_ORIGINS=https://your-domain.example
DEMO_MODE=true
JWT_SECRET_KEY=replace-with-a-long-random-string
SIGNED_URL_SECRET=replace-with-a-different-long-random-string
```

6. Run:

```bash
./scripts/setup_demo.sh
docker compose --profile proxy up --build -d
```

## Why VPS Is Best For This Project

CipherStream does heavy video work with FFmpeg and stores generated HLS segments. A normal static host is not enough for the backend. A VPS keeps the portfolio deployment simple:

- persistent media volume
- local SQLite database
- Caddy-managed HTTPS
- Dockerized frontend and backend

## Cloud Storage Later

For a larger production version, move HLS output to S3-compatible storage such as Cloudflare R2, S3, or Supabase Storage. Keep local volume storage for the portfolio version.
