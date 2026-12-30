<div align="center">

# ClipForge

**Local-first AI Auto-Clipper for YouTube & Local Videos to 9:16 Vertical Shorts (TikTok, Reels, YouTube Shorts)**

[![CI](https://github.com/kelvinherdian/clipforge/actions/workflows/ci.yml/badge.svg)](https://github.com/kelvinherdian/clipforge/actions/workflows/ci.yml)
![License: MIT](https://img.shields.io/badge/License-MIT-22C55E?style=flat-square)
![Python](https://img.shields.io/badge/Python-3.12-3776AB?style=flat-square&logo=python&logoColor=white)
![FastAPI](https://img.shields.io/badge/FastAPI-Backend-009688?style=flat-square&logo=fastapi&logoColor=white)
![React](https://img.shields.io/badge/React-19-61DAFB?style=flat-square&logo=react&logoColor=black)
![TypeScript](https://img.shields.io/badge/TypeScript-5.7-3178C6?style=flat-square&logo=typescript&logoColor=white)
![Tailwind CSS](https://img.shields.io/badge/Tailwind_CSS-v4-06B6D4?style=flat-square&logo=tailwindcss&logoColor=white)
![FFmpeg](https://img.shields.io/badge/FFmpeg-9:16_Render-007808?style=flat-square&logo=ffmpeg&logoColor=white)
![Gemini](https://img.shields.io/badge/Gemini_API-3.5_Flash_%2F_Lite-4285F4?style=flat-square&logo=googlegemini&logoColor=white)
![GitHub Actions](https://img.shields.io/badge/GitHub_Actions-CI-2088FF?style=flat-square&logo=githubactions&logoColor=white)
![Windows](https://img.shields.io/badge/Platform-Windows_10%2F11-0078D6?style=flat-square&logo=windows&logoColor=white)

</div>

---

**ClipForge** turns long-form YouTube videos and local recordings into ready-to-post **1080x1920 (9:16)** vertical short clips on your Windows PC. Video downloading, word-level transcription, speaker face tracking, karaoke subtitle generation, and FFmpeg rendering all run locally, while viral moment selection uses the **Gemini API Free Tier** (sending only timestamped transcript text, never raw video files).

---

## Interface Preview

![ClipForge Home Interface](preview.png)

---

## Pipeline Architecture

```mermaid
flowchart LR
    A[YouTube URL / Local Video] --> B[yt-dlp / Upload\n1080p MP4]
    B --> C[faster-whisper\nWord Timestamps + VAD]
    C --> D[Gemini 3.5 Flash / Flash-Lite\nStructured JSON Curation]
    D --> E[SQLite + React UI\nVirality Score & Editor]
    E --> F[ASS Karaoke Generator\n3 Style Presets]
    E --> G[OpenCV + MediaPipe\nAuto-Track / Split / Blur / Crop]
    F --> H[FFmpeg NVENC / x264\n1080x1920 30fps MP4 + ZIP]
    G --> H
```

---

## Tech Stack

### Backend & Media Pipeline (`backend/`)

| Layer | Technology | Role |
| :--- | :--- | :--- |
| **Runtime** | Python 3.12 | Isolated virtual environment in `backend/venv` |
| **Web Framework** | FastAPI + Uvicorn | REST API, CORS, multipart uploads (`python-multipart`), non-blocking `BackgroundTasks`, and HTTP `Range` (`206`) video streaming |
| **Validation & Schema** | Pydantic v2 | Request/response validation and strict JSON `response_schema` for Gemini outputs |
| **Database** | SQLite (`data/database.db`) | Local `projects` and `clips` tables with `PRAGMA foreign_keys = ON` (`ON DELETE CASCADE`) and automatic schema migrations |
| **Video Downloader** | `yt-dlp` | Downloads best <=1080p MP4 + M4A audio streams with real-time progress hooks (0-25%) |
| **Speech-to-Text** | `faster-whisper` (`ctranslate2`) | Local transcription with `vad_filter=True` and `word_timestamps=True`; auto-detects NVIDIA CUDA (`float16`) or falls back to CPU (`int8`) |
| **Viral Curation** | `google-genai` (`gemini-3.5-flash-lite` / `gemini-3.5-flash`) | Selectable per project in UI with automatic Flash-Lite fallback on quota/rate-limit errors; structured JSON output with hook titles and `virality_score` (0-100) |
| **Computer Vision** | MediaPipe + OpenCV + NumPy | Per-frame speaker face detection with Exponential Moving Average (`alpha=0.08`) and deadzone smoothing |
| **Subtitle Engine** | Custom `.ass` Generator | Converts word timestamps into Advanced SubStation Alpha karaoke captions (3-4 words per line with active-word highlighting) |
| **Video Renderer** | FFmpeg (`h264_nvenc` / `libx264` + `aac`) | Auto-detects NVIDIA NVENC (`-preset p4 -cq 20`) or falls back to CPU `libx264` (`-preset fast -crf 20`), 1080x1920 30fps, and `.ass` subtitle burn-in |

### Frontend Studio UI (`frontend/`)

| Layer | Technology | Role |
| :--- | :--- | :--- |
| **UI Library** | React 19 + TypeScript 5.7 | Strictly typed SPA interface |
| **Build Tool** | Vite 6 | Fast dev server with `/api` and `/health` proxied to FastAPI on port `8000` |
| **Styling** | Tailwind CSS v4 (`@tailwindcss/vite`) | Studio dark mode (`zinc-950`/`zinc-900`), violet/emerald accents, WCAG AA verified contrast |
| **Routing** | React Router v7 | Three core views: `Home`, `ProjectDetail`, and `ClipEditor` |
| **Typography & Icons** | Plus Jakarta Sans + `lucide-react` | `tabular-nums` for timecodes and progress readouts, keyboard-accessible controls |

### DevOps & Continuous Integration

| Layer | Technology | Role |
| :--- | :--- | :--- |
| **CI Pipeline** | GitHub Actions (`.github/workflows/ci.yml`) | Runs `npm ci && npm run build` (TypeScript + Vite) and `python -m compileall backend` on every push and pull request to `main` |
| **Windows Scripts** | Batch (`install_tools_windows.bat`, `setup.bat`, `start.bat`) | Automated prerequisite install via `winget`, `venv` + `npm` setup, and 1-click Backend & Frontend launcher |
| **Git Hygiene** | `.gitignore` + `.gitattributes` | Consistent cross-platform line endings (`LF` for source, `CRLF` for `.bat`) while keeping `.env` and `data/` local |

---

## Key Features

### 1. Four 9:16 Framing Modes
| Mode | How It Works | Best For |
| :--- | :--- | :--- |
| **`auto_track`** | MediaPipe + OpenCV tracks the active speaker's face center with EMA smoothing and deadzone stabilization | Talking-head videos, vlogs, presentations |
| **`center_crop`** | Fast 9:16 center crop directly in FFmpeg | Centered single-subject footage |
| **`fit_blur`** | Full 16:9 frame centered over a blurred 9:16 background (`boxblur=20:5`) | Screen recordings, tutorials, gaming, slides |
| **`split_screen`** | Detects left and right speakers and stacks two `1080x960` crops vertically | Two-person podcasts and interviews |

### 2. Dynamic Karaoke Subtitles (`.ass`) with Custom Styling
- **`hormozi_bold`** : Uppercase bold (`Arial Black`), bright yellow active word, heavy black outline, safe-zone bottom or center alignment.
- **`clean_minimal`** : Mixed case (`Arial`), soft cyan active highlight, crisp thin outline for educational or documentary clips.
- **`neon_pop`** : Uppercase bold with neon green active word and scale pop (`\fscx110\fscy110`).
- **Custom Font & Highlight Color:** Override the preset's font family (`Arial Black`, `Impact`, `Segoe UI`, `Verdana`, etc.) and pick any custom active-word hex color directly in the Clip Editor.

### 3. Two-Column Clip Editor, Auto Jump-Cut, Social Captions & ZIP Export
- **Local Video Upload:** Upload local `MP4`, `MOV`, `MKV`, or `WEBM` files directly alongside YouTube URLs.
- **Resumable Pipeline Retry:** If a run fails due to network drops or Gemini rate limits, **Resume Pipeline** skips already-completed download and transcription steps automatically.
- **Auto Jump-Cut (Silence Removal):** Optional toggle per clip that removes pauses longer than `0.65s` and remaps karaoke `.ass` word timestamps so captions stay lip-synced.
- **Auto Social Captions & Hashtags:** Gemini generates ready-to-post TikTok/Reels/Shorts captions and hashtags in the video's language with 1-click copy on every clip card and editor.
- **Clip Editor & Transcript Typos:** Fine-tune `Start`/`End` timestamps at `0.1s` precision with segment playback preview, fix transcript typos word by word, or reset back to original Whisper words.
- **Batch Render & Download All ZIP:** Select multiple clips for sequential background rendering (with `-14 LUFS` loudness normalization) and export every rendered clip in one `.zip` archive.

---

## Quick Start (Windows 10/11)

### Prerequisites
- **Python 3.12+**
- **Node.js LTS**
- **FFmpeg**
- **Gemini API Key** (free tier at [Google AI Studio](https://aistudio.google.com/))

> Missing Python, Node.js, or FFmpeg? Run `install_tools_windows.bat` to install them automatically via `winget`.

### Installation

1. **Clone the repository**
   ```powershell
   git clone https://github.com/kelvinherdian/clipforge.git
   cd clipforge
   ```

2. **Run one-time setup**
   ```bat
   setup.bat
   ```
   This creates `backend\venv`, installs Python dependencies, runs `npm install` in `frontend\`, and copies `.env.example` to `.env`.

3. **Configure `.env`**
   Open `.env` in the project root and paste your `GEMINI_API_KEY`:

   | Variable | Default | Description |
   | :--- | :--- | :--- |
   | `GEMINI_API_KEY` | *(required)* | API key from Google AI Studio |
   | `GEMINI_MODEL` | `gemini-3.5-flash-lite` | Default Gemini model (`gemini-3.5-flash-lite` or `gemini-3.5-flash`, also selectable in UI) |
   | `WHISPER_MODEL` | `small` | CPU: `tiny`/`base`/`small` \| NVIDIA GPU: `medium`/`large-v3` |
   | `WHISPER_DEVICE` | `auto` | `auto` (detects CUDA automatically), `cuda`, or `cpu` |

4. **Launch ClipForge**
   Double-click `start.bat`:
   - **Backend API:** `http://localhost:8000` (health check: `http://localhost:8000/health`)
   - **Web App UI:** `http://localhost:5173` (opens automatically in your default browser)

> **Local Wi-Fi Access:** FastAPI binds to `--host 0.0.0.0` and Vite runs with `--host`, allowing access from phones or other devices on the same local network.

---

## API Reference

| Method | Endpoint | Description |
| :--- | :--- | :--- |
| `GET` | `/health` | Returns server status, `GEMINI_API_KEY` status, `ffmpeg` availability, and active encoder (`h264_nvenc`/`libx264`) |
| `POST` | `/api/projects` | Creates a project from a YouTube URL and starts the background pipeline |
| `POST` | `/api/projects/upload` | Uploads a local video (`multipart/form-data`) and runs transcription + curation |
| `POST` | `/api/projects/{id}/retry` | Resumes a failed pipeline from the last completed stage |
| `GET` | `/api/projects` | Lists all projects ordered newest first with clip counts |
| `GET` | `/api/projects/{id}` | Returns project metadata, live progress (`0-100%`), and clips array |
| `DELETE` | `/api/projects/{id}` | Deletes a project from SQLite and removes its `data/` media folder |
| `GET` | `/api/projects/{id}/source-video` | Streams `source.mp4` with HTTP `Range` (`206`) support |
| `GET` | `/api/projects/{id}/download-zip` | Downloads all rendered clips for a project as a single `.zip` file |
| `GET` | `/api/clips/{id}` | Returns clip details and word-level timestamps for the Clip Editor |
| `PATCH` | `/api/clips/{id}` | Saves updated title, trim timestamps, framing mode, subtitle settings, and edited words |
| `POST` | `/api/clips/{id}/render` | Triggers background rendering for a single clip |
| `POST` | `/api/projects/{id}/render-batch` | Queues sequential background rendering for selected clip IDs |
| `GET` | `/api/clips/{id}/video` | Streams a rendered MP4 clip with HTTP `Range` (`206`) support |
| `GET` | `/api/clips/{id}/download` | Downloads a rendered MP4 clip with a clean filename (`Content-Disposition: attachment`) |

---

## Project Structure

```text
clipforge/
├── .github/workflows/ci.yml   # GitHub Actions CI (frontend build & Python syntax check)
├── backend/
│   ├── main.py                # FastAPI app, routes, HTTP Range streaming, background tasks
│   ├── config.py              # .env loader and Windows FFmpeg path discovery
│   ├── database.py            # SQLite schema, migrations, and CRUD (data/database.db)
│   ├── models.py              # Pydantic request/response & Gemini JSON schemas
│   ├── requirements.txt       # Python dependencies
│   └── services/
│       ├── downloader.py      # yt-dlp wrapper with progress hooks
│       ├── transcriber.py     # faster-whisper word-level transcription
│       ├── ai_curator.py      # Gemini structured viral clip curation
│       ├── subtitle_ass.py    # Karaoke .ass subtitle generator (3 presets)
│       └── renderer.py        # FFmpeg + MediaPipe/OpenCV 9:16 renderer (4 modes)
├── frontend/
│   ├── index.html
│   ├── package.json
│   ├── vite.config.ts
│   └── src/
│       ├── api/client.ts      # Typed API client & time formatting helpers
│       ├── pages/             # Home.tsx, ProjectDetail.tsx, ClipEditor.tsx
│       └── components/        # ClipCard.tsx, ProgressStepper.tsx, ViralityBadge.tsx
├── preview.png                # Interface preview screenshot
├── .env.example               # Environment configuration template
├── .gitattributes             # Cross-platform line ending rules
├── LICENSE                    # MIT License
├── install_tools_windows.bat  # Auto-install Python, Node.js, FFmpeg via winget
├── setup.bat                  # One-time local setup (venv + npm + .env)
└── start.bat                  # One-click Backend + Frontend launcher
```

---

## License

Released under the **MIT License**. See [LICENSE](LICENSE) for details.
