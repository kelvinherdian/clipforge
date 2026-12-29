import subprocess
from pathlib import Path
from typing import Any

import cv2
import numpy as np

from config import find_ffmpeg
from services.subtitle_ass import extract_clip_words, generate_ass_subtitles

try:
    import mediapipe as mp
except ImportError:
    mp = None


TARGET_W = 1080
TARGET_H = 1920

_NVENC_AVAILABLE: bool | None = None


def is_nvenc_available() -> bool:
    """Tests a 1-frame null encode with h264_nvenc once to verify real NVIDIA GPU support."""
    global _NVENC_AVAILABLE
    if _NVENC_AVAILABLE is not None:
        return _NVENC_AVAILABLE

    ffmpeg_bin = find_ffmpeg()
    if not ffmpeg_bin:
        _NVENC_AVAILABLE = False
        return False

    try:
        res = subprocess.run(
            [
                ffmpeg_bin,
                "-hide_banner",
                "-loglevel",
                "error",
                "-f",
                "lavfi",
                "-i",
                "color=c=black:s=256x256:d=0.1",
                "-frames:v",
                "1",
                "-c:v",
                "h264_nvenc",
                "-f",
                "null",
                "-",
            ],
            capture_output=True,
            text=True,
            timeout=10,
        )
        _NVENC_AVAILABLE = res.returncode == 0
    except Exception:
        _NVENC_AVAILABLE = False
    return _NVENC_AVAILABLE


def get_video_encoder_args() -> tuple[str, list[str]]:
    if is_nvenc_available():
        return "h264_nvenc", ["-c:v", "h264_nvenc", "-preset", "p4", "-cq", "20"]
    return "libx264", ["-c:v", "libx264", "-preset", "fast", "-crf", "20"]


def probe_video_duration(video_path: Path) -> float:
    cap = cv2.VideoCapture(str(video_path))
    if not cap.isOpened():
        return 0.0
    try:
        fps = cap.get(cv2.CAP_PROP_FPS) or 0.0
        frames = cap.get(cv2.CAP_PROP_FRAME_COUNT) or 0.0
        return round(frames / fps, 2) if fps > 0 and frames > 0 else 0.0
    finally:
        cap.release()


def _find_windows_fontfile() -> str | None:
    candidates = [
        Path("C:/Windows/Fonts/arialbd.ttf"),
        Path("C:/Windows/Fonts/arial.ttf"),
        Path("C:/Windows/Fonts/segoeui.ttf"),
    ]
    for font_path in candidates:
        if font_path.exists():
            # Escape drive colon for FFmpeg drawtext filter syntax on Windows.
            return str(font_path).replace("\\", "/").replace(":", "\\:")
    return None


def _build_watermark_filter(watermark_text: str) -> str | None:
    cleaned = (watermark_text or "").strip()
    if not cleaned:
        return None
    escaped = (
        cleaned.replace("\\", "\\\\")
        .replace(":", "\\:")
        .replace("'", "\\'")
        .replace("%", "\\%")
    )
    fontfile = _find_windows_fontfile()
    font_opt = f"fontfile='{fontfile}':" if fontfile else ""
    return (
        f"drawtext={font_opt}text='{escaped}':fontsize=30:fontcolor=white@0.75:"
        "x=w-tw-36:y=36:box=1:boxcolor=black@0.4:boxborderw=10"
    )


def _run_ffmpeg(args: list[str], cwd: Path) -> None:
    ffmpeg_bin = find_ffmpeg()
    if not ffmpeg_bin:
        raise RuntimeError("FFmpeg tidak ditemukan di PATH. Jalankan setup atau install Gyan.FFmpeg.")

    cmd = [ffmpeg_bin, "-y", *args]
    result = subprocess.run(cmd, cwd=str(cwd), capture_output=True, text=True)
    if result.returncode != 0:
        err_tail = (result.stderr or "").strip()[-1200:]
        raise RuntimeError(f"FFmpeg gagal (code {result.returncode}): {err_tail}")


