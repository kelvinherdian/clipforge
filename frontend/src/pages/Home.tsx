import { useEffect, useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import { ArrowRight, Clock, Film, Loader2, Trash2, AlertCircle, Upload } from "lucide-react";
import {
  FRAMING_LABELS,
  GEMINI_MODEL_LABELS,
  api,
  formatTime,
  type FramingMode,
  type GeminiModel,
  type ProjectSummary,
} from "../api/client";

export function Home() {
  const navigate = useNavigate();

  const [sourceMode, setSourceMode] = useState<"youtube" | "local">("youtube");
  const [youtubeUrl, setYoutubeUrl] = useState("");
  const [localFile, setLocalFile] = useState<File | null>(null);
  const [numClips, setNumClips] = useState(5);
  const [minDuration, setMinDuration] = useState(30);
  const [maxDuration, setMaxDuration] = useState(60);
  const [language, setLanguage] = useState("auto");
  const [defaultFraming, setDefaultFraming] = useState<FramingMode>("auto_track");
  const [watermarkText, setWatermarkText] = useState("");
  const [geminiModel, setGeminiModel] = useState<GeminiModel>("gemini-3.5-flash-lite");

  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const [projects, setProjects] = useState<ProjectSummary[]>([]);
  const [loadingProjects, setLoadingProjects] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  async function fetchProjects() {
    try {
      setLoadError(null);
      const data = await api.listProjects();
      setProjects(data);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : "Failed to load projects.");
    } finally {
      setLoadingProjects(false);
    }
  }

  useEffect(() => {
    void fetchProjects();
  }, []);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setFormError(null);

    if (maxDuration <= minDuration) {
      setFormError("Max duration must be greater than min duration.");
      return;
    }

    if (sourceMode === "youtube") {
      const trimmed = youtubeUrl.trim();
      if (!trimmed.startsWith("http://") && !trimmed.startsWith("https://")) {
        setFormError("Enter a valid YouTube URL starting with https://.");
        return;
      }
      setSubmitting(true);
      try {
        const created = await api.createProject({
          youtube_url: trimmed,
          language,
          num_clips: numClips,
          min_duration: minDuration,
          max_duration: maxDuration,
          default_framing: defaultFraming,
          watermark_text: watermarkText.trim(),
          gemini_model: geminiModel,
        });
        navigate(`/projects/${created.id}`);
      } catch (err) {
        setFormError(err instanceof Error ? err.message : "Failed to create project.");
      } finally {
        setSubmitting(false);
      }
      return;
    }

    if (!localFile) {
      setFormError("Choose a local MP4, MOV, or MKV video file first.");
      return;
    }

    setSubmitting(true);
    try {
      const formData = new FormData();
      formData.append("file", localFile);
      formData.append("language", language);
      formData.append("num_clips", String(numClips));
      formData.append("min_duration", String(minDuration));
      formData.append("max_duration", String(maxDuration));
      formData.append("default_framing", defaultFraming);
      formData.append("watermark_text", watermarkText.trim());
      formData.append("gemini_model", geminiModel);
      const created = await api.uploadProject(formData);
      navigate(`/projects/${created.id}`);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : "Failed to upload video.");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleDelete(projectId: string) {
    setDeletingId(projectId);
    try {
      await api.deleteProject(projectId);
      setProjects((prev) => prev.filter((p) => p.id !== projectId));
      setConfirmDeleteId(null);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : "Failed to delete project.");
    } finally {
      setDeletingId(null);
    }
  }

  return (
    <div className="space-y-8">
      <section className="rounded-lg border border-zinc-800 bg-zinc-900 p-5 sm:p-6">
        <div className="max-w-2xl">
          <h1 className="text-2xl font-bold tracking-tight text-zinc-50">
            Turn long videos into 9:16 short clips
          </h1>
          <p className="mt-1.5 text-sm text-zinc-400">
            Paste a YouTube link or upload a local video file. ClipForge transcribes word
            timestamps with Whisper, selects viral moments with Gemini, and renders 9:16 MP4s
            locally.
          </p>
        </div>

        <div
          role="tablist"
          aria-label="Video source type"
          className="mt-5 inline-flex rounded-md border border-zinc-800 bg-zinc-950 p-1"
        >
          <button
            type="button"
            role="tab"
            aria-selected={sourceMode === "youtube"}
            onClick={() => {
              setSourceMode("youtube");
              setFormError(null);
            }}
            className={`min-h-[38px] rounded px-3.5 py-1.5 text-xs font-semibold transition-colors ${
              sourceMode === "youtube"
                ? "bg-zinc-800 text-zinc-50"
                : "text-zinc-400 hover:text-zinc-200"
            }`}
          >
            YouTube URL
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={sourceMode === "local"}
            onClick={() => {
              setSourceMode("local");
              setFormError(null);
            }}
            className={`min-h-[38px] rounded px-3.5 py-1.5 text-xs font-semibold transition-colors ${
              sourceMode === "local"
                ? "bg-zinc-800 text-zinc-50"
                : "text-zinc-400 hover:text-zinc-200"
            }`}
          >
            Local Video File
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-5 space-y-5">
          {sourceMode === "youtube" ? (
            <div>
              <label htmlFor="youtube-url" className="block text-sm font-medium text-zinc-200">
                YouTube Video URL
              </label>
              <div className="mt-2 flex flex-col gap-3 sm:flex-row">
                <input
                  id="youtube-url"
                  type="url"
                  required
                  value={youtubeUrl}
                  onChange={(e) => setYoutubeUrl(e.target.value)}
                  placeholder="https://www.youtube.com/watch?v=..."
                  className="min-h-[44px] flex-1 rounded-md border border-zinc-700 bg-zinc-950 px-3.5 py-2 text-base text-zinc-50 placeholder:text-zinc-500 focus:border-violet-500 focus:outline-none sm:text-sm"
                />
                <button
                  type="submit"
                  disabled={submitting}
                  className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-md bg-violet-600 px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-violet-700 disabled:opacity-50"
                >
                  {submitting ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                      <span>Starting...</span>
                    </>
                  ) : (
                    <>
                      <span>Analyze Video</span>
                      <ArrowRight className="h-4 w-4" aria-hidden="true" />
                    </>
                  )}
                </button>
              </div>
            </div>
          ) : (
            <div>
              <label htmlFor="local-video-file" className="block text-sm font-medium text-zinc-200">
                Local Video File (MP4, MOV, MKV, WEBM)
              </label>
              <div className="mt-2 flex flex-col gap-3 sm:flex-row sm:items-center">
                <label
                  htmlFor="local-video-file"
                  className="flex min-h-[44px] flex-1 items-center gap-3 rounded-md border border-dashed border-zinc-700 bg-zinc-950 px-3.5 py-2.5 text-sm text-zinc-300 transition-colors hover:border-violet-500"
                >
                  <Upload className="h-4 w-4 shrink-0 text-zinc-400" aria-hidden="true" />
                  <span className="truncate">
                    {localFile
                      ? `${localFile.name} (${(localFile.size / (1024 * 1024)).toFixed(1)} MB)`
                      : "Click to choose a video file from your PC..."}
                  </span>
                  <input
                    id="local-video-file"
                    type="file"
                    accept="video/*,.mp4,.mov,.mkv,.webm"
                    onChange={(e) => setLocalFile(e.target.files?.[0] ?? null)}
                    className="sr-only"
                  />
                </label>
                <button
                  type="submit"
                  disabled={submitting}
                  className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-md bg-violet-600 px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-violet-700 disabled:opacity-50"
                >
                  {submitting ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                      <span>Uploading...</span>
                    </>
                  ) : (
                    <>
                      <span>Upload &amp; Analyze</span>
                      <ArrowRight className="h-4 w-4" aria-hidden="true" />
                    </>
                  )}
                </button>
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <label htmlFor="num-clips" className="block text-xs font-medium text-zinc-400">
                Target Clips
              </label>
              <input
                id="num-clips"
                type="number"
                inputMode="numeric"
                min={1}
                max={15}
                value={numClips}
                onChange={(e) => setNumClips(Number(e.target.value))}
                className="mt-1.5 min-h-[44px] w-full rounded-md border border-zinc-800 bg-zinc-950 px-3 py-2 text-base tabular-nums text-zinc-100 sm:text-sm"
              />
            </div>

            <div>
              <label htmlFor="min-duration" className="block text-xs font-medium text-zinc-400">
                Min Duration (sec)
              </label>
              <input
                id="min-duration"
                type="number"
                inputMode="numeric"
                min={10}
                max={180}
                value={minDuration}
                onChange={(e) => setMinDuration(Number(e.target.value))}
                className="mt-1.5 min-h-[44px] w-full rounded-md border border-zinc-800 bg-zinc-950 px-3 py-2 text-base tabular-nums text-zinc-100 sm:text-sm"
              />
            </div>

            <div>
              <label htmlFor="max-duration" className="block text-xs font-medium text-zinc-400">
                Max Duration (sec)
              </label>
              <input
                id="max-duration"
                type="number"
                inputMode="numeric"
                min={15}
                max={300}
                value={maxDuration}
                onChange={(e) => setMaxDuration(Number(e.target.value))}
                className="mt-1.5 min-h-[44px] w-full rounded-md border border-zinc-800 bg-zinc-950 px-3 py-2 text-base tabular-nums text-zinc-100 sm:text-sm"
              />
            </div>

            <div>
              <label htmlFor="language" className="block text-xs font-medium text-zinc-400">
                Audio Language
              </label>
              <select
                id="language"
                value={language}
                onChange={(e) => setLanguage(e.target.value)}
                className="mt-1.5 min-h-[44px] w-full rounded-md border border-zinc-800 bg-zinc-950 px-3 py-2 text-base text-zinc-100 sm:text-sm"
              >
                <option value="auto">Auto Detect</option>
                <option value="id">Indonesian (id)</option>
                <option value="en">English (en)</option>
              </select>
            </div>

            <div>
              <label htmlFor="default-framing" className="block text-xs font-medium text-zinc-400">
                Default Framing
              </label>
              <select
                id="default-framing"
                value={defaultFraming}
                onChange={(e) => setDefaultFraming(e.target.value as FramingMode)}
                className="mt-1.5 min-h-[44px] w-full rounded-md border border-zinc-800 bg-zinc-950 px-3 py-2 text-base text-zinc-100 sm:text-sm"
              >
                {Object.entries(FRAMING_LABELS).map(([key, label]) => (
                  <option key={key} value={key}>
                    {label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="watermark-text" className="block text-xs font-medium text-zinc-400">
                Watermark (Optional)
              </label>
              <input
                id="watermark-text"
                type="text"
                maxLength={60}
                value={watermarkText}
                onChange={(e) => setWatermarkText(e.target.value)}
                placeholder="@yourhandle"
                className="mt-1.5 min-h-[44px] w-full rounded-md border border-zinc-800 bg-zinc-950 px-3 py-2 text-base text-zinc-100 placeholder:text-zinc-500 sm:text-sm"
              />
            </div>

            <div className="sm:col-span-2">
              <label htmlFor="gemini-model" className="block text-xs font-medium text-zinc-400">
                Gemini Curation Model
              </label>
              <select
                id="gemini-model"
                value={geminiModel}
                onChange={(e) => setGeminiModel(e.target.value as GeminiModel)}
                className="mt-1.5 min-h-[44px] w-full rounded-md border border-zinc-800 bg-zinc-950 px-3 py-2 text-base text-zinc-100 sm:text-sm"
              >
                {Object.entries(GEMINI_MODEL_LABELS).map(([key, label]) => (
                  <option key={key} value={key}>
                    {label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {formError && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-md border border-red-500/30 bg-red-500/10 px-3.5 py-2.5 text-sm text-red-300"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-400" aria-hidden="true" />
              <span>{formError}</span>
            </div>
          )}
        </form>
      </section>

      <section aria-labelledby="recent-projects-heading" className="space-y-4">
        <div className="flex items-center justify-between">
          <h2 id="recent-projects-heading" className="text-base font-semibold text-zinc-100">
            Recent Projects
          </h2>
          {projects.length > 0 && (
            <span className="text-xs tabular-nums text-zinc-400">
              {projects.length} {projects.length === 1 ? "project" : "projects"}
            </span>
          )}
        </div>

        {loadingProjects ? (
          <div className="flex items-center gap-2.5 rounded-lg border border-zinc-800 bg-zinc-900 p-6 text-sm text-zinc-400">
            <Loader2 className="h-4 w-4 animate-spin text-violet-400" aria-hidden="true" />
            <span>Loading projects from local database...</span>
          </div>
        ) : loadError ? (
          <div
            role="alert"
            className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-red-500/30 bg-red-500/10 p-4 text-sm text-red-300"
          >
            <span>{loadError}</span>
            <button
              type="button"
              onClick={() => {
                setLoadingProjects(true);
                void fetchProjects();
              }}
              className="min-h-[44px] rounded-md border border-red-400/40 px-3 py-1.5 text-xs font-semibold text-red-200 hover:bg-red-500/20"
            >
              Retry
            </button>
          </div>
        ) : projects.length === 0 ? (
          <div className="rounded-lg border border-dashed border-zinc-800 bg-zinc-900/50 p-8 text-center">
            <Film className="mx-auto h-7 w-7 text-zinc-500" aria-hidden="true" />
            <p className="mt-3 text-sm font-medium text-zinc-200">No projects yet</p>
            <p className="mt-1 text-xs text-zinc-400">
              Paste a YouTube link in the form above and click Analyze Video to generate your first
              batch of clips.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-zinc-800 overflow-hidden rounded-lg border border-zinc-800 bg-zinc-900">
            {projects.map((project) => {
              const statusTone =
                project.status === "ready"
                  ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-400"
                  : project.status === "error"
                    ? "border-red-500/30 bg-red-500/10 text-red-400"
                    : "border-amber-500/30 bg-amber-500/10 text-amber-400";

              return (
                <div
                  key={project.id}
                  className="flex flex-col gap-4 p-4 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="flex min-w-0 items-start gap-3.5">
                    {project.thumbnail_url ? (
                      <img
                        src={project.thumbnail_url}
                        alt=""
                        width={112}
                        height={63}
                        className="aspect-video w-28 shrink-0 rounded-md border border-zinc-800 bg-zinc-950 object-cover"
                      />
                    ) : (
                      <div className="flex aspect-video w-28 shrink-0 items-center justify-center rounded-md border border-zinc-800 bg-zinc-950 text-zinc-500">
                        <Film className="h-5 w-5" aria-hidden="true" />
                      </div>
                    )}

                    <div className="min-w-0 space-y-1">
                      <Link
                        to={`/projects/${project.id}`}
                        className="block truncate text-sm font-semibold text-zinc-50 hover:text-violet-400"
                      >
                        {project.title || project.youtube_url}
                      </Link>
                      <div className="flex flex-wrap items-center gap-2 text-xs text-zinc-400 tabular-nums">
                        <span
                          className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-medium capitalize ${statusTone}`}
                        >
                          {project.status}
                          {project.status !== "ready" && project.status !== "error"
                            ? ` (${project.progress}%)`
                            : ""}
                        </span>
                        {project.duration != null && project.duration > 0 && (
                          <span className="inline-flex items-center gap-1">
                            <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                            {formatTime(project.duration)}
                          </span>
                        )}
                        <span>{project.clip_count ?? 0} clips</span>
                        <span>{FRAMING_LABELS[project.default_framing]}</span>
                      </div>
                    </div>
                  </div>

                  <div className="flex shrink-0 items-center gap-2">
                    <Link
                      to={`/projects/${project.id}`}
                      className="inline-flex min-h-[44px] items-center justify-center rounded-md border border-zinc-700 bg-zinc-950 px-3.5 py-2 text-xs font-medium text-zinc-100 hover:border-zinc-600 hover:bg-zinc-800"
                    >
                      Open Project
                    </Link>

                    {confirmDeleteId === project.id ? (
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          disabled={deletingId === project.id}
                          onClick={() => void handleDelete(project.id)}
                          className="min-h-[44px] rounded-md bg-red-600 px-3 py-2 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-50"
                        >
                          {deletingId === project.id ? "Deleting..." : "Confirm"}
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(null)}
                          className="min-h-[44px] rounded-md border border-zinc-700 px-3 py-2 text-xs text-zinc-300 hover:bg-zinc-800"
                        >
                          Cancel
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(project.id)}
                        aria-label={`Delete project ${project.title || project.youtube_url}`}
                        className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-md border border-zinc-800 text-zinc-400 transition-colors hover:border-red-500/40 hover:bg-red-500/10 hover:text-red-400"
                      >
                        <Trash2 className="h-4 w-4" aria-hidden="true" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
