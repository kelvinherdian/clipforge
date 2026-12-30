import json
import logging
import re
import shutil
import tempfile
import uuid
import zipfile
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Any

from fastapi import BackgroundTasks, FastAPI, File, Form, HTTPException, Request, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, StreamingResponse
from starlette.background import BackgroundTask

import database as db
from config import PROJECTS_DIR, find_ffmpeg, is_api_key_configured
from models import BatchRenderRequest, ClipUpdateRequest, FramingMode, GeminiModel, ProjectCreateRequest
from services.ai_curator import curate_viral_clips
from services.downloader import download_youtube_video
from services.renderer import get_video_encoder_args, probe_video_duration, render_clip
from services.subtitle_ass import extract_clip_words
from services.transcriber import transcribe_video

logging.basicConfig(level=logging.INFO, format="%(asctime)s [%(levelname)s] %(message)s")
logger = logging.getLogger("clipforge")


@asynccontextmanager
async def lifespan(_app: FastAPI):
    db.init_db()
    db.recover_interrupted_jobs()
    yield


app = FastAPI(title="ClipForge API", version="2.0.0", lifespan=lifespan)

app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://localhost:5173",
        "http://127.0.0.1:5173",
    ],
    allow_origin_regex=r"^https?://.*$",
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


def _stream_video_with_range(file_path: Path, request: Request) -> StreamingResponse:
    if not file_path.exists():
        raise HTTPException(status_code=404, detail="Video file not found.")

    file_size = file_path.stat().st_size
    range_header = request.headers.get("range")
    chunk_size = 1024 * 1024

    def _iter_file(start: int, end: int):
        with open(file_path, "rb") as f:
            f.seek(start)
            remaining = end - start + 1
            while remaining > 0:
                data = f.read(min(chunk_size, remaining))
                if not data:
                    break
                remaining -= len(data)
                yield data

    if range_header:
        match = re.match(r"bytes=(\d+)-(\d*)", range_header)
        if not match:
            raise HTTPException(status_code=416, detail="Invalid Range header.")
        start = int(match.group(1))
        end = int(match.group(2)) if match.group(2) else min(start + chunk_size * 4 - 1, file_size - 1)
        if start >= file_size or start > end:
            raise HTTPException(status_code=416, detail="Requested range not satisfiable.")
        end = min(end, file_size - 1)
        headers = {
            "Content-Range": f"bytes {start}-{end}/{file_size}",
            "Accept-Ranges": "bytes",
            "Content-Length": str(end - start + 1),
        }
        return StreamingResponse(_iter_file(start, end), status_code=206, headers=headers, media_type="video/mp4")

    headers = {
        "Accept-Ranges": "bytes",
        "Content-Length": str(file_size),
    }
    return StreamingResponse(_iter_file(0, file_size - 1), status_code=200, headers=headers, media_type="video/mp4")


def _sanitize_filename(title: str) -> str:
    cleaned = re.sub(r"[^a-zA-Z0-9\s_-]+", "", title).strip()
    cleaned = re.sub(r"\s+", "_", cleaned)
    return (cleaned[:60] or "clipforge_clip") + ".mp4"


def _parse_hashtags(raw: str | None) -> list[str]:
    if not raw:
        return []
    try:
        loaded = json.loads(raw)
        if isinstance(loaded, list):
            return [str(x) for x in loaded if str(x).strip()]
    except json.JSONDecodeError:
        pass
    return []


def _enrich_clip(clip: dict[str, Any]) -> dict[str, Any]:
    return {**clip, "hashtags": _parse_hashtags(clip.get("hashtags_json"))}


