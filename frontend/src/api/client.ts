export type FramingMode = "center_crop" | "auto_track" | "fit_blur" | "split_screen";
export type SubtitlePreset = "hormozi_bold" | "clean_minimal" | "neon_pop";
export type SubtitlePosition = "bottom" | "center";
export type GeminiModel = "gemini-3.5-flash-lite" | "gemini-3.5-flash";
export type ProjectStatus = "queued" | "downloading" | "transcribing" | "analyzing" | "ready" | "error";
export type RenderStatus = "idle" | "rendering" | "done" | "error";

export interface HealthResponse {
  status: string;
  api_key_configured: boolean;
  ffmpeg_available: boolean;
  video_encoder: string | null;
}

export interface WordItem {
  word: string;
  start: number;
  end: number;
}

export interface Clip {
  id: string;
  project_id: string;
  title: string;
  start_time: number;
  end_time: number;
  virality_score: number;
  hook_reason: string | null;
  framing_mode: FramingMode;
  subtitle_enabled: number;
  subtitle_preset: SubtitlePreset;
  subtitle_position: SubtitlePosition;
  subtitle_font_size: number;
  subtitle_font?: string;
  subtitle_highlight_color?: string;
  jump_cut_enabled?: number;
  social_caption?: string;
  hashtags?: string[];
  custom_words_json: string | null;
  render_status: RenderStatus;
  output_path: string | null;
  render_error: string | null;
  transcript_preview?: string;
}

export interface ClipDetail extends Clip {
  words: WordItem[];
  project_title: string | null;
  project_duration: number | null;
}

export interface ProjectSummary {
  id: string;
  youtube_url: string;
  title: string | null;
  duration: number | null;
  thumbnail_url: string | null;
  language: string;
  num_clips: number;
  min_duration: number;
  max_duration: number;
  default_framing: FramingMode;
  gemini_model?: GeminiModel;
  status: ProjectStatus;
  progress: number;
  error_message: string | null;
  created_at: string;
  clip_count?: number;
  rendered_count?: number;
}

export interface ProjectDetail extends ProjectSummary {
  clips: Clip[];
}

export interface CreateProjectPayload {
  youtube_url: string;
  language: string;
  num_clips: number;
  min_duration: number;
  max_duration: number;
  default_framing: FramingMode;
  gemini_model?: GeminiModel;
}

export interface UpdateClipPayload {
  title?: string;
  start_time?: number;
  end_time?: number;
  framing_mode?: FramingMode;
  subtitle_enabled?: boolean;
  subtitle_preset?: SubtitlePreset;
  subtitle_position?: SubtitlePosition;
  subtitle_font_size?: number;
  subtitle_font?: string;
  subtitle_highlight_color?: string;
  jump_cut_enabled?: boolean;
  social_caption?: string;
  hashtags?: string[];
  custom_words?: WordItem[];
  reset_custom_words?: boolean;
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, {
    headers: {
      "Content-Type": "application/json",
      ...(init?.headers ?? {}),
    },
    ...init,
  });

  if (!res.ok) {
    let detail = `Request failed (${res.status})`;
    try {
      const body = (await res.json()) as { detail?: string };
      if (body.detail) {
        detail = typeof body.detail === "string" ? body.detail : JSON.stringify(body.detail);
      }
    } catch {
      // Keep status-based fallback message when response body is not JSON.
    }
    throw new Error(detail);
  }

  return (await res.json()) as T;
}

