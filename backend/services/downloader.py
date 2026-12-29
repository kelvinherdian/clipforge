from pathlib import Path
from typing import Any, Callable

import yt_dlp

from config import find_ffmpeg


def download_youtube_video(
    url: str,
    project_dir: Path,
    progress_cb: Callable[[int], None] | None = None,
) -> dict[str, Any]:
    project_dir.mkdir(parents=True, exist_ok=True)
    output_template = str(project_dir / "source.%(ext)s")
    target_mp4 = project_dir / "source.mp4"

    last_pct = -1

    def _hook(status_dict: dict[str, Any]) -> None:
        nonlocal last_pct
        if not progress_cb:
            return
        if status_dict.get("status") == "downloading":
            total = status_dict.get("total_bytes") or status_dict.get("total_bytes_estimate") or 0
            downloaded = status_dict.get("downloaded_bytes") or 0
            if total > 0:
                pct = min(24, max(1, int((downloaded / total) * 24)))
                if pct != last_pct:
                    last_pct = pct
                    progress_cb(pct)
        elif status_dict.get("status") == "finished":
            if last_pct < 25:
                last_pct = 25
                progress_cb(25)

    ydl_opts: dict[str, Any] = {
        "format": "bestvideo[height<=1080][ext=mp4]+bestaudio[ext=m4a]/best[height<=1080][ext=mp4]/best",
        "merge_output_format": "mp4",
        "outtmpl": output_template,
        "noplaylist": True,
        "quiet": True,
        "no_warnings": True,
        "progress_hooks": [_hook],
    }

    ffmpeg_path = find_ffmpeg()
    if ffmpeg_path:
        ydl_opts["ffmpeg_location"] = str(Path(ffmpeg_path).parent)

    with yt_dlp.YoutubeDL(ydl_opts) as ydl:
        info = ydl.extract_info(url, download=True)

    if not target_mp4.exists():
        # Handle edge case where yt-dlp saved another container extension.
        candidates = [p for p in project_dir.glob("source.*") if p.is_file()]
        if not candidates:
            raise FileNotFoundError("Downloaded video file not found.")
        candidates[0].rename(target_mp4)

    if progress_cb:
        progress_cb(25)

    return {
        "title": info.get("title") or "Untitled Video",
        "duration": float(info.get("duration") or 0.0),
        "thumbnail_url": info.get("thumbnail") or "",
        "video_path": str(target_mp4),
    }
