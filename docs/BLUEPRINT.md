# Technical Blueprint: ClipForge

## 1. Directory Structure
```text
clipforge/
├── .github/workflows/ci.yml  # Automated frontend build & Python syntax CI
├── backend/
│   ├── main.py               # FastAPI app & routes
│   ├── database.py           # SQLite connection & schema
│   ├── models.py             # Pydantic request/response models
│   ├── services/
│   │   ├── downloader.py     # yt-dlp wrapper
│   │   ├── transcriber.py    # faster-whisper word-level transcription
│   │   ├── ai_curator.py     # Gemini API structured viral clip curation
│   │   ├── subtitle_ass.py   # Karaoke .ass subtitle generator
│   │   └── renderer.py       # FFmpeg + MediaPipe/OpenCV 9:16 renderer
│   └── requirements.txt
├── frontend/
│   ├── src/
│   │   ├── api/client.ts     # API client wrapper
│   │   ├── pages/
│   │   │   ├── Home.tsx
│   │   │   ├── ProjectDetail.tsx
│   │   │   └── ClipEditor.tsx
│   │   └── components/
│   │       ├── ClipCard.tsx
│   │       ├── ProgressStepper.tsx
│   │       └── ViralityBadge.tsx
│   └── package.json
├── data/                     # Runtime storage (gitignored)
│   ├── database.db
│   └── projects/{project_id}/
│       ├── source.mp4
│       ├── transcript.json
│       └── clips/
├── docs/BLUEPRINT.md
├── .env
├── setup.bat
└── start.bat
```

## 2. SQLite Schema (`data/database.db`)

### Table `projects`
- `id` TEXT PRIMARY KEY (UUID)
- `youtube_url` TEXT NOT NULL
- `title` TEXT
- `duration` REAL
- `thumbnail_url` TEXT
- `language` TEXT DEFAULT 'auto'
- `num_clips` INTEGER DEFAULT 5
- `min_duration` INTEGER DEFAULT 30
- `max_duration` INTEGER DEFAULT 60
- `default_framing` TEXT DEFAULT 'auto_track'
- `status` TEXT DEFAULT 'queued' (`queued`, `downloading`, `transcribing`, `analyzing`, `ready`, `error`)
- `progress` INTEGER DEFAULT 0
- `error_message` TEXT
- `created_at` DATETIME DEFAULT CURRENT_TIMESTAMP

### Table `clips`
- `id` TEXT PRIMARY KEY (UUID)
- `project_id` TEXT NOT NULL (FK -> projects.id)
- `title` TEXT NOT NULL
- `start_time` REAL NOT NULL
- `end_time` REAL NOT NULL
- `virality_score` INTEGER DEFAULT 80
- `hook_reason` TEXT
- `framing_mode` TEXT DEFAULT 'center_crop' (`center_crop`, `auto_track`, `fit_blur`, `split_screen`)
- `subtitle_enabled` INTEGER DEFAULT 1
- `subtitle_preset` TEXT DEFAULT 'hormozi_bold'
- `subtitle_position` TEXT DEFAULT 'bottom'
- `subtitle_font_size` INTEGER DEFAULT 64
- `custom_words_json` TEXT (nullable; stores user-edited word list)
- `render_status` TEXT DEFAULT 'idle' (`idle`, `rendering`, `done`, `error`)
- `output_path` TEXT
- `render_error` TEXT

## 3. Core FastAPI Endpoints
- `GET  /health` -> `{"status": "ok", "api_key_configured": bool, "ffmpeg_available": bool}`
- `POST /api/projects` -> Create project & start background pipeline
- `GET  /api/projects` -> List all projects (newest first)
- `GET  /api/projects/{project_id}` -> Get project details, live progress, and clips array
- `DELETE /api/projects/{project_id}` -> Delete project DB rows & media folder
- `GET  /api/projects/{project_id}/source-video` -> Stream `source.mp4` with HTTP Range support
- `PATCH /api/clips/{clip_id}` -> Update timestamps, framing, subtitle preset, or edited transcript words
- `POST /api/clips/{clip_id}/render` -> Trigger background render for 1 clip
- `POST /api/projects/{project_id}/render-batch` -> Trigger sequential background render for selected clips
- `GET  /api/clips/{clip_id}/video` -> Stream rendered `.mp4` with HTTP Range support
- `GET  /api/clips/{clip_id}/download` -> Download rendered `.mp4` with clean filename (`Content-Disposition: attachment`)