def _run_project_pipeline(project_id: str) -> None:
    project = db.get_project(project_id)
    if not project:
        return

    project_dir = PROJECTS_DIR / project_id
    project_dir.mkdir(parents=True, exist_ok=True)
    source_path = project_dir / "source.mp4"
    transcript_path = project_dir / "transcript.json"

    try:
        video_duration = float(project.get("duration") or 0.0)

        # Resume cleanly: skip download if source.mp4 already exists from an earlier attempt or upload.
        if source_path.exists() and source_path.stat().st_size > 0:
            if video_duration <= 0:
                video_duration = probe_video_duration(source_path)
                db.update_project(project_id, duration=video_duration)
            db.update_project(project_id, status="transcribing", progress=26, error_message=None)
        else:
            db.update_project(project_id, status="downloading", progress=2, error_message=None)
            meta = download_youtube_video(
                url=project["youtube_url"],
                project_dir=project_dir,
                progress_cb=lambda pct: db.update_project(project_id, progress=pct),
            )
            video_duration = float(meta["duration"] or 0.0)
            db.update_project(
                project_id,
                title=meta["title"],
                duration=video_duration,
                thumbnail_url=meta["thumbnail_url"],
                status="transcribing",
                progress=26,
            )

        # Resume cleanly: reuse transcript.json if transcription already finished before a failure.
        transcript_data: dict[str, Any] | None = None
        if transcript_path.exists() and transcript_path.stat().st_size > 0:
            try:
                loaded = json.loads(transcript_path.read_text(encoding="utf-8"))
                if isinstance(loaded, dict) and loaded.get("segments"):
                    transcript_data = loaded
            except json.JSONDecodeError:
                transcript_data = None

        if transcript_data is None:
            transcript_data = transcribe_video(
                video_path=source_path,
                output_json_path=transcript_path,
                language=project.get("language") or "auto",
                progress_cb=lambda pct: db.update_project(project_id, progress=pct),
            )

        db.update_project(project_id, status="analyzing", progress=65)
        curated = curate_viral_clips(
            transcript_data=transcript_data,
            num_clips=int(project.get("num_clips") or 5),
            min_duration=int(project.get("min_duration") or 30),
            max_duration=int(project.get("max_duration") or 60),
            video_duration=video_duration,
            model_name=project.get("gemini_model"),
        )

        db.update_project(project_id, progress=90)
        db.delete_clips_by_project(project_id)
        default_framing = project.get("default_framing") or "auto_track"
        clips_to_insert: list[dict[str, Any]] = []
        for item in curated:
            clips_to_insert.append(
                {
                    "id": str(uuid.uuid4()),
                    "project_id": project_id,
                    "title": item["title"],
                    "start_time": item["start_time"],
                    "end_time": item["end_time"],
                    "virality_score": item["virality_score"],
                    "hook_reason": item["hook_reason"],
                    "framing_mode": default_framing,
                    "subtitle_enabled": 1,
                    "subtitle_preset": "hormozi_bold",
                    "subtitle_position": "bottom",
                    "subtitle_font_size": 64,
                    "subtitle_font": "",
                    "subtitle_highlight_color": "",
                    "jump_cut_enabled": 0,
                    "social_caption": item.get("social_caption", ""),
                    "hashtags_json": json.dumps(item.get("hashtags", []), ensure_ascii=False),
                    "render_status": "idle",
                }
            )
        db.create_clips(clips_to_insert)
        db.update_project(project_id, status="ready", progress=100, error_message=None)
    except Exception as exc:
        logger.exception("Pipeline failed for project %s", project_id)
        db.update_project(project_id, status="error", error_message=str(exc))


def _run_render_clip(clip_id: str) -> None:
    clip = db.get_clip(clip_id)
    if not clip:
        return

    project_dir = PROJECTS_DIR / clip["project_id"]
    db.update_clip(clip_id, render_status="rendering", render_error=None)
    try:
        output_path = render_clip(project_dir=project_dir, clip=clip)
        db.update_clip(clip_id, render_status="done", output_path=str(output_path), render_error=None)
    except Exception as exc:
        logger.exception("Render failed for clip %s", clip_id)
        db.update_clip(clip_id, render_status="error", render_error=str(exc))


def _run_batch_render(clip_ids: list[str]) -> None:
    for cid in clip_ids:
        _run_render_clip(cid)


@app.get("/health")
def health_check() -> dict[str, Any]:
    ffmpeg_ok = find_ffmpeg() is not None
    encoder_name = get_video_encoder_args()[0] if ffmpeg_ok else None
    return {
        "status": "ok",
        "api_key_configured": is_api_key_configured(),
        "ffmpeg_available": ffmpeg_ok,
        "video_encoder": encoder_name,
    }


