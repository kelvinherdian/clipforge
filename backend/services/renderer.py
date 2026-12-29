import subprocess
import tempfile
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
DETECT_W = 480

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
    return "libx264", ["-c:v", "libx264", "-preset", "veryfast", "-crf", "20"]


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


def _build_audio_filter(duration: float) -> str:
    fade_out_start = max(0.2, duration - 0.15)
    return f"loudnorm=I=-14:TP=-1.5:LRA=11,afade=t=in:st=0:d=0.12,afade=t=out:st={fade_out_start:.3f}:d=0.15"


def _run_ffmpeg(args: list[str], cwd: Path) -> None:
    ffmpeg_bin = find_ffmpeg()
    if not ffmpeg_bin:
        raise RuntimeError("FFmpeg not found on PATH. Run setup.bat or install Gyan.FFmpeg.")

    cmd = [ffmpeg_bin, "-y", *args]
    result = subprocess.run(cmd, cwd=str(cwd), capture_output=True, text=True)
    if result.returncode != 0:
        err_tail = (result.stderr or "").strip()[-1200:]
        raise RuntimeError(f"FFmpeg failed (code {result.returncode}): {err_tail}")


class _FaceDetector:
    """Wraps MediaPipe FaceDetection with OpenCV Haar cascade fallback, operating on downscaled frames."""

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
        """Returns list of (center_x_px, center_y_px, area) in original frame coordinates."""
        orig_h, orig_w = bgr_frame.shape[:2]
        scale = min(1.0, DETECT_W / float(orig_w)) if orig_w > DETECT_W else 1.0
        if scale < 1.0:
            small = cv2.resize(
                bgr_frame,
                (int(round(orig_w * scale)), int(round(orig_h * scale))),
                interpolation=cv2.INTER_AREA,
            )
        else:
            small = bgr_frame

        sh, sw = small.shape[:2]
        inv_scale = 1.0 / scale
        faces: list[tuple[float, float, float]] = []

        if self._mp_detector is not None:
            rgb = cv2.cvtColor(small, cv2.COLOR_BGR2RGB)
            res = self._mp_detector.process(rgb)
            if res and res.detections:
                for det in res.detections:
                    box = det.location_data.relative_bounding_box
                    cx = (box.xmin + box.width * 0.5) * orig_w
                    cy = (box.ymin + box.height * 0.5) * orig_h
                    area = max(0.0, box.width * orig_w * box.height * orig_h)
                    faces.append((cx, cy, area))
        elif self._cascade is not None:
            gray = cv2.cvtColor(small, cv2.COLOR_BGR2GRAY)
            rects = self._cascade.detectMultiScale(gray, scaleFactor=1.15, minNeighbors=5, minSize=(24, 24))
            for x, y, rw, rh in rects:
                cx = (x + rw * 0.5) * inv_scale
                cy = (y + rh * 0.5) * inv_scale
                area = float(rw * rh) * (inv_scale * inv_scale)
                faces.append((cx, cy, area))

        faces.sort(key=lambda f: f[2], reverse=True)
        return faces

    def close(self) -> None:
        if self._mp_detector is not None:
            self._mp_detector.close()


