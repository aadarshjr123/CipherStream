from fastapi import BackgroundTasks, Body, Depends, FastAPI, File, Form, HTTPException, UploadFile
from fastapi.staticfiles import StaticFiles
from fastapi.responses import FileResponse, Response
from fastapi.middleware.cors import CORSMiddleware


from app.auth import verify_password, create_token
from app.dependencies import get_current_user
from app.security import generate_signed_url, verify_signature
from app.ai_service import enhance_title, get_metadata, generate_keywords, suggest_folder
from app.subtitles import generate_subtitles
from app import db

import json
import os
import re
import shutil
import subprocess
import uuid
from pydantic import BaseModel
from typing import Optional

app = FastAPI()

app.mount("/static", StaticFiles(directory="app/static"), name="static")

# ---------- PATHS ----------
BASE_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
USER_DB = os.path.join(BASE_DIR, "users.json")

STORAGE_DIR = os.getenv("STORAGE_DIR", os.path.join(BASE_DIR, "storage"))
HLS_BASE = os.path.join(STORAGE_DIR, "hls")
RAW_DIR = os.path.join(STORAGE_DIR, "raw")
PUBLIC_API_URL = os.getenv("PUBLIC_API_URL", "http://127.0.0.1:8000").rstrip("/")
DEMO_MODE = os.getenv("DEMO_MODE", "false").lower() == "true"
MAX_UPLOAD_BYTES = int(os.getenv("MAX_UPLOAD_BYTES", "536870912"))
CORS_ORIGINS = [
    origin.strip()
    for origin in os.getenv("CORS_ORIGINS", "http://localhost:3000,http://127.0.0.1:3000").split(",")
    if origin.strip()
]

# ---------- CORS ----------
app.add_middleware(
    CORSMiddleware,
    allow_origins=CORS_ORIGINS,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)



WATCH_DB = os.path.join(BASE_DIR,"watch_history.json")

@app.on_event("startup")
def startup():
    os.makedirs(HLS_BASE, exist_ok=True)
    os.makedirs(RAW_DIR, exist_ok=True)
    db.init_db()
    db.migrate_from_json(USER_DB, WATCH_DB)
    db.migrate_videos_from_storage(HLS_BASE)
    backfill_thumbnails()


@app.get("/health")
def health():
    return {"status": "ok", "demo_mode": DEMO_MODE}


class Progress(BaseModel):
    video_id: str
    time: float

class LoginRequest(BaseModel):
    username: str
    password: str

@app.post("/progress")
def save_video_progress(data: Progress, user=Depends(get_current_user)):
    db.save_progress(user["sub"], data.video_id, data.time)
    return {"message": "saved"}


@app.get("/progress/{video_id}")
def get_video_progress(video_id: str, user=Depends(get_current_user)):
    return {"time": db.get_progress(user["sub"], video_id)}

def get_duration(file_path):
    result = subprocess.run(
        ["ffprobe", "-v", "error", "-show_entries",
         "format=duration", "-of",
         "default=noprint_wrappers=1:nokey=1", file_path],
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT
    )
    return float(result.stdout)


def clean_title(filename):
    name = os.path.splitext(filename)[0]

    year_match = re.search(r"(19|20)\d{2}", name)
    year = year_match.group(0) if year_match else ""

    name = re.sub(r"\[.*?\]", "", name)
    name = name.replace(".", " ")
    name = re.split(r"(720p|1080p|2160p|BRRip|BluRay|WEBRip|x264|x265)", name, flags=re.IGNORECASE)[0]
    name = re.sub(r"[^a-zA-Z0-9\s]", "", name)

    if year:
        name = name.replace(year, "")

    name = re.sub(r"\s+", " ", name).strip()

    return name or filename, year


# ---------- DELETE ----------
@app.delete("/delete/{video_id}")
def delete_video(video_id: str, path: str = "", user=Depends(get_current_user)):
    if user["role"] != "admin":
        raise HTTPException(403, "Not allowed")
    if DEMO_MODE:
        raise HTTPException(403, "Delete is disabled in demo mode")

    hls_path = os.path.join(HLS_BASE, path, video_id)
    raw_path = os.path.join(RAW_DIR, path, video_id + ".mp4")

    if os.path.exists(hls_path):
        shutil.rmtree(hls_path)

    if os.path.exists(raw_path):
        os.remove(raw_path)

    db.delete_video(video_id)
    return {"message": "deleted"}

