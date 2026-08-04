# CipherStream Showcase Guide

Use only generated or permissively licensed media when recording or taking screenshots.

## Demo Flow

1. Start the app with `docker compose up --build`.
2. Open `http://localhost:3000`.
3. Log in as `admin / password`.
4. Upload `demo-media/cipherstream-demo.mp4`.
5. Capture the upload/processing status.
6. Open playback and capture HLS playback with subtitles.
7. Watch for a few seconds, close playback, and capture continue watching.
8. Log in as `guest / guest` and capture the viewer-only experience.

## Screenshot List

- `screenshots/01-login.png`
- `screenshots/02-admin-dashboard.png`
- `screenshots/03-upload-selected.png`
- `screenshots/04-upload-processing-ready.png`
- `screenshots/05-video-grid.png`
- `screenshots/06-player-subtitles.png`
- `screenshots/07-continue-watching.png`
- `screenshots/08-guest-dashboard.png`

## Resume Framing

Describe it as a secure media-delivery system:

> Built CipherStream, a self-hosted secure media streaming platform using FastAPI, React, Docker, FFmpeg, HLS, SQLite, JWT auth, signed playback URLs, Whisper subtitles, and local AI metadata enrichment.

Avoid positioning it as a movie clone or public content library.
