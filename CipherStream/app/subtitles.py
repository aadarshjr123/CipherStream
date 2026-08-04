import subprocess
import os
from faster_whisper import WhisperModel

WHISPER_MODEL = os.getenv("WHISPER_MODEL", "tiny")
WHISPER_DEVICE = os.getenv("WHISPER_DEVICE", "cpu")
WHISPER_COMPUTE_TYPE = os.getenv("WHISPER_COMPUTE_TYPE", "int8")

model = WhisperModel(
    WHISPER_MODEL,
    device=WHISPER_DEVICE,
    compute_type=WHISPER_COMPUTE_TYPE,
)


def extract_audio(video_path, audio_path):
    subprocess.run([
        "ffmpeg",
        "-i", video_path,
        "-vn",
        "-acodec", "pcm_s16le",
        "-ar", "16000",
        "-ac", "1",
        audio_path
    ])


def format_time(seconds):
    h = int(seconds // 3600)
    m = int((seconds % 3600) // 60)
    s = int(seconds % 60)
    ms = int((seconds % 1) * 1000)

    return f"{h:02}:{m:02}:{s:02},{ms:03}"


def generate_subtitles(video_path, output_path, update_status):
    try:
        audio_path = video_path.replace(".mp4", ".wav")

        print("🎙 Extracting audio...")
        update_status({"status": "subtitles", "progress": 5})

        extract_audio(video_path, audio_path)

        print("🧠 Running Whisper...")
        update_status({"status": "subtitles", "progress": 15})

        segments, _ = model.transcribe(audio_path)
        segments = list(segments)

        total = len(segments)
        srt = ""

        for i, seg in enumerate(segments, 1):
            start = format_time(seg.start)
            end = format_time(seg.end)
            text = seg.text.strip()

            srt += f"{i}\n{start} --> {end}\n{text}\n\n"

            # 🔥 LIVE PROGRESS
            progress = int((i / total) * 100)
            print(f"📝 Subtitle progress: {progress}%")

            update_status({
                "status": "subtitles",
                "progress": progress
            })

        with open(output_path, "w") as f:
            f.write(srt)

        # 🔥 ALSO CREATE .vtt
        vtt_path = output_path.replace(".srt", ".vtt")
        convert_srt_to_vtt(output_path, vtt_path)


        os.remove(audio_path)

        print("✅ Subtitles DONE")

        return True

    except Exception as e:
        print("❌ Subtitle error:", e)
        update_status({"status": "error"})
        return False



def convert_srt_to_vtt(srt_path, vtt_path):
    with open(srt_path, "r", encoding="utf-8") as f:
        lines = f.readlines()

    new_lines = ["WEBVTT\n\n"]

    for line in lines:
        line = line.strip()

        # ❌ skip numbering lines like "1", "2", etc.
        if line.isdigit():
            continue

        # replace comma timestamps → dot
        line = line.replace(",", ".")

        new_lines.append(line + "\n")

    with open(vtt_path, "w", encoding="utf-8") as f:
        f.writelines(new_lines)