def safe_join(base, *paths):
    final_path = os.path.abspath(os.path.join(base, *paths))
    if os.path.commonpath([os.path.abspath(base), final_path]) != os.path.abspath(base):
        raise HTTPException(400, "Invalid path")
    return final_path

def absolute_signed_url(path: str):
    return PUBLIC_API_URL + generate_signed_url(path)

def media_path(path: str, video_id: str, filename: str):
    return "/hls/" + "/".join(part for part in [path.strip("/"), video_id, filename] if part)

def thumbnail_url(path: str, video_id: str):
    thumbnail_path = safe_join(HLS_BASE, path, video_id, "thumbnail.jpg")
    if not os.path.exists(thumbnail_path):
        return None

    return absolute_signed_url(media_path(path, video_id, "thumbnail.jpg"))

def clear_directory_contents(directory: str):
    os.makedirs(directory, exist_ok=True)

    for name in os.listdir(directory):
        target = safe_join(directory, name)

        if os.path.isdir(target):
            shutil.rmtree(target)
        else:
            os.remove(target)

def generate_thumbnail(raw_file: str, hls_dir: str, duration: float = 0):
    thumbnail_path = os.path.join(hls_dir, "thumbnail.jpg")
    seek_time = 1

    if duration and duration > 4:
        seek_time = min(max(duration * 0.2, 1), duration - 1)

    result = subprocess.run(
        [
            "ffmpeg",
            "-y",
            "-ss",
            str(seek_time),
            "-i",
            raw_file,
            "-frames:v",
            "1",
            "-vf",
            "scale=640:-2",
            "-q:v",
            "3",
            thumbnail_path,
        ],
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
    )

    return result.returncode == 0 and os.path.exists(thumbnail_path)

def backfill_thumbnails():
    for root, _, files in os.walk(HLS_BASE):
        if "meta.json" not in files or "thumbnail.jpg" in files:
            continue

        video_id = os.path.basename(root)
        rel_parent = os.path.relpath(os.path.dirname(root), HLS_BASE)
        path = "" if rel_parent == "." else rel_parent
        raw_file = safe_join(RAW_DIR, path, video_id + ".mp4")

        if not os.path.exists(raw_file):
            continue

        try:
            generate_thumbnail(raw_file, root, get_duration(raw_file))
        except Exception as exc:
            print(f"Thumbnail backfill skipped for {video_id}:", exc)

@app.post("/create-folder")
def create_folder(name:str = Form(...), path: str = Form(""), user = Depends(get_current_user)):
    if user["role"] != "admin":
        raise HTTPException(403,"Not allowed")

    if "/" in name or name.strip() == "":
        raise HTTPException(400, "Invalid folder name")

    hls_path = safe_join(HLS_BASE,path, name)
    raw_path = safe_join(RAW_DIR, path,name)

    if os.path.exists(hls_path) or os.path.exists(raw_path):
        raise HTTPException(400, "Folder alredy exists")

    os.makedirs(hls_path, exist_ok=True)
    os.makedirs(raw_path,exist_ok=True)

    return {"message": "folder created"}

@app.delete("/delete-folder")
def delete_folder(name: str, path: str = "", user=Depends(get_current_user)):
    if user["role"] != "admin":
        raise HTTPException(403, "Not allowed")
    if DEMO_MODE:
        raise HTTPException(403, "Delete is disabled in demo mode")

    hls_path = safe_join(HLS_BASE, path, name)
    raw_path = safe_join(RAW_DIR, path, name)

    found = False

    if os.path.exists(hls_path):
        shutil.rmtree(hls_path)
        found = True

    if os.path.exists(raw_path):
        shutil.rmtree(raw_path)
        found = True

    if not found:
        raise HTTPException(404, "Folder not found")

    db.delete_folder(os.path.join(path, name))
    return {"message": "folder deleted"}

