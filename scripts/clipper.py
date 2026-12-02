import os
import re
import sys
import glob
import json
import urllib.request
import subprocess
import cv2


def time_to_sec(t_str):
    t_str = str(t_str).strip().replace(',', '.')
    parts = [float(p) for p in t_str.split(':')]
    if len(parts) == 3:
        return parts[0] * 3600 + parts[1] * 60 + parts[2]
    elif len(parts) == 2:
        return parts[0] * 60 + parts[1]
    return parts[0]


def sec_to_ass_time(sec):
    sec = max(0.0, sec)
    h = int(sec // 3600)
    m = int((sec % 3600) // 60)
    s = int(sec % 60)
    cs = int(round((sec - int(sec)) * 100))
    if cs >= 100:
        s += 1
        cs = 0
    return f"{h}:{m:02d}:{s:02d}.{cs:02d}"


def get_groq_word_timestamps(audio_path, groq_api_key):
    if not groq_api_key or not groq_api_key.startswith("gsk_") or not os.path.exists(audio_path):
        return None

    boundary = "----WebKitFormBoundary7MA4YWxkTrZu0gW"
    with open(audio_path, "rb") as f:
        audio_data = f.read()

    fields = [
        ("model", "whisper-large-v3-turbo"),
        ("response_format", "verbose_json"),
        ("timestamp_granularities[]", "word")
    ]

    body = bytearray()
    for name, value in fields:
        body.extend(f"--{boundary}\r\n".encode())
        body.extend(f'Content-Disposition: form-data; name="{name}"\r\n\r\n{value}\r\n'.encode())

    body.extend(f"--{boundary}\r\n".encode())
    body.extend(b'Content-Disposition: form-data; name="file"; filename="clip.mp3"\r\n')
    body.extend(b"Content-Type: audio/mpeg\r\n\r\n")
    body.extend(audio_data)
    body.extend(f"\r\n--{boundary}--\r\n".encode())

    req = urllib.request.Request(
        "https://api.groq.com/openai/v1/audio/transcriptions",
        data=bytes(body),
        headers={
            "Authorization": f"Bearer {groq_api_key}",
            "Content-Type": f"multipart/form-data; boundary={boundary}",
            "User-Agent": "Mozilla/5.0"
        },
        method="POST"
    )

    try:
        with urllib.request.urlopen(req, timeout=30) as resp:
            result = json.loads(resp.read().decode("utf-8"))
            return result.get("words", [])
    except Exception as e:
        print(f"GROQ_ERROR: {e}")
        return None


def write_ass_file(ass_path, events):
    ass_header = """[Script Info]
ScriptType: v4.00+
PlayResX: 1080
PlayResY: 1920
WrapStyle: 2

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Default,DejaVu Sans,76,&H00FFFFFF,&H0000FFFF,&H00000000,&H80000000,-1,0,0,0,100,100,0,0,1,6,3,2,60,60,360,1
Style: HookBanner,DejaVu Sans,58,&H0000FFFF,&H0000FFFF,&H00000000,&HC8000000,-1,0,0,0,100,100,0,0,3,18,0,8,70,70,220,1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
"""
    with open(ass_path, "w", encoding="utf-8") as f:
        f.write(ass_header + "\n".join(events) + "\n")


def build_ass_from_words(words, ass_path, hook_text=""):
    events = []
    if hook_text:
        clean_hook = hook_text.replace('\n', ' ').strip().upper()
        events.append(f"Dialogue: 1,0:00:00.00,0:00:03.50,HookBanner,,0,0,0,,{clean_hook}")

    chunk_size = 3
    for i in range(0, len(words), chunk_size):
        group = words[i:i + chunk_size]
        if not group:
            continue
        c_start = float(group[0]["start"])
        if i + chunk_size < len(words):
            next_start = float(words[i + chunk_size]["start"])
            raw_end = float(group[-1]["end"])
            c_end = next_start if (next_start - raw_end) < 0.25 else raw_end
        else:
            c_end = float(group[-1]["end"]) + 0.15

        phrase = " ".join(w["word"].strip() for w in group).upper()
        styled_text = r"{\fscx108\fscy108\t(0,70,\fscx100\fscy100)}" + phrase
        events.append(
            f"Dialogue: 0,{sec_to_ass_time(c_start)},{sec_to_ass_time(c_end)},Default,,0,0,0,,{styled_text}"
        )

    write_ass_file(ass_path, events)
    return len(events)


def build_ass_from_srt_fallback(srt_path, ass_path, clip_start, clip_end, hook_text=""):
    events = []
    if hook_text:
        clean_hook = hook_text.replace('\n', ' ').strip().upper()
        events.append(f"Dialogue: 1,0:00:00.00,0:00:03.50,HookBanner,,0,0,0,,{clean_hook}")

    if srt_path and os.path.exists(srt_path):
        with open(srt_path, "r", encoding="utf-8", errors="ignore") as f:
            content = f.read()

        blocks = re.split(r'\n\s*\n', content.strip())
        raw_entries = []
        for block in blocks:
            lines = [line.strip() for line in block.splitlines() if line.strip()]
            time_line = None
            text_lines = []
            for line in lines:
                if "-->" in line:
                    time_line = line
                elif time_line is not None:
                    text_lines.append(re.sub(r'<[^>]+>', '', line))

            if not time_line or not text_lines:
                continue

            start_str, end_str = [p.strip() for p in time_line.split("-->")]
            s_sec = time_to_sec(start_str)
            e_sec = time_to_sec(end_str)
            if e_sec <= clip_start or s_sec >= clip_end:
                continue

            newest_line = text_lines[-1].strip()
            if not newest_line:
                continue

            if raw_entries and raw_entries[-1]["text"] == newest_line:
                raw_entries[-1]["end"] = max(raw_entries[-1]["end"], e_sec)
            else:
                raw_entries.append({
                    "start": max(0.0, s_sec - clip_start),
                    "end": min(clip_end - clip_start, e_sec - clip_start),
                    "text": newest_line
                })

        for idx, entry in enumerate(raw_entries):
            s = entry["start"]
            e = raw_entries[idx + 1]["start"] if idx + 1 < len(raw_entries) else entry["end"]
            if e - s < 0.15:
                e = s + 0.4

            words = entry["text"].split()
            chunk_size = 3
            chunks = [" ".join(words[i:i + chunk_size]) for i in range(0, len(words), chunk_size)]
            total_chars = max(1, sum(len(c) for c in chunks))
            cursor = s

            for chunk in chunks:
                dur = (e - s) * (len(chunk) / total_chars)
                c_end = cursor + dur
                styled_text = r"{\fscx108\fscy108\t(0,70,\fscx100\fscy100)}" + chunk.upper()
                events.append(
                    f"Dialogue: 0,{sec_to_ass_time(cursor)},{sec_to_ass_time(c_end)},Default,,0,0,0,,{styled_text}"
                )
                cursor = c_end

    write_ass_file(ass_path, events)
    return len(events)


def detect_face_center_x(video_path, start_sec, duration_sec):
    cap = cv2.VideoCapture(video_path)
    fps = cap.get(cv2.CAP_PROP_FPS) or 30
    width = int(cap.get(cv2.CAP_PROP_FRAME_WIDTH))
    height = int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT))

    model_path = "/data/scripts/face_detection_yunet_2023mar.onnx"

    if not (hasattr(cv2, "FaceDetectorYN") and os.path.exists(model_path)):
        cap.release()
        return width // 2, width

    detector = cv2.FaceDetectorYN.create(model_path, "", (width, height), 0.6, 0.3, 5000)
    centers_x = []

    for offset in range(0, max(1, int(duration_sec)), 1):
        frame_idx = int((start_sec + offset) * fps)
        cap.set(cv2.CAP_PROP_POS_FRAMES, frame_idx)
        ret, frame = cap.read()
        if not ret:
            break

        _, faces = detector.detect(frame)
        if faces is not None and len(faces) > 0:
            best_face = max(faces, key=lambda f: f[-1])
            x, y, w, h = best_face[:4]
            centers_x.append(int(x + w / 2))

    cap.release()
    if centers_x:
        return int(sum(centers_x) / len(centers_x)), width
    return width // 2, width


