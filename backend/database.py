import sqlite3
from contextlib import contextmanager
from typing import Any

from config import DB_PATH


@contextmanager
def get_db():
    conn = sqlite3.connect(str(DB_PATH), timeout=30.0)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON")
    try:
        yield conn
        conn.commit()
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()


def init_db() -> None:
    with get_db() as conn:
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS projects (
                id TEXT PRIMARY KEY,
                youtube_url TEXT NOT NULL,
                title TEXT,
                duration REAL,
                thumbnail_url TEXT,
                language TEXT DEFAULT 'auto',
                num_clips INTEGER DEFAULT 5,
                min_duration INTEGER DEFAULT 30,
                max_duration INTEGER DEFAULT 60,
                default_framing TEXT DEFAULT 'auto_track',
                watermark_text TEXT DEFAULT '',
                gemini_model TEXT DEFAULT 'gemini-3.5-flash-lite',
                status TEXT DEFAULT 'queued',
                progress INTEGER DEFAULT 0,
                error_message TEXT,
                created_at DATETIME DEFAULT CURRENT_TIMESTAMP
            )
            """
        )
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS clips (
                id TEXT PRIMARY KEY,
                project_id TEXT NOT NULL,
                title TEXT NOT NULL,
                start_time REAL NOT NULL,
                end_time REAL NOT NULL,
                virality_score INTEGER DEFAULT 80,
                hook_reason TEXT,
                framing_mode TEXT DEFAULT 'center_crop',
                subtitle_enabled INTEGER DEFAULT 1,
                subtitle_preset TEXT DEFAULT 'hormozi_bold',
                subtitle_position TEXT DEFAULT 'bottom',
                subtitle_font_size INTEGER DEFAULT 64,
                subtitle_font TEXT DEFAULT '',
                subtitle_highlight_color TEXT DEFAULT '',
                jump_cut_enabled INTEGER DEFAULT 0,
                social_caption TEXT DEFAULT '',
                hashtags_json TEXT DEFAULT '[]',
                custom_words_json TEXT,
                render_status TEXT DEFAULT 'idle',
                output_path TEXT,
                render_error TEXT,
                watermark_text TEXT DEFAULT '',
                FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
            )
            """
        )
        # Non-destructive schema migration for existing SQLite databases.
        project_cols = {row["name"] for row in conn.execute("PRAGMA table_info(projects)").fetchall()}
        if "watermark_text" not in project_cols:
            conn.execute("ALTER TABLE projects ADD COLUMN watermark_text TEXT DEFAULT ''")
        if "gemini_model" not in project_cols:
            conn.execute("ALTER TABLE projects ADD COLUMN gemini_model TEXT DEFAULT 'gemini-3.5-flash-lite'")
        clip_cols = {row["name"] for row in conn.execute("PRAGMA table_info(clips)").fetchall()}
        if "watermark_text" not in clip_cols:
            conn.execute("ALTER TABLE clips ADD COLUMN watermark_text TEXT DEFAULT ''")
        if "subtitle_font" not in clip_cols:
            conn.execute("ALTER TABLE clips ADD COLUMN subtitle_font TEXT DEFAULT ''")
        if "subtitle_highlight_color" not in clip_cols:
            conn.execute("ALTER TABLE clips ADD COLUMN subtitle_highlight_color TEXT DEFAULT ''")
        if "jump_cut_enabled" not in clip_cols:
            conn.execute("ALTER TABLE clips ADD COLUMN jump_cut_enabled INTEGER DEFAULT 0")
        if "social_caption" not in clip_cols:
            conn.execute("ALTER TABLE clips ADD COLUMN social_caption TEXT DEFAULT ''")
        if "hashtags_json" not in clip_cols:
            conn.execute("ALTER TABLE clips ADD COLUMN hashtags_json TEXT DEFAULT '[]'")


def _row_to_dict(row: sqlite3.Row | None) -> dict[str, Any] | None:
    return dict(row) if row is not None else None