@app.delete("/admin/media")
def wipe_media_library(user=Depends(get_current_user)):
    if user["role"] != "admin":
        raise HTTPException(403, "Not allowed")
    if DEMO_MODE:
        raise HTTPException(403, "Media wipe is disabled in demo mode")

    clear_directory_contents(HLS_BASE)
    clear_directory_contents(RAW_DIR)
    db.clear_media_library()
    return {"message": "media library wiped"}


# ---------- HLS SERVE ----------
@app.get("/hls/{path:path}")
def serve_hls(path: str, expires: int, signature: str):

    headers = {
        "Access-Control-Allow-Origin": "*",
        "Access-Control-Allow-Headers": "*",
        "Access-Control-Allow-Methods": "*"
    }

    full_path = f"/hls/{path}"

    if not verify_signature(full_path, expires, signature):
        raise HTTPException(403, "Invalid or expired link")

    file_path = safe_join(HLS_BASE, path)

    if not os.path.exists(file_path):
        raise HTTPException(404, "File not found")

    if file_path.endswith(".m3u8"):
        with open(file_path, encoding="utf-8") as f:
            content = f.read()

        lines = content.split("\n")
        new_lines = []

        base_path = path.rsplit("/", 1)[0]

        for line in lines:
            line = line.strip()

            if line.startswith("#EXT-X-KEY"):
                signed = absolute_signed_url(f"/hls/{base_path}/enc.key")
                line = line.replace('URI="enc.key"', f'URI="{signed}"')
                new_lines.append(line)

            elif ".ts" in line:
                signed = absolute_signed_url(f"/hls/{base_path}/{line}")
                new_lines.append(signed)

            else:
                new_lines.append(line)

        return Response("\n".join(new_lines), media_type="application/vnd.apple.mpegurl", headers=headers)

    return FileResponse(file_path, headers=headers)

@app.post("/login")
def login(
    payload: Optional[LoginRequest] = Body(None),
    username: Optional[str] = None,
    password: Optional[str] = None
):
    if payload:
        username = payload.username
        password = payload.password

    if not username or not password:
        raise HTTPException(400, "Username and password are required")

    user = db.get_user(username)

    if user and verify_password(password, user["password_hash"]):
        token = create_token({
            "sub": username,
            "role": user["role"]
        })
        return {"access_token": token, "role": user["role"]}

    raise HTTPException(401, "Invalid credentials")


@app.get("/continue-watching")
def continue_watching(user=Depends(get_current_user)):
    username = user["sub"]
    user_progress = db.get_user_progress(username)
    results = []

    for root, _, files in os.walk(HLS_BASE):
        if "meta.json" not in files:
            continue

        video_id = os.path.basename(root)
        rel_parent = os.path.relpath(os.path.dirname(root), HLS_BASE)
        path = "" if rel_parent == "." else rel_parent
        meta_file = os.path.join(root, "meta.json")

        if db_meta := db.get_video(video_id):
            meta = db_meta
        else:
            with open(meta_file, encoding="utf-8") as f:
                meta = json.load(f)

        duration = meta.get("duration")
        watched = user_progress.get(video_id, 0)

        if not duration or watched <= 0:
            continue

        percent = watched / duration

        if percent < 0.9:
            results.append({
                "id": video_id,
                "name": meta.get("title"),
                "year": meta.get("year"),
                "duration": duration,
                "watched": watched,
                "path": path,
                "thumbnail_url": thumbnail_url(path, video_id)
            })

    return results[:5]