def _render_piped_cv_video(
    source_path: Path,
    clips_dir: Path,
    output_filename: str,
    start_time: float,
    end_time: float,
    duration: float,
    mode: str,
    ass_filename: str | None,
    encoder_args: list[str],
) -> None:
    """Pipes OpenCV-cropped frames directly into FFmpeg stdin to avoid temp files and double encoding."""
    ffmpeg_bin = find_ffmpeg()
    if not ffmpeg_bin:
        raise RuntimeError("FFmpeg not found on PATH. Run setup.bat or install Gyan.FFmpeg.")

    cap = cv2.VideoCapture(str(source_path))
    if not cap.isOpened():
        raise RuntimeError(f"Unable to open source video: {source_path}")

    fps = cap.get(cv2.CAP_PROP_FPS) or 30.0
    src_w = int(cap.get(cv2.CAP_PROP_FRAME_WIDTH))
    src_h = int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT))
    start_frame = int(start_time * fps)
    end_frame = int(end_time * fps)
    cap.set(cv2.CAP_PROP_POS_FRAMES, start_frame)

    vf_parts = ["fps=30"]
    if ass_filename:
        vf_parts.append(f"ass={ass_filename}")
    af_filter = _build_audio_filter(duration)

    cmd = [
        ffmpeg_bin,
        "-y",
        "-hide_banner",
        "-loglevel",
        "error",
        "-f",
        "rawvideo",
        "-vcodec",
        "rawvideo",
        "-pix_fmt",
        "bgr24",
        "-s",
        f"{TARGET_W}x{TARGET_H}",
        "-r",
        f"{fps:.4f}",
        "-i",
        "pipe:0",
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
        "-af",
        af_filter,
        *encoder_args,
        "-pix_fmt",
        "yuv420p",
        "-c:a",
        "aac",
        "-b:a",
        "128k",
        "-shortest",
        "-movflags",
        "+faststart",
        output_filename,
    ]

    stderr_log = tempfile.TemporaryFile()
    proc = subprocess.Popen(
        cmd,
        cwd=str(clips_dir),
        stdin=subprocess.PIPE,
        stdout=subprocess.DEVNULL,
        stderr=stderr_log,
    )

    detector = _FaceDetector()
    frame_idx = start_frame

    crop_w_track = min(src_w, int(round(src_h * 9 / 16)))
    ema_x = src_w * 0.5
    alpha = 0.12
    deadzone = src_w * 0.03

    half_h = TARGET_H // 2
    crop_w_split = max(2, min(src_w // 2, int(round(src_h * (TARGET_W / half_h)))))
    left_x = src_w * 0.25
    right_x = src_w * 0.75

    try:
        assert proc.stdin is not None
        while frame_idx < end_frame:
            ok, frame = cap.read()
            if not ok:
                break

            if mode == "auto_track":
                if (frame_idx - start_frame) % 6 == 0:
                    faces = detector.detect_centers(frame)
                    if faces:
                        target_x = faces[0][0]
                        if abs(target_x - ema_x) > deadzone:
                            ema_x = alpha * target_x + (1.0 - alpha) * ema_x
                x1 = int(round(max(0.0, min(src_w - crop_w_track, ema_x - crop_w_track * 0.5))))
                cropped = frame[0:src_h, x1 : x1 + crop_w_track]
                out_frame = cv2.resize(cropped, (TARGET_W, TARGET_H), interpolation=cv2.INTER_AREA)
            else:
                if (frame_idx - start_frame) % 8 == 0:
                    faces = detector.detect_centers(frame)
                    left_candidates = [f for f in faces if f[0] < src_w * 0.5]
                    right_candidates = [f for f in faces if f[0] >= src_w * 0.5]
                    if left_candidates:
                        left_x = alpha * left_candidates[0][0] + (1.0 - alpha) * left_x
                    if right_candidates:
                        right_x = alpha * right_candidates[0][0] + (1.0 - alpha) * right_x
                lx1 = int(round(max(0.0, min(src_w - crop_w_split, left_x - crop_w_split * 0.5))))
                rx1 = int(round(max(0.0, min(src_w - crop_w_split, right_x - crop_w_split * 0.5))))
                top_crop = cv2.resize(frame[0:src_h, lx1 : lx1 + crop_w_split], (TARGET_W, half_h), interpolation=cv2.INTER_AREA)
                bot_crop = cv2.resize(frame[0:src_h, rx1 : rx1 + crop_w_split], (TARGET_W, half_h), interpolation=cv2.INTER_AREA)
                out_frame = np.vstack([top_crop, bot_crop])

            try:
                proc.stdin.write(out_frame.tobytes())
            except BrokenPipeError:
                break
            frame_idx += 1
    finally:
        detector.close()
        cap.release()
        if proc.stdin and not proc.stdin.closed:
            proc.stdin.close()

    ret = proc.wait()
    stderr_log.seek(0)
    stderr_bytes = stderr_log.read()
    stderr_log.close()
    if ret != 0:
        err_tail = stderr_bytes.decode("utf-8", errors="ignore").strip()[-1200:]
        raise RuntimeError(f"FFmpeg failed (code {ret}): {err_tail}")


def render_clip(
    project_dir: Path,
    clip: dict[str, Any],
) -> Path:
    source_path = project_dir / "source.mp4"
    if not source_path.exists():
        raise FileNotFoundError(f"Source video not found: {source_path}")

    clips_dir = project_dir / "clips"
    clips_dir.mkdir(parents=True, exist_ok=True)

    clip_id = clip["id"]
    start_time = float(clip["start_time"])
    end_time = float(clip["end_time"])
    duration = max(0.5, end_time - start_time)
    framing_mode = clip.get("framing_mode") or "center_crop"
    subtitle_enabled = bool(clip.get("subtitle_enabled", 1))
    _, encoder_args = get_video_encoder_args()
    af_filter = _build_audio_filter(duration)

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
        _render_piped_cv_video(
            source_path=source_path,
            clips_dir=clips_dir,
            output_filename=output_filename,
            start_time=start_time,
            end_time=end_time,
            duration=duration,
            mode=framing_mode,
            ass_filename=ass_filename if has_subtitles else None,
            encoder_args=encoder_args,
        )
    elif framing_mode == "fit_blur":
        post_filters: list[str] = ["fps=30"]
        if has_subtitles:
            post_filters.append(f"ass={ass_filename}")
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
                "-af",
                af_filter,
                *encoder_args,
                "-pix_fmt",
                "yuv420p",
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
                "-af",
                af_filter,
                *encoder_args,
                "-pix_fmt",
                "yuv420p",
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