@app.post("/api/projects", status_code=201)
def create_project(payload: ProjectCreateRequest, background_tasks: BackgroundTasks) -> dict[str, Any]:
    project_id = str(uuid.uuid4())
    project = db.create_project(
        {
            "id": project_id,
            "youtube_url": payload.youtube_url,
            "language": payload.language,
            "num_clips": payload.num_clips,
            "min_duration": payload.min_duration,
            "max_duration": payload.max_duration,
            "default_framing": payload.default_framing,
            "gemini_model": payload.gemini_model,
            "status": "queued",
            "progress": 0,
        }
    )
    background_tasks.add_task(_run_project_pipeline, project_id)
    return project


@app.post("/api/projects/upload", status_code=201)
async def upload_local_video(
    background_tasks: BackgroundTasks,
    file: UploadFile = File(...),
    language: str = Form("auto"),
    num_clips: int = Form(5),
    min_duration: int = Form(30),
    max_duration: int = Form(60),
    default_framing: FramingMode = Form("auto_track"),
    gemini_model: GeminiModel = Form("gemini-3.5-flash-lite"),
) -> dict[str, Any]:
    if not file.filename:
        raise HTTPException(status_code=400, detail="Video file is required.")
    if max_duration <= min_duration:
        raise HTTPException(status_code=400, detail="max_duration must be greater than min_duration.")

    project_id = str(uuid.uuid4())
    project_dir = PROJECTS_DIR / project_id
    project_dir.mkdir(parents=True, exist_ok=True)
    source_path = project_dir / "source.mp4"

    with open(source_path, "wb") as out_f:
        while chunk := await file.read(1024 * 1024):
            out_f.write(chunk)
    await file.close()

    if source_path.stat().st_size == 0:
        shutil.rmtree(project_dir, ignore_errors=True)
        raise HTTPException(status_code=400, detail="Uploaded file is empty.")

    duration = probe_video_duration(source_path)
    title = Path(file.filename).stem or "Local Video"
    project = db.create_project(
        {
            "id": project_id,
            "youtube_url": f"local://{file.filename}",
            "title": title,
            "duration": duration,
            "language": language,
            "num_clips": max(1, min(15, num_clips)),
            "min_duration": max(10, min(180, min_duration)),
            "max_duration": max(15, min(300, max_duration)),
            "default_framing": default_framing,
            "gemini_model": gemini_model,
            "status": "queued",
            "progress": 25,
        }
    )
    background_tasks.add_task(_run_project_pipeline, project_id)
    return project


@app.post("/api/projects/{project_id}/retry")
def retry_project(project_id: str, background_tasks: BackgroundTasks) -> dict[str, Any]:
    project = db.get_project(project_id)
    if not project:
        raise HTTPException(status_code=404, detail="Project not found.")
    updated = db.update_project(project_id, status="queued", error_message=None)
    background_tasks.add_task(_run_project_pipeline, project_id)
    return updated


@app.get("/api/projects/{project_id}/download-zip")
def download_project_zip(project_id: str):
    project = db.get_project(project_id)
    if not project:
        raise HTTPException(status_code=404, detail="Project not found.")

    clips = db.get_clips_by_project(project_id)
    rendered = [
        c for c in clips if c.get("render_status") == "done" and c.get("output_path") and Path(c["output_path"]).exists()
    ]
    if not rendered:
        raise HTTPException(status_code=404, detail="No rendered clips available for ZIP download.")

    tmp_zip = tempfile.NamedTemporaryFile(delete=False, suffix=".zip")
    tmp_zip_path = Path(tmp_zip.name)
    tmp_zip.close()

    used_names: set[str] = set()
    try:
        with zipfile.ZipFile(tmp_zip_path, mode="w", compression=zipfile.ZIP_STORED) as zf:
            for idx, clip in enumerate(rendered, start=1):
                base_name = _sanitize_filename(f"{idx:02d}_{clip.get('title') or 'clip'}")
                arcname = base_name
                suffix = 2
                while arcname in used_names:
                    arcname = base_name.replace(".mp4", f"_{suffix}.mp4")
                    suffix += 1
                used_names.add(arcname)
                zf.write(Path(clip["output_path"]), arcname=arcname)
    except Exception:
        tmp_zip_path.unlink(missing_ok=True)
        raise

    zip_name = _sanitize_filename(project.get("title") or "clipforge_clips").replace(".mp4", "_clips.zip")
    return FileResponse(
        path=str(tmp_zip_path),
        media_type="application/zip",
        filename=zip_name,
        background=BackgroundTask(tmp_zip_path.unlink, missing_ok=True),
    )


