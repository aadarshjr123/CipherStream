# CipherStream

A self-hosted private streaming app that turns uploaded videos into secure HLS streams.

CipherStream is built as a portfolio-ready full-stack project: FastAPI handles uploads, HLS packaging, signed media URLs, subtitles, metadata, and watch progress; React provides a polished streaming UI with admin and read-only demo modes.

> Tiny developer joke: it streams video, not excuses. FFmpeg already has enough logs for both.

## Screenshots

| Login | Admin dashboard |
| --- | --- |
| ![Login](screenshots/01-login.png) | ![Admin dashboard](screenshots/02-admin-dashboard.png) |

| Upload flow | Playback |
| --- | --- |
| ![Upload selected](screenshots/03-upload-selected.png) | ![Player with subtitles](screenshots/06-player-subtitles.png) |

| Continue watching | Recruiter demo |
| --- | --- |
| ![Continue watching](screenshots/07-continue-watching.png) | ![Guest dashboard](screenshots/08-guest-dashboard.png) |

## Features

- Admin and viewer login with JWT roles
- Video upload from the React dashboard
- FFmpeg processing into HLS playlists and segments
- Expiring signed URLs for playlists, keys, thumbnails, and media segments
- Whisper subtitle generation
- AI-assisted title cleanup, metadata, search keywords, and folder suggestions
- Folder browsing, search, delete controls, and watch progress
- Read-only public demo mode for portfolios and recruiter walkthroughs
- Docker Compose setup with local persistent storage

## Stack

- Frontend: React, Vite, Tailwind CSS, hls.js
- Backend: FastAPI, SQLite, Pydantic, Uvicorn
- Media: FFmpeg, ffprobe, HLS, WebVTT
- AI: Ollama metadata helper and Whisper subtitles
- DevOps: Docker Compose, optional Caddy reverse proxy

## Run Locally

Start Docker Desktop, then run:

```bash
./scripts/setup_demo.sh
docker compose up --build
```

Open:

- App: `http://localhost:3000`
- Backend health: `http://localhost:8000/health`

Demo accounts:

- Admin: `admin / password`
- Viewer: `guest / guest`

Upload your own legal video from the admin UI, or use generated demo media from `scripts/setup_demo.sh`.

## Portfolio Routes

- App demo: `http://localhost:3000/?view=demo`
- Engineering showcase: `http://localhost:3000/?view=showcase`

Use `DEMO_MODE=true` before public hosting so destructive admin media actions stay disabled. Future you will thank present you. Present you may still forget the semicolon.

## Environment

Copy `.env.example` to `.env` and replace secrets before hosting:

```env
PUBLIC_API_URL=http://localhost:8000
VITE_API_URL=http://localhost:8000
JWT_SECRET_KEY=replace-with-a-long-random-string
SIGNED_URL_SECRET=replace-with-a-different-long-random-string
DEMO_MODE=false
```

See `.env.example` for the full list.

## Project Structure

```text
CipherStream/          FastAPI backend
cipher_ui/             React frontend
scripts/               demo setup and utility scripts
docs/                  hosting/showcase notes
screenshots/           portfolio screenshots
docker-compose.yml     local full-stack runner
```

## Publish Checklist

- Do commit source code, docs, config examples, and screenshots.
- Do not commit `.env`, `CipherStream/storage/`, `CipherStream/runtime/`, raw videos, generated HLS output, databases, or `node_modules/`.
- Replace default secrets before deployment.
- Use only media you own or have permission to upload.
- Run `docker compose up --build` before publishing to verify both services.

## Design Notes

The codebase favors SOLID, KISS, YAGNI, and DRY, with SOLID taking priority over overzealous deduplication. Shared behavior lives in helpers where it reduces risk; UI pieces are split into focused components; custom CSS uses BEM-style names while Tailwind handles local utility styling.

## License

See [CipherStream/LICENSE](CipherStream/LICENSE).