export const api = {
  getHealth: () => request<HealthResponse>("/health"),
  listProjects: () => request<ProjectSummary[]>("/api/projects"),
  createProject: (payload: CreateProjectPayload) =>
    request<ProjectSummary>("/api/projects", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  uploadProject: async (formData: FormData): Promise<ProjectSummary> => {
    const res = await fetch("/api/projects/upload", {
      method: "POST",
      body: formData,
    });
    if (!res.ok) {
      let detail = `Upload failed (${res.status})`;
      try {
        const body = (await res.json()) as { detail?: string };
        if (body.detail) detail = body.detail;
      } catch {
        // Keep status-based fallback message.
      }
      throw new Error(detail);
    }
    return (await res.json()) as ProjectSummary;
  },
  retryProject: (projectId: string) =>
    request<ProjectSummary>(`/api/projects/${projectId}/retry`, {
      method: "POST",
    }),
  getProject: (projectId: string) => request<ProjectDetail>(`/api/projects/${projectId}`),
  deleteProject: (projectId: string) =>
    request<{ deleted: boolean; id: string }>(`/api/projects/${projectId}`, {
      method: "DELETE",
    }),
  getClip: (clipId: string) => request<ClipDetail>(`/api/clips/${clipId}`),
  updateClip: (clipId: string, payload: UpdateClipPayload) =>
    request<Clip>(`/api/clips/${clipId}`, {
      method: "PATCH",
      body: JSON.stringify(payload),
    }),
  renderClip: (clipId: string) =>
    request<Clip>(`/api/clips/${clipId}/render`, {
      method: "POST",
    }),
  renderBatch: (projectId: string, clipIds: string[]) =>
    request<{ queued: string[]; count: number }>(`/api/projects/${projectId}/render-batch`, {
      method: "POST",
      body: JSON.stringify({ clip_ids: clipIds }),
    }),
};

export function getClipVideoUrl(clipId: string, cacheKey?: string): string {
  const base = `/api/clips/${clipId}/video`;
  return cacheKey ? `${base}?v=${encodeURIComponent(cacheKey)}` : base;
}

export function getClipDownloadUrl(clipId: string): string {
  return `/api/clips/${clipId}/download`;
}

export function getSourceVideoUrl(projectId: string): string {
  return `/api/projects/${projectId}/source-video`;
}

export function getProjectZipDownloadUrl(projectId: string): string {
  return `/api/projects/${projectId}/download-zip`;
}

export function formatTime(seconds: number | null | undefined, showTenths = false): string {
  if (seconds == null || Number.isNaN(seconds) || seconds < 0) {
    return showTenths ? "00:00.0" : "00:00";
  }
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  if (showTenths) {
    return `${String(mins).padStart(2, "0")}:${secs.toFixed(1).padStart(4, "0")}`;
  }
  return `${String(mins).padStart(2, "0")}:${String(Math.floor(secs)).padStart(2, "0")}`;
}

export const FRAMING_LABELS: Record<FramingMode, string> = {
  auto_track: "Auto Face-Track",
  center_crop: "Center Crop",
  fit_blur: "Fit Blur",
  split_screen: "Split Screen",
};

export const PRESET_LABELS: Record<SubtitlePreset, string> = {
  hormozi_bold: "Hormozi Bold",
  clean_minimal: "Clean Minimal",
  neon_pop: "Neon Pop",
};

export const GEMINI_MODEL_LABELS: Record<GeminiModel, string> = {
  "gemini-3.5-flash-lite": "Gemini 3.5 Flash-Lite (Fast)",
  "gemini-3.5-flash": "Gemini 3.5 Flash (Best Quality)",
};

export const SUBTITLE_FONT_OPTIONS: { value: string; label: string }[] = [
  { value: "", label: "Preset Default" },
  { value: "Arial Black", label: "Arial Black" },
  { value: "Impact", label: "Impact" },
  { value: "Arial", label: "Arial" },
  { value: "Segoe UI", label: "Segoe UI" },
  { value: "Verdana", label: "Verdana" },
  { value: "Trebuchet MS", label: "Trebuchet MS" },
];

export const HIGHLIGHT_COLOR_SWATCHES: { hex: string; label: string }[] = [
  { hex: "#FFFF00", label: "Yellow" },
  { hex: "#00FF88", label: "Neon Green" },
  { hex: "#38BDF8", label: "Sky Cyan" },
  { hex: "#F472B6", label: "Hot Pink" },
  { hex: "#FB923C", label: "Warm Orange" },
  { hex: "#FFFFFF", label: "Pure White" },
];