# ---------- LIST ----------
def build_library_items(path: str = "", username: Optional[str] = None):
    base = safe_join(HLS_BASE, path)

    if not os.path.exists(base):
        return []

    items = []

    user_progress = db.get_user_progress(username) if username else {}

    for name in os.listdir(base):
        full = os.path.join(base, name)

        if not os.path.isdir(full):
            continue

        playlist = os.path.join(full, "index.m3u8")
        meta_file = os.path.join(full, "meta.json")

        if os.path.exists(playlist) and os.path.exists(meta_file):
            try:
                if db_meta := db.get_video(name):
                    meta = db_meta
                else:
                    with open(meta_file, encoding="utf-8") as f:
                        meta = json.load(f)
            except (OSError, json.JSONDecodeError):
                meta = {}

            title = meta.get("title") or name
            year = meta.get("year")
            duration = meta.get("duration")
            genre = meta.get("genre")

            # 🔥 WATCH DATA
            watched_time = user_progress.get(name, 0)

            status = "not_started"

            if duration:
                percent = watched_time / duration

                if percent > 0.9:
                    status = "completed"
                elif percent > 0.05:
                    status = "in_progress"

            items.append({
                "type": "video",
                "id": name,
                "name": title,
                "year": year,
                "genre": genre,
                "duration": duration,
                "watched": watched_time,
                "status": status,
                "thumbnail_url": thumbnail_url(path, name)
            })

        else:
            items.append({
                "type": "folder",
                "name": name
            })

    return items


@app.get("/public/list")
def public_list_folder(path: str = ""):
    return build_library_items(path)


@app.get("/list")
def list_folder(path: str = "", user: str = Depends(get_current_user)):
    return build_library_items(path, user["sub"])


def write_video_meta(hls_dir, video_id, path, meta):
    with open(os.path.join(hls_dir, "meta.json"), "w") as f:
        json.dump(meta, f, indent=2)

    db.upsert_video(
        video_id=video_id,
        path=path,
        title=meta.get("title") or video_id,
        year=meta.get("year"),
        genre=meta.get("genre", []),
        duration=meta.get("duration"),
        keywords=meta.get("keywords", []),
    )


def process_video_async(raw_file, hls_dir, video_id, path):
    status_path = os.path.join(hls_dir, "status.json")

    def update_status(data):
        with open(status_path, "w") as f:
            json.dump(data, f)

    update_status({"status": "compressing", "progress": 0})

    compressed_file = raw_file.replace(".mp4", "_compressed.mp4")

    subprocess.run([
        "ffmpeg",
        "-i", raw_file,
        "-c:v", "libx264",
        "-preset", "ultrafast",
        "-crf", "23",
        "-c:a", "aac",
        "-b:a", "128k",
        compressed_file
    ])

    try:
        generate_thumbnail(raw_file, hls_dir, get_duration(raw_file))
    except Exception as exc:
        print(f"Thumbnail generation skipped for {video_id}:", exc)

    update_status({"status": "rebuilding_hls", "progress": 0})

    subprocess.run([
        "ffmpeg",
        "-i", compressed_file,
        "-c:v", "copy",
        "-c:a", "copy",
        "-start_number", "0",
        "-hls_time", "2",
        "-hls_list_size", "0",
        "-f", "hls",
        os.path.join(hls_dir, "index.m3u8")
    ])

    srt_path = os.path.join(hls_dir, "subtitles.srt")

    if not generate_subtitles(raw_file, srt_path, update_status):
        update_status({"status": "ready", "progress": 100, "warning": "subtitles_failed"})
        print(f"Background processing done without subtitles for {video_id}")
        return

    update_status({"status": "ready", "progress": 100})

    print(f"Background processing done for {video_id}")

def validate_video_upload(file: UploadFile):
    allowed_extensions = (".mp4", ".mov", ".mkv", ".webm")
    filename = (file.filename or "").lower()
    if not filename.endswith(allowed_extensions):
        raise HTTPException(400, "Only video files are supported")

    if file.content_type and not file.content_type.startswith("video/"):
        raise HTTPException(400, "Only video uploads are supported")


def save_upload_file(file: UploadFile, temp_path: str):
    total = 0
    with open(temp_path, "wb") as f:
        while True:
            chunk = file.file.read(1024 * 1024)
            if not chunk:
                break

            total += len(chunk)
            if total > MAX_UPLOAD_BYTES:
                f.close()
                os.remove(temp_path)
                raise HTTPException(413, "Upload is too large")

            f.write(chunk)