@app.get("/api/projects")
def list_projects() -> list[dict[str, Any]]:
    return db.list_projects()


@app.get("/api/projects/{project_id}")
def get_project(project_id: str) -> dict[str, Any]:
    project = db.get_project(project_id)
    if not project:
        raise HTTPException(status_code=404, detail="Project not found.")
    clips = db.get_clips_by_project(project_id)
    transcript_path = PROJECTS_DIR / project_id / "transcript.json"
    enriched_clips: list[dict[str, Any]] = []
    for clip in clips:
        words = extract_clip_words(
            transcript_path=transcript_path,
            start_time=float(clip["start_time"]),
            end_time=float(clip["end_time"]),
            custom_words_json=clip.get("custom_words_json"),
        )
        preview_words = [w["word"] for w in words[:32]]
        preview = " ".join(preview_words)
        if len(words) > 32:
            preview += "..."
        enriched_clips.append({**_enrich_clip(clip), "transcript_preview": preview})
    return {**project, "clips": enriched_clips}


@app.delete("/api/projects/{project_id}")
def delete_project(project_id: str) -> dict[str, Any]:
    deleted = db.delete_project(project_id)
    if not deleted:
        raise HTTPException(status_code=404, detail="Project not found.")
    project_dir = PROJECTS_DIR / project_id
    if project_dir.exists():
        shutil.rmtree(project_dir, ignore_errors=True)
    return {"deleted": True, "id": project_id}


@app.get("/api/projects/{project_id}/source-video")
def stream_source_video(project_id: str, request: Request):
    project = db.get_project(project_id)
    if not project:
        raise HTTPException(status_code=404, detail="Project not found.")
    source_path = PROJECTS_DIR / project_id / "source.mp4"
    return _stream_video_with_range(source_path, request)


@app.get("/api/clips/{clip_id}")
def get_clip_detail(clip_id: str) -> dict[str, Any]:
    clip = db.get_clip(clip_id)
    if not clip:
        raise HTTPException(status_code=404, detail="Clip not found.")
    project = db.get_project(clip["project_id"])
    transcript_path = PROJECTS_DIR / clip["project_id"] / "transcript.json"
    words = extract_clip_words(
        transcript_path=transcript_path,
        start_time=float(clip["start_time"]),
        end_time=float(clip["end_time"]),
        custom_words_json=clip.get("custom_words_json"),
    )
    return {
        **_enrich_clip(clip),
        "words": words,
        "project_title": project["title"] if project else None,
        "project_duration": project["duration"] if project else None,
    }


