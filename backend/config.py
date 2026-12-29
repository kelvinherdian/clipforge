import os
import shutil
from pathlib import Path
from dotenv import load_dotenv

BASE_DIR = Path(__file__).resolve().parent.parent
ENV_PATH = BASE_DIR / ".env"
load_dotenv(dotenv_path=ENV_PATH)

DATA_DIR = BASE_DIR / "data"
PROJECTS_DIR = DATA_DIR / "projects"
DB_PATH = DATA_DIR / "database.db"

DATA_DIR.mkdir(parents=True, exist_ok=True)
PROJECTS_DIR.mkdir(parents=True, exist_ok=True)


def get_gemini_api_key() -> str:
    load_dotenv(dotenv_path=ENV_PATH, override=True)
    return os.getenv("GEMINI_API_KEY", "").strip()


def is_api_key_configured() -> bool:
    key = get_gemini_api_key()
    return bool(key) and key != "TEMPEL_API_KEY_KAMU_DI_SINI"


def get_gemini_model() -> str:
    load_dotenv(dotenv_path=ENV_PATH, override=True)
    return os.getenv("GEMINI_MODEL", "gemini-3.5-flash-lite").strip() or "gemini-3.5-flash-lite"


def get_whisper_model() -> str:
    load_dotenv(dotenv_path=ENV_PATH, override=True)
    return os.getenv("WHISPER_MODEL", "small").strip() or "small"


def get_whisper_device() -> str:
    load_dotenv(dotenv_path=ENV_PATH, override=True)
    return os.getenv("WHISPER_DEVICE", "auto").strip().lower() or "auto"


def find_ffmpeg() -> str | None:
    found = shutil.which("ffmpeg")
    if found:
        return found

    # Check common WinGet installation paths when PATH has not refreshed yet.
    local_app_data = os.getenv("LOCALAPPDATA", "")
    if local_app_data:
        winget_links = Path(local_app_data) / "Microsoft" / "WinGet" / "Links" / "ffmpeg.exe"
        if winget_links.exists():
            return str(winget_links)
        winget_pkgs = Path(local_app_data) / "Microsoft" / "WinGet" / "Packages"
        if winget_pkgs.exists():
            for match in winget_pkgs.glob("Gyan.FFmpeg*/*/bin/ffmpeg.exe"):
                return str(match)
    return None
