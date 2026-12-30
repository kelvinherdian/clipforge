import logging
import time
from typing import Any

from google import genai
from google.genai import types

from config import get_gemini_api_key, get_gemini_model, is_api_key_configured
from models import CuratedClipsResponse

logger = logging.getLogger("clipforge.curator")
MODEL_FALLBACK_ORDER = ("gemini-3.5-flash-lite", "gemini-3.5-flash", "gemini-3.1-flash-lite")


def _format_compact_transcript(transcript_data: dict[str, Any]) -> str:
    lines: list[str] = []
    for seg in transcript_data.get("segments", []):
        start = float(seg.get("start", 0.0))
        end = float(seg.get("end", 0.0))
        text = str(seg.get("text", "")).strip()
        if text:
            lines.append(f"[{start:.1f}-{end:.1f}] {text}")
    return "\n".join(lines)


def curate_viral_clips(
    transcript_data: dict[str, Any],
    num_clips: int = 5,
    min_duration: int = 30,
    max_duration: int = 60,
    video_duration: float = 0.0,
    model_name: str | None = None,
) -> list[dict[str, Any]]:
    if not is_api_key_configured():
        raise ValueError(
            "GEMINI_API_KEY is not configured in .env. "
            "Get a free API key at https://aistudio.google.com/ and paste it into .env."
        )

    compact_text = _format_compact_transcript(transcript_data)
    if not compact_text.strip():
        raise ValueError("Transcript is empty; cannot curate clips.")

    detected_lang = str(transcript_data.get("language") or "the transcript's language").strip()
    prompt = (
        "You are an expert short-form video editor for TikTok, Instagram Reels, and YouTube Shorts.\n"
        f"Analyze the timestamped transcript below and select the best {num_clips} viral moments.\n"
        "Rules:\n"
        f"- Each clip must be between {min_duration} and {max_duration} seconds long (unless the video is shorter).\n"
        "- Start each clip with a strong hook in the first 3 seconds.\n"
        "- Pick complete, self-contained narrative arcs with a clear punchline or takeaway.\n"
        "- Never start or end mid-sentence; align timestamps strictly to segment boundaries in the transcript.\n"
        f"- CRITICAL: Write `title`, `hook_reason`, and `social_caption` strictly in the same language as the transcript (detected language: {detected_lang}). "
        "Do not write `hook_reason` or `social_caption` in English if the transcript is in Indonesian or another language.\n"
        "- Include 4 to 6 concise, relevant `hashtags` per clip (e.g. #karir, #ai, #shorts).\n"
        "- Score virality_score realistically from 0 to 100.\n\n"
        "TRANSCRIPT (timestamps in seconds):\n"
        f"{compact_text}"
    )

    client = genai.Client(api_key=get_gemini_api_key())
    selected_model = (model_name or get_gemini_model()).strip() or MODEL_FALLBACK_ORDER[0]
    candidate_models = [selected_model] + [m for m in MODEL_FALLBACK_ORDER if m != selected_model]
    gen_config = types.GenerateContentConfig(
        response_mime_type="application/json",
        response_schema=CuratedClipsResponse,
        temperature=0.4,
    )

    response = None
    last_exc: Exception | None = None
    for idx, candidate in enumerate(candidate_models):
        try:
            response = client.models.generate_content(
                model=candidate,
                contents=prompt,
                config=gen_config,
            )
            if idx > 0:
                logger.info("Gemini curation succeeded via fallback model %s", candidate)
            break
        except Exception as exc:
            last_exc = exc
            err_msg = str(exc).lower()
            is_transient = any(
                token in err_msg for token in ("429", "503", "quota", "unavailable", "resource_exhausted", "overloaded")
            )
            if is_transient and idx + 1 < len(candidate_models):
                logger.warning("Model %s unavailable (%s); falling back to %s", candidate, exc, candidate_models[idx + 1])
                time.sleep(1.5)
                continue
            raise

    if response is None and last_exc is not None:
        raise last_exc

    parsed: CuratedClipsResponse | None = response.parsed
    if parsed is None:
        parsed = CuratedClipsResponse.model_validate_json(response.text)

    max_end = video_duration if video_duration > 0 else float(transcript_data.get("duration") or 0.0)
    if max_end <= 0 and transcript_data.get("segments"):
        max_end = float(transcript_data["segments"][-1].get("end", 0.0))

    all_words: list[tuple[float, float]] = []
    for seg in transcript_data.get("segments", []):
        for w in seg.get("words") or []:
            all_words.append((float(w.get("start", 0.0)), float(w.get("end", 0.0))))

    def _snap_boundaries(raw_start: float, raw_end: float) -> tuple[float, float]:
        if not all_words:
            return raw_start, raw_end
        nearest_start = min(all_words, key=lambda pair: abs(pair[0] - raw_start))[0]
        nearest_end = min(all_words, key=lambda pair: abs(pair[1] - raw_end))[1]
        snapped_start = max(0.0, nearest_start - 0.08) if abs(nearest_start - raw_start) <= 1.5 else raw_start
        snapped_end = nearest_end + 0.15 if abs(nearest_end - raw_end) <= 1.5 else raw_end
        if max_end > 0:
            snapped_end = min(snapped_end, max_end)
        return (snapped_start, snapped_end) if snapped_end > snapped_start + 2.0 else (raw_start, raw_end)

    results: list[dict[str, Any]] = []
    for item in parsed.clips:
        start = max(0.0, float(item.start_time))
        end = float(item.end_time)
        if max_end > 0:
            end = min(end, max_end)
        start, end = _snap_boundaries(start, end)
        if end <= start + 2.0:
            continue
        cleaned_tags: list[str] = []
        for raw_tag in item.hashtags or []:
            tag = str(raw_tag).strip().replace(" ", "")
            if not tag:
                continue
            if not tag.startswith("#"):
                tag = "#" + tag
            if tag not in cleaned_tags:
                cleaned_tags.append(tag)
        results.append(
            {
                "title": item.title.strip(),
                "start_time": round(start, 2),
                "end_time": round(end, 2),
                "virality_score": max(0, min(100, int(item.virality_score))),
                "hook_reason": item.hook_reason.strip(),
                "social_caption": (item.social_caption or "").strip(),
                "hashtags": cleaned_tags[:8],
            }
        )

    if not results:
        raise ValueError("Gemini returned no valid clip timestamps for this transcript.")

    results.sort(key=lambda c: c["virality_score"], reverse=True)
    return results[:num_clips]
