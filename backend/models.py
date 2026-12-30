from typing import Literal
from pydantic import BaseModel, Field, field_validator


FramingMode = Literal["center_crop", "auto_track", "fit_blur", "split_screen"]
SubtitlePreset = Literal["hormozi_bold", "clean_minimal", "neon_pop"]
SubtitlePosition = Literal["bottom", "center"]
GeminiModel = Literal["gemini-3.5-flash-lite", "gemini-3.5-flash"]


class ProjectCreateRequest(BaseModel):
    youtube_url: str = Field(..., min_length=10)
    language: str = Field(default="auto", max_length=16)
    num_clips: int = Field(default=5, ge=1, le=15)
    min_duration: int = Field(default=30, ge=10, le=180)
    max_duration: int = Field(default=60, ge=15, le=300)
    default_framing: FramingMode = Field(default="auto_track")
    gemini_model: GeminiModel = Field(default="gemini-3.5-flash-lite")

    @field_validator("youtube_url")
    @classmethod
    def validate_url(cls, value: str) -> str:
        cleaned = value.strip()
        if not (cleaned.startswith("http://") or cleaned.startswith("https://")):
            raise ValueError("URL must start with http:// or https://")
        return cleaned

    @field_validator("max_duration")
    @classmethod
    def validate_durations(cls, value: int, info) -> int:
        min_dur = info.data.get("min_duration", 30)
        if value <= min_dur:
            raise ValueError("max_duration must be greater than min_duration")
        return value


class WordItem(BaseModel):
    word: str
    start: float = Field(..., ge=0.0)
    end: float = Field(..., ge=0.0)


class ClipUpdateRequest(BaseModel):
    title: str | None = Field(default=None, min_length=1, max_length=200)
    start_time: float | None = Field(default=None, ge=0.0)
    end_time: float | None = Field(default=None, gt=0.0)
    framing_mode: FramingMode | None = None
    subtitle_enabled: bool | None = None
    subtitle_preset: SubtitlePreset | None = None
    subtitle_position: SubtitlePosition | None = None
    subtitle_font_size: int | None = Field(default=None, ge=28, le=120)
    subtitle_font: str | None = Field(default=None, max_length=60)
    subtitle_highlight_color: str | None = Field(default=None, max_length=16)
    jump_cut_enabled: bool | None = None
    social_caption: str | None = Field(default=None, max_length=600)
    hashtags: list[str] | None = None
    custom_words: list[WordItem] | None = None
    reset_custom_words: bool | None = None


class BatchRenderRequest(BaseModel):
    clip_ids: list[str] = Field(..., min_length=1)


class CuratedClip(BaseModel):
    title: str = Field(..., description="Catchy hook title in the video's language")
    start_time: float = Field(..., description="Clip start time in seconds")
    end_time: float = Field(..., description="Clip end time in seconds")
    virality_score: int = Field(..., ge=0, le=100, description="Virality potential from 0 to 100")
    hook_reason: str = Field(..., description="Concise reason why this clip works as a short")
    social_caption: str = Field(
        default="",
        description="Ready-to-post 1-2 sentence TikTok/Reels/Shorts caption in the transcript language",
    )
    hashtags: list[str] = Field(
        default_factory=list,
        description="4 to 6 relevant hashtags for TikTok/Reels/Shorts (e.g. #podcast, #tips)",
    )


class CuratedClipsResponse(BaseModel):
    clips: list[CuratedClip]
