import json
import os
import subprocess
from pathlib import Path
from typing import Any, Callable

import ctranslate2
import numpy as np
from faster_whisper import WhisperModel

from config import find_ffmpeg, get_whisper_device, get_whisper_model

_MODEL_CACHE: dict[tuple[str, str, str], WhisperModel] = {}


def _decode_audio_ffmpeg(video_path: Path, sample_rate: int = 16000) -> np.ndarray:
    """Decodes audio to 16kHz mono float32 PCM via FFmpeg to bypass PyAV version incompatibilities."""
    ffmpeg_bin = find_ffmpeg()
    if not ffmpeg_bin:
        raise RuntimeError("FFmpeg not found; cannot decode audio for transcription.")

    cmd = [
        ffmpeg_bin,
        "-nostdin",
        "-threads",
        "0",
        "-i",
        str(video_path),
        "-f",
        "s16le",
        "-ac",
        "1",
        "-acodec",
        "pcm_s16le",
        "-ar",
        str(sample_rate),
        "-",
    ]
    res = subprocess.run(cmd, capture_output=True)
    if res.returncode != 0:
        err = res.stderr.decode("utf-8", errors="ignore")[-800:]
        raise RuntimeError(f"FFmpeg audio decode failed: {err}")
    return np.frombuffer(res.stdout, np.int16).flatten().astype(np.float32) / 32768.0


def _resolve_device_and_compute() -> tuple[str, str]:
    configured = get_whisper_device()
    if configured == "cuda":
        return "cuda", "float16"
    if configured == "cpu":
        return "cpu", "int8"
    if ctranslate2.get_cuda_device_count() > 0:
        return "cuda", "float16"
    return "cpu", "int8"


def _get_whisper_model() -> WhisperModel:
    model_size = get_whisper_model()
    device, compute_type = _resolve_device_and_compute()
    key = (model_size, device, compute_type)
    if key not in _MODEL_CACHE:
        cpu_threads = os.cpu_count() or 4
        _MODEL_CACHE[key] = WhisperModel(
            model_size,
            device=device,
            compute_type=compute_type,
            cpu_threads=cpu_threads,
        )
    return _MODEL_CACHE[key]


def transcribe_video(
    video_path: Path,
    output_json_path: Path,
    language: str = "auto",
    progress_cb: Callable[[int], None] | None = None,
) -> dict[str, Any]:
    model = _get_whisper_model()
    lang_arg = None if not language or language == "auto" else language
    audio_array = _decode_audio_ffmpeg(video_path, sample_rate=16000)

    segments_gen, info = model.transcribe(
        audio_array,
        language=lang_arg,
        beam_size=1,
        vad_filter=True,
        word_timestamps=True,
    )

    total_duration = float(getattr(info, "duration", 0.0) or 0.0)
    segments_out: list[dict[str, Any]] = []
    last_pct = 25

    for idx, seg in enumerate(segments_gen):
        words_list: list[dict[str, Any]] = []
        if seg.words:
            for w in seg.words:
                cleaned = w.word.strip()
                if not cleaned:
                    continue
                words_list.append(
                    {
                        "word": cleaned,
                        "start": round(float(w.start), 3),
                        "end": round(float(w.end), 3),
                    }
                )

        segments_out.append(
            {
                "id": idx,
                "start": round(float(seg.start), 3),
                "end": round(float(seg.end), 3),
                "text": seg.text.strip(),
                "words": words_list,
            }
        )

        if progress_cb and total_duration > 0:
            ratio = min(1.0, float(seg.end) / total_duration)
            pct = 25 + int(ratio * 35)
            if pct > last_pct:
                last_pct = pct
                progress_cb(min(60, pct))

    transcript_data = {
        "language": getattr(info, "language", language or "auto"),
        "duration": total_duration,
        "segments": segments_out,
    }

    output_json_path.write_text(
        json.dumps(transcript_data, ensure_ascii=False, indent=2),
        encoding="utf-8",
    )

    if progress_cb:
        progress_cb(60)

    return transcript_data