@app.patch("/api/clips/{clip_id}")
def patch_clip(clip_id: str, payload: ClipUpdateRequest) -> dict[str, Any]:
    existing = db.get_clip(clip_id)
    if not existing:
        raise HTTPException(status_code=404, detail="Clip not found.")

    updates: dict[str, Any] = {}
    if payload.title is not None:
        updates["title"] = payload.title.strip()
    if payload.start_time is not None:
        updates["start_time"] = round(payload.start_time, 2)
    if payload.end_time is not None:
        updates["end_time"] = round(payload.end_time, 2)

    final_start = updates.get("start_time", existing["start_time"])
    final_end = updates.get("end_time", existing["end_time"])
    if final_end <= final_start + 1.0:
        raise HTTPException(status_code=400, detail="end_time must be at least 1 second after start_time.")

    if payload.framing_mode is not None:
        updates["framing_mode"] = payload.framing_mode
    if payload.subtitle_enabled is not None:
        updates["subtitle_enabled"] = 1 if payload.subtitle_enabled else 0
    if payload.subtitle_preset is not None:
        updates["subtitle_preset"] = payload.subtitle_preset
    if payload.subtitle_position is not None:
        updates["subtitle_position"] = payload.subtitle_position
    if payload.subtitle_font_size is not None:
        updates["subtitle_font_size"] = payload.subtitle_font_size
    if payload.subtitle_font is not None:
        updates["subtitle_font"] = payload.subtitle_font.strip()
    if payload.subtitle_highlight_color is not None:
        updates["subtitle_highlight_color"] = payload.subtitle_highlight_color.strip()
    if payload.jump_cut_enabled is not None:
        updates["jump_cut_enabled"] = 1 if payload.jump_cut_enabled else 0
    if payload.social_caption is not None:
        updates["social_caption"] = payload.social_caption.strip()
    if payload.hashtags is not None:
        cleaned_tags: list[str] = []
        for raw_tag in payload.hashtags:
            tag = raw_tag.strip().replace(" ", "")
            if not tag:
                continue
            if not tag.startswith("#"):
                tag = "#" + tag
            if tag not in cleaned_tags:
                cleaned_tags.append(tag)
        updates["hashtags_json"] = json.dumps(cleaned_tags[:12], ensure_ascii=False)
    if payload.reset_custom_words:
        updates["custom_words_json"] = None
    elif payload.custom_words is not None:
        updates["custom_words_json"] = json.dumps(
            [w.model_dump() for w in payload.custom_words],
            ensure_ascii=False,
        )
    elif payload.start_time is not None or payload.end_time is not None:
        # Clear cached custom words when timestamps shift without an explicit word list.
        updates["custom_words_json"] = None

    updated = db.update_clip(clip_id, **updates)
    return _enrich_clip(updated) if updated else updated


@app.post("/api/clips/{clip_id}/render")
def trigger_clip_render(clip_id: str, background_tasks: BackgroundTasks) -> dict[str, Any]:
    clip = db.get_clip(clip_id)
    if not clip:
        raise HTTPException(status_code=404, detail="Clip not found.")
    updated = db.update_clip(clip_id, render_status="rendering", render_error=None)
    background_tasks.add_task(_run_render_clip, clip_id)
    return updated


@app.post("/api/projects/{project_id}/render-batch")
def trigger_batch_render(
    project_id: str,
    payload: BatchRenderRequest,
    background_tasks: BackgroundTasks,
) -> dict[str, Any]:
    project = db.get_project(project_id)
    if not project:
        raise HTTPException(status_code=404, detail="Project not found.")

    valid_ids: list[str] = []
    for cid in payload.clip_ids:
        clip = db.get_clip(cid)
        if clip and clip["project_id"] == project_id:
            db.update_clip(cid, render_status="rendering", render_error=None)
            valid_ids.append(cid)

    if not valid_ids:
        raise HTTPException(status_code=400, detail="No valid clip IDs found for this project.")

    background_tasks.add_task(_run_batch_render, valid_ids)
    return {"queued": valid_ids, "count": len(valid_ids)}


@app.get("/api/clips/{clip_id}/video")
def stream_rendered_clip(clip_id: str, request: Request):
    clip = db.get_clip(clip_id)
    if not clip or not clip.get("output_path"):
        raise HTTPException(status_code=404, detail="Rendered clip video not available.")
    return _stream_video_with_range(Path(clip["output_path"]), request)


@app.get("/api/clips/{clip_id}/download")
def download_rendered_clip(clip_id: str):
    clip = db.get_clip(clip_id)
    if not clip or not clip.get("output_path"):
        raise HTTPException(status_code=404, detail="Rendered clip video not available.")
    output_path = Path(clip["output_path"])
    if not output_path.exists():
        raise HTTPException(status_code=404, detail="Rendered clip file missing on disk.")
    filename = _sanitize_filename(clip.get("title") or "clipforge_clip")
    return FileResponse(
        path=str(output_path),
        media_type="video/mp4",
        filename=filename,
    )