def create_project(project_data: dict[str, Any]) -> dict[str, Any]:
    with get_db() as conn:
        conn.execute(
            """
            INSERT INTO projects (
                id, youtube_url, title, duration, language, num_clips, min_duration,
                max_duration, default_framing, watermark_text, gemini_model, status, progress
            )
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                project_data["id"],
                project_data["youtube_url"],
                project_data.get("title"),
                project_data.get("duration"),
                project_data.get("language", "auto"),
                project_data.get("num_clips", 5),
                project_data.get("min_duration", 30),
                project_data.get("max_duration", 60),
                project_data.get("default_framing", "auto_track"),
                project_data.get("watermark_text", ""),
                project_data.get("gemini_model", "gemini-3.5-flash-lite"),
                project_data.get("status", "queued"),
                project_data.get("progress", 0),
            ),
        )
        row = conn.execute("SELECT * FROM projects WHERE id = ?", (project_data["id"],)).fetchone()
        return dict(row)


def list_projects() -> list[dict[str, Any]]:
    with get_db() as conn:
        rows = conn.execute(
            """
            SELECT p.*,
                   (SELECT COUNT(*) FROM clips c WHERE c.project_id = p.id) AS clip_count,
                   (SELECT COUNT(*) FROM clips c WHERE c.project_id = p.id AND c.render_status = 'done') AS rendered_count
            FROM projects p
            ORDER BY p.created_at DESC
            """
        ).fetchall()
        return [dict(r) for r in rows]


def get_project(project_id: str) -> dict[str, Any] | None:
    with get_db() as conn:
        row = conn.execute("SELECT * FROM projects WHERE id = ?", (project_id,)).fetchone()
        return _row_to_dict(row)


def update_project(project_id: str, **fields: Any) -> dict[str, Any] | None:
    if not fields:
        return get_project(project_id)
    cols = ", ".join(f"{k} = ?" for k in fields.keys())
    vals = list(fields.values()) + [project_id]
    with get_db() as conn:
        conn.execute(f"UPDATE projects SET {cols} WHERE id = ?", vals)
        row = conn.execute("SELECT * FROM projects WHERE id = ?", (project_id,)).fetchone()
        return _row_to_dict(row)


def delete_project(project_id: str) -> bool:
    with get_db() as conn:
        cursor = conn.execute("DELETE FROM projects WHERE id = ?", (project_id,))
        return cursor.rowcount > 0


def create_clips(clips: list[dict[str, Any]]) -> list[dict[str, Any]]:
    with get_db() as conn:
        for clip in clips:
            conn.execute(
                """
                INSERT INTO clips (
                    id, project_id, title, start_time, end_time,
                    virality_score, hook_reason, framing_mode,
                    subtitle_enabled, subtitle_preset, subtitle_position,
                    subtitle_font_size, subtitle_font, subtitle_highlight_color,
                    jump_cut_enabled, social_caption, hashtags_json,
                    watermark_text, render_status
                )
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    clip["id"],
                    clip["project_id"],
                    clip["title"],
                    clip["start_time"],
                    clip["end_time"],
                    clip.get("virality_score", 80),
                    clip.get("hook_reason", ""),
                    clip.get("framing_mode", "center_crop"),
                    clip.get("subtitle_enabled", 1),
                    clip.get("subtitle_preset", "hormozi_bold"),
                    clip.get("subtitle_position", "bottom"),
                    clip.get("subtitle_font_size", 64),
                    clip.get("subtitle_font", ""),
                    clip.get("subtitle_highlight_color", ""),
                    clip.get("jump_cut_enabled", 0),
                    clip.get("social_caption", ""),
                    clip.get("hashtags_json", "[]"),
                    clip.get("watermark_text", ""),
                    clip.get("render_status", "idle"),
                ),
            )
    return clips


def delete_clips_by_project(project_id: str) -> None:
    with get_db() as conn:
        conn.execute("DELETE FROM clips WHERE project_id = ?", (project_id,))


def recover_interrupted_jobs() -> None:
    """Marks mid-flight projects/clips left over from an abrupt server shutdown so they can resume cleanly."""
    with get_db() as conn:
        conn.execute(
            """
            UPDATE projects
            SET status = 'error',
                error_message = 'Interrupted by server restart. Click Resume Pipeline to continue.'
            WHERE status IN ('queued', 'downloading', 'transcribing', 'analyzing')
            """
        )
        conn.execute(
            """
            UPDATE clips
            SET render_status = 'idle',
                render_error = NULL
            WHERE render_status = 'rendering'
            """
        )


def get_clips_by_project(project_id: str) -> list[dict[str, Any]]:
    with get_db() as conn:
        rows = conn.execute(
            "SELECT * FROM clips WHERE project_id = ? ORDER BY virality_score DESC, start_time ASC",
            (project_id,),
        ).fetchall()
        return [dict(r) for r in rows]


def get_clip(clip_id: str) -> dict[str, Any] | None:
    with get_db() as conn:
        row = conn.execute("SELECT * FROM clips WHERE id = ?", (clip_id,)).fetchone()
        return _row_to_dict(row)


def update_clip(clip_id: str, **fields: Any) -> dict[str, Any] | None:
    if not fields:
        return get_clip(clip_id)
    cols = ", ".join(f"{k} = ?" for k in fields.keys())
    vals = list(fields.values()) + [clip_id]
    with get_db() as conn:
        conn.execute(f"UPDATE clips SET {cols} WHERE id = ?", vals)
        row = conn.execute("SELECT * FROM clips WHERE id = ?", (clip_id,)).fetchone()
        return _row_to_dict(row)
