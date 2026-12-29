<div align="center">

# ClipForge

**Local-first AI Auto-Clipper untuk YouTube & Video Lokal ke Format Vertikal 9:16 (TikTok, Reels, Shorts)**

[![CI](https://github.com/kelvinherdian/clipforge/actions/workflows/ci.yml/badge.svg)](https://github.com/kelvinherdian/clipforge/actions/workflows/ci.yml)
![License: MIT](https://img.shields.io/badge/License-MIT-22C55E?style=flat-square)
![Python](https://img.shields.io/badge/Python-3.12-3776AB?style=flat-square&logo=python&logoColor=white)
![FastAPI](https://img.shields.io/badge/FastAPI-Backend-009688?style=flat-square&logo=fastapi&logoColor=white)
![React](https://img.shields.io/badge/React-19-61DAFB?style=flat-square&logo=react&logoColor=black)
![TypeScript](https://img.shields.io/badge/TypeScript-5.7-3178C6?style=flat-square&logo=typescript&logoColor=white)
![Tailwind CSS](https://img.shields.io/badge/Tailwind_CSS-v4-06B6D4?style=flat-square&logo=tailwindcss&logoColor=white)
![FFmpeg](https://img.shields.io/badge/FFmpeg-9:16_Render-007808?style=flat-square&logo=ffmpeg&logoColor=white)
![Gemini](https://img.shields.io/badge/Gemini_API-2.5_Flash-4285F4?style=flat-square&logo=googlegemini&logoColor=white)
![GitHub Actions](https://img.shields.io/badge/GitHub_Actions-CI-2088FF?style=flat-square&logo=githubactions&logoColor=white)
![Windows](https://img.shields.io/badge/Platform-Windows_10%2F11-0078D6?style=flat-square&logo=windows&logoColor=white)

</div>

---

**ClipForge** mengubah video YouTube panjang maupun file video lokal menjadi kumpulan klip pendek vertikal **1080x1920 (9:16)** secara otomatis di PC Windows kamu. Proses download video, transkripsi kata per kata, pelacakan wajah pembicara, dan rendering FFmpeg berjalan penuh secara lokal, sementara pemilihan momen viral menggunakan **Gemini API Free Tier** (hanya mengirim teks transkrip, bukan file video mentah).

---

## Arsitektur Pipeline

```mermaid
flowchart LR
    A[YouTube URL / Video Lokal] --> B[yt-dlp / Upload\n1080p MP4]
    B --> C[faster-whisper\nWord Timestamps + VAD]
    C --> D[Gemini 2.5 Flash\nStructured JSON Curation]
    D --> E[SQLite + React UI\nVirality Score & Editor]
    E --> F[ASS Karaoke Generator\n3 Style Presets]
    E --> G[OpenCV + MediaPipe\nAuto-Track / Split / Blur / Crop]
    F --> H[FFmpeg NVENC / x264\n1080x1920 30fps MP4 + ZIP]
    G --> H
```

---

## Detail Tech Stack

### Backend & Media Pipeline (`backend/`)

| Layer | Teknologi | Peran di Sistem |
| :--- | :--- | :--- |
| **Runtime** | Python 3.12 | Virtual environment terisolasi di `backend/venv` |
| **Web Framework** | FastAPI + Uvicorn | REST API, CORS, multipart upload (`python-multipart`), `BackgroundTasks` non-blocking, dan HTTP `Range` (`206`) streaming |
| **Validasi & Schema** | Pydantic v2 | Validasi payload request/response dan `response_schema` JSON ketat untuk output Gemini |
| **Database** | SQLite (`data/database.db`) | Penyimpanan lokal tabel `projects` & `clips` dengan `PRAGMA foreign_keys = ON` (`ON DELETE CASCADE`) dan migrasi otomatis |
| **Video Downloader** | `yt-dlp` | Mengunduh stream terbaik <=1080p MP4 + audio M4A dengan progress hook real-time (0-25%) |
| **Speech-to-Text** | `faster-whisper` (`ctranslate2`) | Transkripsi lokal dengan `vad_filter=True` & `word_timestamps=True`; auto-detect GPU CUDA (`float16`) atau CPU (`int8`) |
| **AI Viral Curator** | `google-genai` (`gemini-2.5-flash`) | Menilai transkrip ber-timestamp untuk memilih klip berdurasi target lengkap dengan hook title, alasan, dan `virality_score` (0-100) |
| **Computer Vision** | MediaPipe + OpenCV + NumPy | Deteksi wajah pembicara per frame dengan Exponential Moving Average (`alpha=0.08`) + deadzone agar kamera stabil |
| **Subtitle Engine** | Custom `.ass` Generator | Mengonversi word timestamps ke format Advanced SubStation Alpha (3-4 kata per baris, active-word karaoke highlight) |
| **Video Renderer** | FFmpeg (`h264_nvenc` / `libx264` + `aac`) | Auto-detect GPU NVIDIA NVENC (`-preset p4 -cq 20`) atau fallback CPU `libx264` (`-preset fast -crf 20`), 1080x1920 30fps, burn-in `.ass`, dan watermark teks opsional |

### Frontend Studio UI (`frontend/`)

| Layer | Teknologi | Peran di Sistem |
| :--- | :--- | :--- |
| **UI Library** | React 19 + TypeScript 5.7 | Antarmuka SPA dengan strict typing penuh |
| **Build Tool** | Vite 6 | Dev server cepat dengan proxy `/api` dan `/health` ke FastAPI port `8000` |
| **Styling** | Tailwind CSS v4 (`@tailwindcss/vite`) | Dark Mode studio (`zinc-950`/`zinc-900`), aksen `violet`/`emerald`, kontras WCAG AA |
| **Routing** | React Router v7 | 3 halaman utama: `Home`, `ProjectDetail`, dan `ClipEditor` |
| **Tipografi & Ikon** | Plus Jakarta Sans + `lucide-react` | `tabular-nums` untuk timecode & progress, aksesibilitas keyboard & `aria-label` |

### DevOps & Continuous Integration

| Layer | Teknologi | Peran di Sistem |
| :--- | :--- | :--- |
| **CI Pipeline** | GitHub Actions (`.github/workflows/ci.yml`) | Otomatis menjalankan `npm ci && npm run build` (TypeScript + Vite) dan `python -m compileall backend` di setiap push & PR ke `main` |
| **Windows Scripts** | Batch (`install_tools_windows.bat`, `setup.bat`, `start.bat`) | Instalasi dependency via `winget`, setup `venv` + `npm`, dan launcher 1-klik Backend & Frontend |
| **Git Hygiene** | `.gitignore` + `.gitattributes` | Menjaga konsistensi line ending (`LF` kode / `CRLF` `.bat`) serta melindungi `.env` dan folder `data/` |

---

## Fitur Utama

### 1. Mode Framing 9:16
| Mode | Cara Kerja | Cocok Untuk |
| :--- | :--- | :--- |
| **`auto_track`** | MediaPipe + OpenCV melacak pusat wajah pembicara dengan EMA smoothing + deadzone | Video talking-head, vlog, presentasi |
| **`center_crop`** | Potong cepat 9:16 langsung dari tengah frame via FFmpeg | Video dengan subjek tetap di tengah |
| **`fit_blur`** | Video 16:9 utuh ditaruh di tengah di atas latar belakang 9:16 `boxblur=20:5` | Tutorial layar, gaming, slide presentasi |
| **`split_screen`** | Deteksi pembicara kiri & kanan lalu ditumpuk vertikal (2x `1080x960`) | Podcast 2 orang dan wawancara |

### 2. Preset Subtitle Karaoke (`.ass`)
- **`hormozi_bold`** : Huruf kapital tebal (`Arial Black`), kata aktif kuning terang, outline hitam tebal, posisi bawah/tengah.
- **`clean_minimal`** : Huruf campuran rapi (`Arial`), highlight cyan lembut, outline halus untuk gaya dokumenter/edukasi.
- **`neon_pop`** : Huruf kapital dengan kata aktif hijau neon dan efek scale pop (`\fscx110\fscy110`).

### 3. Clip Editor 2 Kolom, Upload Lokal, Resume Pipeline & Export ZIP
- **Upload Video Lokal:** Selain YouTube URL, unggah langsung file lokal (`MP4`, `MOV`, `MKV`, `WEBM`) untuk rekaman podcast, Zoom, atau OBS.
- **Resume / Retry Pipeline:** Jika proses terhenti karena error koneksi atau rate-limit Gemini, tombol **Resume Pipeline** melanjutkan langsung dari tahap terakhir tanpa download atau transkripsi ulang.
- **Clip Editor & Watermark:** Trim `Start`/`End` presisi `0.1` detik, edit typo transkrip langsung per kata, dan tambahkan teks watermark opsional di sudut kanan atas video.
- **Batch Render & Download All ZIP:** Pilih banyak klip sekaligus untuk **Render All Selected**, lalu unduh semua hasil render sekaligus lewat tombol **Download All ZIP**.

---

## Quick Start (Windows 10/11)

### Prasyarat
- **Python 3.12+**
- **Node.js LTS**
- **FFmpeg**
- **Gemini API Key** gratis dari [Google AI Studio](https://aistudio.google.com/)

> Belum punya Python, Node.js, atau FFmpeg? Jalankan `install_tools_windows.bat` untuk instalasi otomatis via `winget`.

### Langkah Instalasi

1. **Clone repository**
   ```powershell
   git clone https://github.com/kelvinherdian/clipforge.git
   cd clipforge
   ```

2. **Jalankan setup sekali di awal**
   ```bat
   setup.bat
   ```
   Otomatis membuat `backend\venv`, menginstal `requirements.txt`, menjalankan `npm install` di `frontend\`, dan menyalin `.env.example` ke `.env`.

3. **Konfigurasi `.env`**
   Buka file `.env` di root proyek dan masukkan `GEMINI_API_KEY` kamu:

   | Variabel | Default | Keterangan |
   | :--- | :--- | :--- |
   | `GEMINI_API_KEY` | *(wajib diisi)* | API key dari Google AI Studio |
   | `GEMINI_MODEL` | `gemini-2.5-flash` | Model Gemini untuk kurasi klip |
   | `WHISPER_MODEL` | `small` | CPU: `tiny`/`base`/`small` \| GPU NVIDIA: `medium`/`large-v3` |
   | `WHISPER_DEVICE` | `auto` | `auto` (deteksi CUDA otomatis), `cuda`, atau `cpu` |

4. **Jalankan aplikasi**
   Klik dua kali `start.bat`:
   - **Backend API:** `http://localhost:8000` (health check: `http://localhost:8000/health`)
   - **Web App UI:** `http://localhost:5173` (terbuka otomatis di browser)

> **Akses Wi-Fi Lokal:** Backend berjalan pada `--host 0.0.0.0` dan Vite pada `--host`, sehingga UI bisa diakses dari HP atau laptop lain di jaringan Wi-Fi yang sama lewat IP lokal PC.

---

## Referensi API Utama

| Method | Endpoint | Fungsi |
| :--- | :--- | :--- |
| `GET` | `/health` | Cek status server, `GEMINI_API_KEY`, `ffmpeg`, dan encoder aktif (`h264_nvenc`/`libx264`) |
| `POST` | `/api/projects` | Buat proyek dari YouTube URL & jalankan pipeline background |
| `POST` | `/api/projects/upload` | Unggah video lokal (`multipart/form-data`) & langsung jalankan transkripsi + kurasi |
| `POST` | `/api/projects/{id}/retry` | Lanjutkan pipeline dari tahap terakhir yang gagal (skip download/transkripsi yang sudah selesai) |
| `GET` | `/api/projects` | Ambil daftar semua proyek terbaru beserta jumlah klip |
| `GET` | `/api/projects/{id}` | Detail proyek, progress live (`0-100%`), dan daftar klip |
| `DELETE` | `/api/projects/{id}` | Hapus proyek dari SQLite beserta seluruh folder medianya di `data/` |
| `GET` | `/api/projects/{id}/source-video` | Stream `source.mp4` dengan dukungan HTTP `Range` (`206`) |
| `GET` | `/api/projects/{id}/download-zip` | Unduh seluruh klip yang sudah selesai dirender dalam 1 file `.zip` |
| `GET` | `/api/clips/{id}` | Detail klip + daftar kata ber-timestamp untuk Clip Editor |
| `PATCH` | `/api/clips/{id}` | Simpan perubahan judul, trim timestamp, framing, preset subtitle, watermark, dan kata transkrip |
| `POST` | `/api/clips/{id}/render` | Render ulang 1 klip di background |
| `POST` | `/api/projects/{id}/render-batch` | Antrekan batch render beberapa klip sekaligus secara berurutan |
| `GET` | `/api/clips/{id}/video` | Stream klip MP4 hasil render dengan HTTP `Range` (`206`) |
| `GET` | `/api/clips/{id}/download` | Unduh klip MP4 dengan nama file bersih (`Content-Disposition: attachment`) |

---

## Struktur Direktori

```text
clipforge/
├── .github/workflows/ci.yml   # GitHub Actions CI (frontend build & Python syntax check)
├── backend/
│   ├── main.py                # FastAPI app, routes, HTTP Range streaming, background tasks
│   ├── config.py              # Loader .env dan deteksi path FFmpeg Windows
│   ├── database.py            # SQLite schema & CRUD (data/database.db)
│   ├── models.py              # Pydantic request/response & Gemini JSON schema
│   ├── requirements.txt       # Daftar dependency Python
│   └── services/
│       ├── downloader.py      # yt-dlp wrapper dengan progress hook
│       ├── transcriber.py     # faster-whisper word-level transcription
│       ├── ai_curator.py      # Gemini structured viral clip curation
│       ├── subtitle_ass.py    # Karaoke .ass subtitle generator (3 presets)
│       └── renderer.py        # FFmpeg + MediaPipe/OpenCV 9:16 renderer (4 modes)
├── frontend/
│   ├── index.html
│   ├── package.json
│   ├── vite.config.ts
│   └── src/
│       ├── api/client.ts      # Typed API client & helper format waktu
│       ├── pages/             # Home.tsx, ProjectDetail.tsx, ClipEditor.tsx
│       └── components/        # ClipCard.tsx, ProgressStepper.tsx, ViralityBadge.tsx
├── docs/BLUEPRINT.md          # Spesifikasi arsitektur, skema DB, dan kontrak API
├── .env.example               # Template konfigurasi environment
├── .gitattributes             # Konsistensi line ending lintas platform
├── LICENSE                    # MIT License
├── install_tools_windows.bat  # Auto-install Python, Node.js, FFmpeg via winget
├── setup.bat                  # Setup environment lokal (venv + npm + .env)
└── start.bat                  # Launcher 1-klik Backend + Frontend
```

---

## Lisensi

Dirilis di bawah lisensi **MIT**. Lihat file [LICENSE](LICENSE) untuk detail lengkap.