if __name__ == "__main__":
    input_path = sys.argv[1]
    start_time = sys.argv[2]
    end_time = sys.argv[3]
    output_path = sys.argv[4]
    hook_text = sys.argv[5] if len(sys.argv) > 5 else ""
    groq_key = sys.argv[6] if len(sys.argv) > 6 else os.environ.get("GROQ_API_KEY", "")

    start_sec = time_to_sec(start_time)
    end_sec = time_to_sec(end_time)
    duration_sec = end_sec - start_sec

    temp_audio = output_path.replace(".mp4", "_temp.mp3")
    subprocess.run([
        "ffmpeg", "-y",
        "-i", input_path,
        "-ss", str(start_sec),
        "-t", str(duration_sec),
        "-vn", "-ac", "1", "-ar", "16000", "-b:a", "48k",
        temp_audio
    ], check=True)

    words = get_groq_word_timestamps(temp_audio, groq_key)

    if os.path.exists(temp_audio):
        os.remove(temp_audio)

    groq_words = words if words else []
    clean_hook = hook_text.replace("\n", " ").strip() if hook_text else ""
    overlays = (
        [{"start": 0.1, "end": 3.5, "type": "hook-badge", "text": clean_hook}]
        if clean_hook
        else []
    )
    hyperframes_payload = {
        "style": "editorial-mixed",
        "captions": {"words": groq_words},
        "overlays": overlays,
    }
    json_path = (
        output_path.replace(".mp4", "_input.json")
        if output_path.endswith(".mp4")
        else f"{output_path}_input.json"
    )
    with open(json_path, "w", encoding="utf-8") as f:
        json.dump(hyperframes_payload, f, ensure_ascii=False, indent=2)
    print(f"HYPERFRAMES_JSON:{json_path} (words={len(groq_words)})")

    cap = cv2.VideoCapture(input_path)
    orig_w = int(cap.get(cv2.CAP_PROP_FRAME_WIDTH))
    orig_h = int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT))
    cap.release()

    crop_w = int(orig_h * (9 / 16))
    if crop_w > orig_w:
        crop_w = orig_w

    center_x, _ = detect_face_center_x(input_path, start_sec, duration_sec)
    crop_x = max(0, min(center_x - crop_w // 2, orig_w - crop_w))

    vf_parts = [
        f"crop={crop_w}:{orig_h}:{crop_x}:0",
        "scale=1080:1920"
    ]

    cmd = [
        "ffmpeg", "-y",
        "-i", input_path,
        "-ss", str(start_sec),
        "-t", str(duration_sec),
        "-vf", ",".join(vf_parts),
        "-r", "30",
        "-g", "30",
        "-keyint_min", "30",
        "-pix_fmt", "yuv420p",
        "-c:v", "libx264", "-preset", "fast", "-crf", "22",
        "-c:a", "aac", "-b:a", "128k",
        output_path
    ]

    subprocess.run(cmd, check=True)
    print(f"SUCCESS:{output_path}")