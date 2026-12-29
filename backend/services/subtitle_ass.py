import json
from pathlib import Path
from typing import Any


PRESET_CONFIGS: dict[str, dict[str, Any]] = {
    "hormozi_bold": {
        "font": "Arial Black",
        "uppercase": True,
        "base_color": "&H00FFFFFF",
        "active_color": "&H0000FFFF",  # Bright yellow in ASS BGR
        "outline_color": "&H00000000",
        "outline": 5,
        "shadow": 2,
        "bold": -1,
        "margin_v_bottom": 320,
        "margin_v_center": 780,
        "scale_pop": False,
    },
    "clean_minimal": {
        "font": "Arial",
        "uppercase": False,
        "base_color": "&H00FFFFFF",
        "active_color": "&H00FFE66D",  # Soft cyan in ASS BGR
        "outline_color": "&H0018181B",
        "outline": 3,
        "shadow": 1,
        "bold": -1,
        "margin_v_bottom": 220,
        "margin_v_center": 780,
        "scale_pop": False,
    },
    "neon_pop": {
        "font": "Arial Black",
        "uppercase": True,
        "base_color": "&H00FFFFFF",
        "active_color": "&H0088FF00",  # Neon green in ASS BGR
        "outline_color": "&H00000000",
        "outline": 5,
        "shadow": 2,
        "bold": -1,
        "margin_v_bottom": 380,
        "margin_v_center": 820,
        "scale_pop": True,
    },
}


def _format_ass_time(seconds: float) -> str:
    safe = max(0.0, float(seconds))
    total_cs = int(round(safe * 100))
    cs = total_cs % 100
    total_s = total_cs // 100
    s = total_s % 60
    total_m = total_s // 60
    m = total_m % 60
    h = total_m // 60
    return f"{h}:{m:02d}:{s:02d}.{cs:02d}"


def _escape_ass_text(text: str) -> str:
    return text.replace("\\", "\\\\").replace("{", "\\{").replace("}", "\\}").replace("\n", " ")


def extract_clip_words(
    transcript_path: Path,
    start_time: float,
    end_time: float,
    custom_words_json: str | None = None,
) -> list[dict[str, Any]]:
    if custom_words_json:
        try:
            loaded = json.loads(custom_words_json)
            if isinstance(loaded, list):
                return [
                    {
                        "word": str(w.get("word", "")).strip(),
                        "start": float(w.get("start", 0.0)),
                        "end": float(w.get("end", 0.0)),
                    }
                    for w in loaded
                    if str(w.get("word", "")).strip()
                ]
        except json.JSONDecodeError:
            pass

    if not transcript_path.exists():
        return []

    data = json.loads(transcript_path.read_text(encoding="utf-8"))
    words: list[dict[str, Any]] = []
    for seg in data.get("segments", []):
        seg_words = seg.get("words") or []
        for w in seg_words:
            w_start = float(w.get("start", 0.0))
            w_end = float(w.get("end", 0.0))
            if w_end >= start_time and w_start <= end_time:
                text = str(w.get("word", "")).strip()
                if text:
                    words.append({"word": text, "start": w_start, "end": w_end})
    return words


def _chunk_words(words: list[dict[str, Any]], max_words: int = 4, max_chars: int = 22) -> list[list[dict[str, Any]]]:
    chunks: list[list[dict[str, Any]]] = []
    current: list[dict[str, Any]] = []
    current_len = 0

    for item in words:
        w_text = item["word"]
        projected = current_len + (1 if current else 0) + len(w_text)
        if current and (len(current) >= max_words or projected > max_chars):
            chunks.append(current)
            current = [item]
            current_len = len(w_text)
        else:
            current.append(item)
            current_len = projected

    if current:
        chunks.append(current)
    return chunks


def generate_ass_subtitles(
    words: list[dict[str, Any]],
    start_time: float,
    end_time: float,
    output_path: Path,
    preset: str = "hormozi_bold",
    position: str = "bottom",
    font_size: int = 64,
) -> Path:
    cfg = PRESET_CONFIGS.get(preset, PRESET_CONFIGS["hormozi_bold"])
    margin_v = cfg["margin_v_center"] if position == "center" else cfg["margin_v_bottom"]
    alignment = 5 if position == "center" else 2

    shifted: list[dict[str, Any]] = []
    clip_duration = max(0.1, end_time - start_time)

    for w in words:
        w_start = max(0.0, float(w["start"]) - start_time)
        w_end = min(clip_duration, float(w["end"]) - start_time)
        if w_end <= w_start:
            w_end = min(clip_duration, w_start + 0.12)
        if w_start >= clip_duration:
            continue
        text = str(w["word"]).strip()
        if not text:
            continue
        if cfg["uppercase"]:
            text = text.upper()
        shifted.append({"word": _escape_ass_text(text), "start": w_start, "end": w_end})

    header = "\n".join(
        [
            "[Script Info]",
            "Title: ClipForge Karaoke Subtitles",
            "ScriptType: v4.00+",
            "PlayResX: 1080",
            "PlayResY: 1920",
            "WrapStyle: 2",
            "ScaledBorderAndShadow: yes",
            "",
            "[V4+ Styles]",
            "Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, "
            "Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, "
            "Shadow, Alignment, MarginL, MarginR, MarginV, Encoding",
            f"Style: Default,{cfg['font']},{int(font_size)},{cfg['base_color']},{cfg['active_color']},"
            f"{cfg['outline_color']},&H80000000,{cfg['bold']},0,0,0,100,100,0,0,1,{cfg['outline']},"
            f"{cfg['shadow']},{alignment},60,60,{margin_v},1",
            "",
            "[Events]",
            "Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text",
        ]
    )

    events: list[str] = []
    chunks = _chunk_words(shifted, max_words=4, max_chars=22)

    for chunk in chunks:
        for active_idx, active_word in enumerate(chunk):
            ev_start = active_word["start"]
            if active_idx + 1 < len(chunk):
                ev_end = max(active_word["end"], chunk[active_idx + 1]["start"])
            else:
                ev_end = active_word["end"]
            if ev_end <= ev_start:
                ev_end = ev_start + 0.08

            parts: list[str] = []
            for idx, item in enumerate(chunk):
                if idx == active_idx:
                    if cfg["scale_pop"]:
                        parts.append(
                            f"{{\\c{cfg['active_color']}&\\fscx110\\fscy110}}{item['word']}"
                            f"{{\\c{cfg['base_color']}&\\fscx100\\fscy100}}"
                        )
                    else:
                        parts.append(
                            f"{{\\c{cfg['active_color']}&}}{item['word']}{{\\c{cfg['base_color']}&}}"
                        )
                else:
                    parts.append(item["word"])

            line_text = " ".join(parts)
            events.append(
                f"Dialogue: 0,{_format_ass_time(ev_start)},{_format_ass_time(ev_end)},Default,,0,0,0,,{line_text}"
            )

    output_path.parent.mkdir(parents=True, exist_ok=True)
    output_path.write_text(header + "\n" + "\n".join(events) + "\n", encoding="utf-8")
    return output_path