class _FaceDetector:
    """Wraps MediaPipe FaceDetection with OpenCV Haar cascade fallback."""

    def __init__(self) -> None:
        self._mp_detector = None
        self._cascade = None
        if mp is not None and hasattr(mp, "solutions") and hasattr(mp.solutions, "face_detection"):
            self._mp_detector = mp.solutions.face_detection.FaceDetection(
                model_selection=1,
                min_detection_confidence=0.5,
            )
        else:
            cascade_path = Path(cv2.data.haarcascades) / "haarcascade_frontalface_default.xml"
            if cascade_path.exists():
                self._cascade = cv2.CascadeClassifier(str(cascade_path))

    def detect_centers(self, bgr_frame: np.ndarray) -> list[tuple[float, float, float]]:
        """Returns list of (center_x_px, center_y_px, area) sorted by area descending."""
        h, w = bgr_frame.shape[:2]
        faces: list[tuple[float, float, float]] = []

        if self._mp_detector is not None:
            rgb = cv2.cvtColor(bgr_frame, cv2.COLOR_BGR2RGB)
            res = self._mp_detector.process(rgb)
            if res and res.detections:
                for det in res.detections:
                    box = det.location_data.relative_bounding_box
                    cx = (box.xmin + box.width * 0.5) * w
                    cy = (box.ymin + box.height * 0.5) * h
                    area = max(0.0, box.width * w * box.height * h)
                    faces.append((cx, cy, area))
        elif self._cascade is not None:
            gray = cv2.cvtColor(bgr_frame, cv2.COLOR_BGR2GRAY)
            rects = self._cascade.detectMultiScale(gray, scaleFactor=1.15, minNeighbors=5, minSize=(40, 40))
            for x, y, rw, rh in rects:
                faces.append((x + rw * 0.5, y + rh * 0.5, float(rw * rh)))

        faces.sort(key=lambda f: f[2], reverse=True)
        return faces

    def close(self) -> None:
        if self._mp_detector is not None:
            self._mp_detector.close()


def _render_auto_track_video(
    source_path: Path,
    temp_video_path: Path,
    start_time: float,
    end_time: float,
) -> None:
    cap = cv2.VideoCapture(str(source_path))
    if not cap.isOpened():
        raise RuntimeError(f"Tidak bisa membuka video sumber: {source_path}")

    fps = cap.get(cv2.CAP_PROP_FPS) or 30.0
    src_w = int(cap.get(cv2.CAP_PROP_FRAME_WIDTH))
    src_h = int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT))
    crop_w = min(src_w, int(round(src_h * 9 / 16)))

    start_frame = int(start_time * fps)
    end_frame = int(end_time * fps)
    cap.set(cv2.CAP_PROP_POS_FRAMES, start_frame)

    fourcc = cv2.VideoWriter_fourcc(*"mp4v")
    writer = cv2.VideoWriter(str(temp_video_path), fourcc, fps, (TARGET_W, TARGET_H))
    detector = _FaceDetector()

    # EMA smoothing with deadzone keeps framing steady between detections.
    ema_x = src_w * 0.5
    alpha = 0.08
    deadzone = src_w * 0.03
    frame_idx = start_frame

    try:
        while frame_idx < end_frame:
            ok, frame = cap.read()
            if not ok:
                break

            if (frame_idx - start_frame) % 3 == 0:
                faces = detector.detect_centers(frame)
                if faces:
                    target_x = faces[0][0]
                    if abs(target_x - ema_x) > deadzone:
                        ema_x = alpha * target_x + (1.0 - alpha) * ema_x

            half_crop = crop_w * 0.5
            x1 = int(round(max(0.0, min(src_w - crop_w, ema_x - half_crop))))
            cropped = frame[0:src_h, x1 : x1 + crop_w]
            resized = cv2.resize(cropped, (TARGET_W, TARGET_H), interpolation=cv2.INTER_AREA)
            writer.write(resized)
            frame_idx += 1
    finally:
        detector.close()
        writer.release()
        cap.release()


