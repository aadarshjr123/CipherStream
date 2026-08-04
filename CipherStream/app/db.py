import json
import os
import sqlite3
from contextlib import contextmanager
from datetime import datetime


BASE_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DB_PATH = os.getenv("DATABASE_PATH", os.path.join(BASE_DIR, "cipherstream.db"))


@contextmanager
def connect():
    os.makedirs(os.path.dirname(DB_PATH), exist_ok=True)
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    try:
        yield conn
        conn.commit()
    finally:
        conn.close()


def init_db():
    with connect() as conn:
        conn.executescript(
            """
            CREATE TABLE IF NOT EXISTS users (
                username TEXT PRIMARY KEY,
                password_hash TEXT NOT NULL,
                role TEXT NOT NULL DEFAULT 'viewer',
                created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
            );

            CREATE TABLE IF NOT EXISTS watch_progress (
                username TEXT NOT NULL,
                video_id TEXT NOT NULL,
                seconds REAL NOT NULL DEFAULT 0,
                updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
                PRIMARY KEY (username, video_id)
            );

            CREATE TABLE IF NOT EXISTS videos (
                id TEXT PRIMARY KEY,
                path TEXT NOT NULL DEFAULT '',
                title TEXT NOT NULL,
                year TEXT,
                genre_json TEXT NOT NULL DEFAULT '[]',
                duration REAL,
                keywords_json TEXT NOT NULL DEFAULT '[]',
                created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
            );
            """
        )


def upsert_user(username, password_hash, role):
    with connect() as conn:
        conn.execute(
            """
            INSERT INTO users (username, password_hash, role)
            VALUES (?, ?, ?)
            ON CONFLICT(username) DO UPDATE SET
                password_hash = excluded.password_hash,
                role = excluded.role
            """,
            (username, password_hash, role),
        )


def get_user(username):
    with connect() as conn:
        row = conn.execute(
            "SELECT username, password_hash, role FROM users WHERE username = ?",
            (username,),
        ).fetchone()
    return dict(row) if row else None


def count_users():
    with connect() as conn:
        return conn.execute("SELECT COUNT(*) FROM users").fetchone()[0]


def save_progress(username, video_id, seconds):
    with connect() as conn:
        conn.execute(
            """
            INSERT INTO watch_progress (username, video_id, seconds, updated_at)
            VALUES (?, ?, ?, ?)
            ON CONFLICT(username, video_id) DO UPDATE SET
                seconds = excluded.seconds,
                updated_at = excluded.updated_at
            """,
            (username, video_id, seconds, datetime.utcnow().isoformat()),
        )


def get_progress(username, video_id):
    with connect() as conn:
        row = conn.execute(
            "SELECT seconds FROM watch_progress WHERE username = ? AND video_id = ?",
            (username, video_id),
        ).fetchone()
    return row["seconds"] if row else 0


def get_user_progress(username):
    with connect() as conn:
        rows = conn.execute(
            "SELECT video_id, seconds FROM watch_progress WHERE username = ?",
            (username,),
        ).fetchall()
    return {row["video_id"]: row["seconds"] for row in rows}


def upsert_video(video_id, path, title, year=None, genre=None, duration=None, keywords=None):
    with connect() as conn:
        conn.execute(
            """
            INSERT INTO videos (id, path, title, year, genre_json, duration, keywords_json)
            VALUES (?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(id) DO UPDATE SET
                path = excluded.path,
                title = excluded.title,
                year = excluded.year,
                genre_json = excluded.genre_json,
                duration = excluded.duration,
                keywords_json = excluded.keywords_json
            """,
            (
                video_id,
                path or "",
                title,
                year,
                json.dumps(genre or []),
                duration,
                json.dumps(keywords or []),
            ),
        )


def get_video(video_id):
    with connect() as conn:
        row = conn.execute(
            "SELECT * FROM videos WHERE id = ?",
            (video_id,),
        ).fetchone()
    return _video_from_row(row) if row else None


def list_videos(path):
    with connect() as conn:
        rows = conn.execute(
            "SELECT * FROM videos WHERE path = ? ORDER BY title COLLATE NOCASE",
            (path or "",),
        ).fetchall()
    return [_video_from_row(row) for row in rows]


def search_videos(path, query):
    query = (query or "").lower()
    return [
        video
        for video in list_videos(path)
        if query in " ".join([video["title"], " ".join(video["keywords"])]).lower()
    ]


def delete_video(video_id):
    with connect() as conn:
        conn.execute("DELETE FROM videos WHERE id = ?", (video_id,))
        conn.execute("DELETE FROM watch_progress WHERE video_id = ?", (video_id,))


def delete_folder(path_prefix):
    path_prefix = path_prefix.strip("/")
    with connect() as conn:
        conn.execute(
            "DELETE FROM videos WHERE path = ? OR path LIKE ?",
            (path_prefix, f"{path_prefix}/%"),
        )
        conn.execute(
            """
            DELETE FROM watch_progress
            WHERE video_id NOT IN (SELECT id FROM videos)
            """
        )


def clear_media_library():
    with connect() as conn:
        conn.execute("DELETE FROM videos")
        conn.execute("DELETE FROM watch_progress")


def migrate_from_json(user_db, watch_db):
    if os.path.exists(user_db) and count_users() == 0:
        try:
            for user in json.load(open(user_db)):
                upsert_user(user["username"], user["password"], user.get("role", "viewer"))
        except Exception as exc:
            print("User migration skipped:", exc)

    if os.path.exists(watch_db):
        try:
            data = json.load(open(watch_db))
            for username, videos in data.items():
                for video_id, seconds in videos.items():
                    save_progress(username, video_id, seconds)
        except Exception as exc:
            print("Watch history migration skipped:", exc)


def migrate_videos_from_storage(hls_base):
    for root, _, files in os.walk(hls_base):
        if "meta.json" not in files:
            continue

        video_id = os.path.basename(root)
        rel_parent = os.path.relpath(os.path.dirname(root), hls_base)
        path = "" if rel_parent == "." else rel_parent

        try:
            meta = json.load(open(os.path.join(root, "meta.json")))
            upsert_video(
                video_id=video_id,
                path=path,
                title=meta.get("title") or video_id,
                year=meta.get("year"),
                genre=meta.get("genre", []),
                duration=meta.get("duration"),
                keywords=meta.get("keywords", []),
            )
        except Exception as exc:
            print(f"Video migration skipped for {video_id}:", exc)


def _video_from_row(row):
    return {
        "id": row["id"],
        "path": row["path"],
        "title": row["title"],
        "year": row["year"],
        "genre": json.loads(row["genre_json"] or "[]"),
        "duration": row["duration"],
        "keywords": json.loads(row["keywords_json"] or "[]"),
    }