@app.post("/upload")
def upload(
    background_tasks: BackgroundTasks,
    file: UploadFile = File(...),
    path: str = Form(""),
    user: str = Depends(get_current_user)
):
    if user["role"] != "admin":
        raise HTTPException(403, "Not allowed")

    validate_video_upload(file)

    temp_path = safe_join(RAW_DIR, "temp_" + str(uuid.uuid4()) + ".mp4")
    save_upload_file(file, temp_path)

    vid = str(uuid.uuid4())

    raw_dir = safe_join(RAW_DIR, path)
    hls_dir = safe_join(HLS_BASE, path, vid)

    os.makedirs(raw_dir, exist_ok=True)
    os.makedirs(hls_dir, exist_ok=True)

    raw_file = safe_join(raw_dir, vid + ".mp4")
    os.rename(temp_path, raw_file)

    status_path = os.path.join(hls_dir, "status.json")

    with open(status_path, "w") as f:
        json.dump({"status": "starting"}, f)

    background_tasks.add_task(process_video_async, raw_file, hls_dir, vid, path)

    # -------------------------------
    # 🧠 METADATA (fast)
    # -------------------------------
    raw_title, year = clean_title(file.filename)

    try:
        enhanced_title = enhance_title(raw_title)
        meta = get_metadata(enhanced_title, year)
        keywords = generate_keywords(enhanced_title)

    except Exception as e:
        print("AI failed:", e)

        enhanced_title = raw_title
        meta = {}
        keywords = []

    write_video_meta(hls_dir, vid, path, {
        "title": enhanced_title,
        "year": meta.get("year", year),
        "genre": meta.get("genre", []),
        "duration": get_duration(raw_file),
        "keywords": keywords
    })

    return {"video_id": vid}



@app.get("/subtitles/{video_id}")
def get_subtitles(video_id: str, path: str):
    file_path = safe_join(HLS_BASE, path, video_id, "subtitles.vtt")

    if not os.path.exists(file_path):
        raise HTTPException(404, "Subtitles not found")

    return FileResponse(
        file_path,
        media_type="text/vtt",
        headers={
            "Access-Control-Allow-Origin": "*",
            "Access-Control-Allow-Headers": "*",
            "Access-Control-Allow-Methods": "*"
        }
    )

@app.get("/folders")
def get_folders(path: str = "", user=Depends(get_current_user)):
    base = safe_join(HLS_BASE, path)

    if not os.path.exists(base):
        return []

    return [
        name for name in os.listdir(base)
        if os.path.isdir(os.path.join(base, name))
    ]

@app.get("/folder-suggestion")
def folder_suggestion(title: str, user=Depends(get_current_user)):
    suggestion = suggest_folder(title)
    return {"suggestion": suggestion}


@app.get("/search")
def search(q: str, path: str = "", user=Depends(get_current_user)):
    base = safe_join(HLS_BASE, path)

    if not os.path.exists(base):
        return []

    results = [
        {
            "id": video["id"],
            "name": video["title"],
            "year": video.get("year"),
            "duration": video.get("duration")
        }
        for video in db.search_videos(path, q)
    ]

    return results


# ---------- STATUS ----------
@app.get("/status/{video_id}")
def get_status(video_id: str, path: str = ""):
    folder = safe_join(HLS_BASE, path, video_id)
    status_file = os.path.join(folder, "status.json")

    if not os.path.exists(status_file):
        return {"status": "processing"}

    with open(status_file, encoding="utf-8") as f:
        return json.load(f)

# ---------- PLAY ----------
@app.get("/public/play")
def public_play(video_id: str, path: str = ""):
    playlist = safe_join(HLS_BASE, path, video_id, "index.m3u8")

    if not os.path.exists(playlist):
        raise HTTPException(404, "Video not found")

    return {
        "url": absolute_signed_url(media_path(path, video_id, "index.m3u8"))
    }


@app.get("/play")
def play(video_id: str, path: str = "", user: str = Depends(get_current_user)):
    playlist = safe_join(HLS_BASE, path, video_id, "index.m3u8")

    if not os.path.exists(playlist):
        raise HTTPException(404, "Video not found")

    return {
        "url": absolute_signed_url(media_path(path, video_id, "index.m3u8"))
    }