def _render_split_screen_video(
    source_path: Path,
    temp_video_path: Path,
    start_time: float,
    end_time: float,
) -> None:
    cap = cv2.VideoCapture(str(source_path))
    if not cap.isOpened():
        raise RuntimeError(f"Tidak bisa membuka video sumber: {source_path}")

    fps = cap.get(cv2.CAP_PROP_FPS) or 30.0
    src_w = int(cap.get(cv2.CAP_PROP_FRAME_WIDTH))
    src_h = int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT))

    half_h = TARGET_H // 2
    crop_w = min(src_w // 2, int(round(src_h * (TARGET_W / half_h))))
    crop_w = max(2, crop_w)

    start_frame = int(start_time * fps)
    end_frame = int(end_time * fps)
    cap.set(cv2.CAP_PROP_POS_FRAMES, start_frame)

    fourcc = cv2.VideoWriter_fourcc(*"mp4v")
    writer = cv2.VideoWriter(str(temp_video_path), fourcc, fps, (TARGET_W, TARGET_H))
    detector = _FaceDetector()

    left_x = src_w * 0.25
    right_x = src_w * 0.75
    alpha = 0.08
    frame_idx = start_frame

    try:
        while frame_idx < end_frame:
            ok, frame = cap.read()
            if not ok:
                break

            if (frame_idx - start_frame) % 5 == 0:
                faces = detector.detect_centers(frame)
                left_candidates = [f for f in faces if f[0] < src_w * 0.5]
                right_candidates = [f for f in faces if f[0] >= src_w * 0.5]
                if left_candidates:
                    left_x = alpha * left_candidates[0][0] + (1.0 - alpha) * left_x
                if right_candidates:
                    right_x = alpha * right_candidates[0][0] + (1.0 - alpha) * right_x

            lx1 = int(round(max(0.0, min(src_w - crop_w, left_x - crop_w * 0.5))))
            rx1 = int(round(max(0.0, min(src_w - crop_w, right_x - crop_w * 0.5))))

            top_crop = cv2.resize(frame[0:src_h, lx1 : lx1 + crop_w], (TARGET_W, half_h), interpolation=cv2.INTER_AREA)
            bot_crop = cv2.resize(frame[0:src_h, rx1 : rx1 + crop_w], (TARGET_W, half_h), interpolation=cv2.INTER_AREA)
            stacked = np.vstack([top_crop, bot_crop])
            writer.write(stacked)
            frame_idx += 1
    finally:
        detector.close()
        writer.release()
        cap.release()


def render_clip(
    project_dir: Path,
    clip: dict[str, Any],
) -> Path:
    source_path = project_dir / "source.mp4"
    if not source_path.exists():
        raise FileNotFoundError(f"Video sumber tidak ditemukan: {source_path}")

    clips_dir = project_dir / "clips"
    clips_dir.mkdir(parents=True, exist_ok=True)

    clip_id = clip["id"]
    start_time = float(clip["start_time"])
    end_time = float(clip["end_time"])
    duration = max(0.5, end_time - start_time)
    framing_mode = clip.get("framing_mode") or "center_crop"
    subtitle_enabled = bool(clip.get("subtitle_enabled", 1))
    watermark_filter = _build_watermark_filter(clip.get("watermark_text") or "")
    _, encoder_args = get_video_encoder_args()

    ass_filename = f"clip_{clip_id}.ass"
    ass_path = clips_dir / ass_filename
    output_filename = f"clip_{clip_id}.mp4"
    output_path = clips_dir / output_filename

    has_subtitles = False
    if subtitle_enabled:
        transcript_path = project_dir / "transcript.json"
        words = extract_clip_words(
            transcript_path=transcript_path,
            start_time=start_time,
            end_time=end_time,
            custom_words_json=clip.get("custom_words_json"),
        )
        if words:
            generate_ass_subtitles(
                words=words,
                start_time=start_time,
                end_time=end_time,
                output_path=ass_path,
                preset=clip.get("subtitle_preset") or "hormozi_bold",
                position=clip.get("subtitle_position") or "bottom",
                font_size=int(clip.get("subtitle_font_size") or 64),
            )
            has_subtitles = True

    # Run FFmpeg from clips_dir with a relative ass= filename to avoid Windows path escaping failures.
    if framing_mode in ("auto_track", "split_screen"):
        temp_filename = f"temp_{clip_id}.mp4"
        temp_path = clips_dir / temp_filename
        try:
            if framing_mode == "auto_track":
                _render_auto_track_video(source_path, temp_path, start_time, end_time)
            else:
                _render_split_screen_video(source_path, temp_path, start_time, end_time)

            vf_parts = ["fps=30"]
            if has_subtitles:
                vf_parts.append(f"ass={ass_filename}")
            if watermark_filter:
                vf_parts.append(watermark_filter)

            _run_ffmpeg(
                [
                    "-i",
                    temp_filename,
                    "-ss",
                    f"{start_time:.3f}",
                    "-t",
                    f"{duration:.3f}",
                    "-i",
                    str(source_path),
                    "-map",
                    "0:v:0",
                    "-map",
                    "1:a:0?",
                    "-vf",
                    ",".join(vf_parts),
                    *encoder_args,
                    "-c:a",
                    "aac",
                    "-b:a",
                    "128k",
                    "-shortest",
                    "-movflags",
                    "+faststart",
                    output_filename,
                ],
                cwd=clips_dir,
            )
        finally:
            if temp_path.exists():
                temp_path.unlink(missing_ok=True)
    elif framing_mode == "fit_blur":
        post_filters: list[str] = ["fps=30"]
        if has_subtitles:
            post_filters.append(f"ass={ass_filename}")
        if watermark_filter:
            post_filters.append(watermark_filter)
        post_chain = ",".join(post_filters)
        filter_complex = (
            f"[0:v]split=2[bg][fg];"
            f"[bg]scale={TARGET_W}:{TARGET_H}:force_original_aspect_ratio=increase,"
            f"crop={TARGET_W}:{TARGET_H},boxblur=20:5[bg_blur];"
            f"[fg]scale={TARGET_W}:-2:force_original_aspect_ratio=decrease[fg_scaled];"
            f"[bg_blur][fg_scaled]overlay=(W-w)/2:(H-h)/2,{post_chain}[v]"
        )
        _run_ffmpeg(
            [
                "-ss",
                f"{start_time:.3f}",
                "-t",
                f"{duration:.3f}",
                "-i",
                str(source_path),
                "-filter_complex",
                filter_complex,
                "-map",
                "[v]",
                "-map",
                "0:a:0?",
                *encoder_args,
                "-c:a",
                "aac",
                "-b:a",
                "128k",
                "-movflags",
                "+faststart",
                output_filename,
            ],
            cwd=clips_dir,
        )
    else:
        vf_parts = [
            "crop=ih*9/16:ih:(iw-ih*9/16)/2:0",
            f"scale={TARGET_W}:{TARGET_H}",
            "fps=30",
        ]
        if has_subtitles:
            vf_parts.append(f"ass={ass_filename}")
        if watermark_filter:
            vf_parts.append(watermark_filter)
        _run_ffmpeg(
            [
                "-ss",
                f"{start_time:.3f}",
                "-t",
                f"{duration:.3f}",
                "-i",
                str(source_path),
                "-vf",
                ",".join(vf_parts),
                *encoder_args,
                "-c:a",
                "aac",
                "-b:a",
                "128k",
                "-movflags",
                "+faststart",
                output_filename,
            ],
            cwd=clips_dir,
        )

    return output_path
