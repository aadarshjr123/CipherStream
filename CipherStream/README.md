# CipherStream Backend

FastAPI service for CipherStream.

The backend handles JWT authentication, upload validation, FFmpeg HLS processing, signed playlist/segment URLs, Whisper subtitles, AI-assisted metadata, folder browsing, search, and watch progress.

Runtime state is stored outside source control:

- `storage/`
- `runtime/`
- `cipherstream.db`
- `users.json`
- `watch_history.json`
- `subtitle_status.json`
- encryption/signing key files

Use the root `scripts/setup_demo.sh` command to prepare a legal local demo.
